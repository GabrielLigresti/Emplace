import { CURVA_GENERICA } from '../domain/pronostico/parametros';
import { escalarCurva } from './anticipacion';
import { crearAzar, uuidDesde } from './azar';
import { generarReservasFuturas } from './futuro';
import type { ComensalGenerado } from './personas';
import { instanteBA, sumarDias } from './reloj';
import type { EstructuraSucursal } from './tipos';
import { sinReservasSuperpuestas } from './verificacion';

const HOY = '2026-11-27';
const HORA_MS = 3_600_000;
const DIA_MS = 86_400_000;

function sucursal(azar: ReturnType<typeof crearAzar>, restaurante: string): EstructuraSucursal {
  return {
    id: uuidDesde(azar),
    restaurante,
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
    preferidos: ['Restaurante A', 'Restaurante B'],
    objetivoReservas: 10,
  }));
}

function escenario(semilla: number, diasCierre: EstructuraSucursal['diasCierre'] = []) {
  const azar = crearAzar(semilla);
  const sucursales = [sucursal(azar, 'Restaurante A'), sucursal(azar, 'Restaurante B')].map(
    (s) => ({ ...s, diasCierre }),
  );
  return { sucursales, gente: comensales(azar, 150) };
}

const ms = (d: unknown): number => (d as Date).getTime();
const diaBA = (d: unknown): string => new Date(ms(d) - 3 * HORA_MS).toISOString().slice(0, 10);

describe('generarReservasFuturas', () => {
  const { sucursales, gente } = escenario(1);
  const filas = generarReservasFuturas(77, sucursales, gente, HOY);

  it('van de hoy + 1 a hoy + 30, todas PENDIENTES y sin canceladaEn', () => {
    expect(filas.length).toBeGreaterThan(40);
    const desde = instanteBA(sumarDias(HOY, 1), '00:00').getTime();
    const hasta = instanteBA(sumarDias(HOY, 31), '00:00').getTime();
    for (const f of filas) {
      expect(f.estado).toBe('PENDIENTE');
      expect(f.canceladaEn).toBeNull();
      expect(ms(f.inicio)).toBeGreaterThanOrEqual(desde);
      expect(ms(f.inicio)).toBeLessThan(hasta);
    }
  });

  it('se tomaron antes de hoy y antes de su inicio', () => {
    const hoy = instanteBA(HOY, '00:00').getTime();
    for (const f of filas) {
      expect(ms(f.creadaEn)).toBeLessThan(hoy);
      expect(ms(f.creadaEn)).toBeLessThan(ms(f.inicio));
    }
  });

  it('no se superponen por mesa ni por comensal, tampoco entre sucursales', () => {
    const verificables = filas.map((f) => ({
      id: f.id!,
      mesaId: f.mesaId,
      comensalId: f.comensalId,
      inicio: f.inicio as Date,
      estado: f.estado as string,
    }));
    expect(sinReservasSuperpuestas(verificables)).toEqual([]);
  });

  it('hay más reservas en los días cercanos que en los lejanos', () => {
    const cuenta = (desde: number, hasta: number) =>
      filas.filter((f) => {
        const d = Math.round((ms(f.inicio) - instanteBA(HOY, '00:00').getTime()) / DIA_MS);
        return d >= desde && d <= hasta;
      }).length;
    expect(cuenta(1, 7)).toBeGreaterThan(cuenta(8, 14));
    expect(cuenta(8, 14)).toBeGreaterThan(cuenta(24, 30));
  });

  it('con la anticipación al doble hay más reservas lejanas que con la mitad', () => {
    const lejanas = (curva: typeof CURVA_GENERICA) =>
      generarReservasFuturas(77, sucursales, gente, HOY, curva).filter(
        (f) => ms(f.inicio) - instanteBA(HOY, '00:00').getTime() > 14 * DIA_MS,
      ).length;
    expect(lejanas(escalarCurva(CURVA_GENERICA, 2))).toBeGreaterThan(
      lejanas(escalarCurva(CURVA_GENERICA, 0.5)),
    );
  });

  it('no arma reservas en los días de cierre', () => {
    const e = escenario(2, ['LUNES', 'MARTES']);
    const cerrados = generarReservasFuturas(5, e.sucursales, e.gente, HOY);
    expect(cerrados.length).toBeGreaterThan(0);
    for (const f of cerrados) {
      const dia = new Date(ms(f.inicio) - 3 * HORA_MS).getUTCDay();
      expect([1, 2]).not.toContain(dia);
    }
  });

  it('el comensal es de la gente dada y la mesa tiene lugar', () => {
    for (const f of filas) {
      expect(gente.some((c) => c.id === f.comensalId)).toBe(true);
      const mesa = sucursales.flatMap((s) => s.mesas).find((m) => m.id === f.mesaId)!;
      expect(mesa.capacidad).toBeGreaterThanOrEqual(f.cantidadPersonas);
      expect(diaBA(f.inicio) > HOY).toBe(true);
    }
  });

  it('es determinista', () => {
    const una = () => {
      const e = escenario(1);
      return generarReservasFuturas(77, e.sucursales, e.gente, HOY);
    };
    expect(una()).toEqual(una());
  });

  describe('con corte en el momento de la corrida', () => {
    // HOY es viernes: la semana en curso termina el domingo 29.
    const corte = instanteBA(HOY, '15:30').getTime();
    const finDeSemana = instanteBA(sumarDias(HOY, 3), '00:00').getTime();
    const conCorte = generarReservasFuturas(77, sucursales, gente, HOY, undefined, { corte });

    it('arrancan en el corte, incluido el resto de hoy, y se tomaron antes de él', () => {
      expect(conCorte.some((f) => diaBA(f.inicio) === HOY)).toBe(true);
      for (const f of conCorte) {
        expect(ms(f.inicio)).toBeGreaterThanOrEqual(corte);
        expect(ms(f.inicio)).toBeLessThan(instanteBA(sumarDias(HOY, 31), '00:00').getTime());
        expect(ms(f.creadaEn)).toBeLessThan(corte);
      }
    });

    it('la semana completa llena la semana en curso solo del restaurante elegido', () => {
      const completa = generarReservasFuturas(77, sucursales, gente, HOY, undefined, {
        corte,
        semanaCompleta: new Set(['Restaurante A']),
      });
      const deA = new Set(
        sucursales.filter((s) => s.restaurante === 'Restaurante A').map((s) => s.id),
      );
      const enSemana = (filas: typeof completa, deRestauranteA: boolean) =>
        filas.filter((f) => deA.has(f.sucursalId) === deRestauranteA && ms(f.inicio) < finDeSemana)
          .length;
      expect(enSemana(completa, true)).toBeGreaterThan(enSemana(conCorte, true) * 1.5);
      // Fuera de la semana del restaurante elegido, todo queda igual.
      const fuera = (filas: typeof completa) =>
        filas.filter((f) => !deA.has(f.sucursalId) || ms(f.inicio) >= finDeSemana).map((f) => f.id);
      expect(fuera(completa)).toEqual(fuera(conCorte));
      for (const f of completa) {
        expect(f.estado).toBe('PENDIENTE');
        expect(ms(f.inicio)).toBeGreaterThanOrEqual(corte);
        expect(ms(f.creadaEn)).toBeLessThan(corte);
      }
      const verificables = completa.map((f) => ({
        id: f.id!,
        mesaId: f.mesaId,
        comensalId: f.comensalId,
        inicio: f.inicio as Date,
        estado: f.estado as string,
      }));
      expect(sinReservasSuperpuestas(verificables)).toEqual([]);
    });

    it('respeta la anticipación mínima al adelantar la hora de toma', () => {
      // Corte 2 minutos antes de la cena: el recorte de la hora de toma (corte − 1 min) no puede
      // dejar las de las 20:00 a menos de 5 minutos, porque solo adelanta la toma.
      const completa = generarReservasFuturas(77, sucursales, gente, HOY, undefined, {
        corte: instanteBA(HOY, '19:58').getTime(),
        semanaCompleta: new Set(['Restaurante A']),
      });
      expect(completa.some((f) => ms(f.inicio) === instanteBA(HOY, '20:00').getTime())).toBe(true);
      for (const f of completa) {
        expect(ms(f.inicio) - ms(f.creadaEn)).toBeGreaterThanOrEqual(5 * 60_000);
      }
    });

    it.each([
      // Lunes: la semana completa llega hasta el domingo 6 inclusive.
      ['2026-11-30', '2026-12-07'],
      // Domingo: solo el resto del día.
      ['2026-11-29', '2026-11-30'],
    ])('con hoy %s la semana completa termina antes del %s', (hoy, lunesSiguiente) => {
      const corteDia = instanteBA(hoy, '10:00').getTime();
      const opciones = { corte: corteDia, semanaCompleta: new Set(['Restaurante A']) };
      const completa = generarReservasFuturas(77, sucursales, gente, hoy, undefined, opciones);
      const normal = generarReservasFuturas(77, sucursales, gente, hoy, undefined, {
        corte: corteDia,
      });
      const fin = instanteBA(lunesSiguiente, '00:00').getTime();
      const deA = new Set(
        sucursales.filter((s) => s.restaurante === 'Restaurante A').map((s) => s.id),
      );
      const enSemana = (filas: typeof completa) =>
        filas.filter((f) => deA.has(f.sucursalId) && ms(f.inicio) < fin).length;
      const despues = (filas: typeof completa) =>
        filas.filter((f) => ms(f.inicio) >= fin).map((f) => f.id);
      expect(enSemana(completa)).toBeGreaterThan(enSemana(normal));
      expect(despues(completa)).toEqual(despues(normal));
    });
  });
});
