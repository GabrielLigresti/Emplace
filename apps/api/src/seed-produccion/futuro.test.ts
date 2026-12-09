import { crearAzar, uuidDesde } from './azar';
import { claveOcupado, generarReservasFuturas } from './futuro';
import type { ComensalGenerado } from './personas';
import { fechaAMs, sumarDias } from './reloj';
import type { EstructuraSucursal } from './tipos';

const HOY = '2026-11-27';

function sucursal(azar: ReturnType<typeof crearAzar>): EstructuraSucursal {
  return {
    id: uuidDesde(azar),
    restaurante: 'Restaurante Ficticio',
    grande: true,
    mesas: [2, 2, 4, 4, 6, 8].map((capacidad, i) => ({
      id: uuidDesde(azar),
      numero: i + 1,
      capacidad,
    })),
    horarios: [
      { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0, horaInicio: '12:00', horaFin: '16:00' },
      { id: 'f-cena', nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' },
    ],
    platos: [],
    escalones: [],
    empleadosCocina: [],
  };
}

function comensales(azar: ReturnType<typeof crearAzar>, n: number): ComensalGenerado[] {
  return Array.from({ length: n }, (_, i) => ({
    id: uuidDesde(azar),
    email: `c${i}@x.com`,
    nombre: `Comensal ${i}`,
    telefono: null,
    perfil: (['HABITUAL', 'OCASIONAL', 'ESPORADICO'] as const)[i % 3]!,
    preferidos: ['Restaurante Ficticio'],
    objetivoReservas: 10,
  }));
}

describe('generarReservasFuturas', () => {
  it('arma de 2 a 6 PENDIENTES entre hoy+1 y hoy+7, en franjas distintas y sin superponerse', () => {
    for (let semilla = 1; semilla <= 30; semilla++) {
      const azar = crearAzar(semilla);
      const s = sucursal(azar);
      const gente = comensales(azar, 30);
      const filas = generarReservasFuturas(azar, s, gente, HOY);
      expect(filas.length).toBeGreaterThanOrEqual(2);
      expect(filas.length).toBeLessThanOrEqual(6);
      const minimo = fechaAMs(sumarDias(HOY, 1)) + 3 * 3_600_000;
      const maximo = fechaAMs(sumarDias(HOY, 8));
      const slots = new Set<string>();
      const mesas = new Set<string>();
      for (const f of filas) {
        const inicio = (f.inicio as Date).getTime();
        expect(f.estado).toBe('PENDIENTE');
        expect(inicio).toBeGreaterThanOrEqual(minimo);
        expect(inicio).toBeLessThan(maximo + 3 * 3_600_000);
        const hora = ((f.inicio as Date).getUTCHours() + 21) % 24;
        const franja = hora < 18 ? 'ALMUERZO' : 'CENA';
        const dia = new Date(inicio - 3 * 3_600_000).toISOString().slice(0, 10);
        slots.add(`${dia}|${franja}`);
        mesas.add(`${f.mesaId}|${inicio}`);
        const comensal = gente.find((c) => c.id === f.comensalId)!;
        expect(['HABITUAL', 'OCASIONAL']).toContain(comensal.perfil);
        const mesa = s.mesas.find((m) => m.id === f.mesaId)!;
        expect(mesa.capacidad).toBeGreaterThanOrEqual(f.cantidadPersonas);
      }
      expect(slots.size).toBe(filas.length);
      expect(mesas.size).toBe(filas.length);
    }
  });

  it('con comensales compartidos, nadie queda con dos reservas al mismo inicio', () => {
    for (let semilla = 1; semilla <= 30; semilla++) {
      const azar = crearAzar(semilla);
      // Pocos comensales para forzar la coincidencia entre sucursales.
      const gente = comensales(azar, 6);
      const ocupados = new Set<string>();
      const todas = Array.from({ length: 12 }, () =>
        generarReservasFuturas(azar, sucursal(azar), gente, HOY, ocupados),
      ).flat();
      const claves = todas.map((f) => claveOcupado(f.comensalId, f.inicio as Date));
      expect(new Set(claves).size).toBe(claves.length);
    }
  });

  it('no arma reservas en los días de cierre', () => {
    for (let semilla = 1; semilla <= 30; semilla++) {
      const azar = crearAzar(semilla);
      const s = { ...sucursal(azar), diasCierre: ['LUNES', 'MARTES', 'MIERCOLES'] as const };
      const filas = generarReservasFuturas(
        azar,
        { ...s, diasCierre: [...s.diasCierre] },
        comensales(azar, 30),
        HOY,
      );
      for (const f of filas) {
        const dia = new Date((f.inicio as Date).getTime() - 3 * 3_600_000).getUTCDay();
        expect([1, 2, 3]).not.toContain(dia);
      }
    }
  });

  it('es determinista', () => {
    const una = () => {
      const azar = crearAzar(7);
      return generarReservasFuturas(azar, sucursal(azar), comensales(azar, 20), HOY);
    };
    expect(una()).toEqual(una());
  });
});
