import {
  generarReservasHistorial,
  SEMILLA_HISTORIAL,
  type EntradaHistorial,
} from './historial-ventas';

// Mesas, horarios y platos como los del seed (Centro: 10 mesas; Palermo: 6).
const mesasDe = (capacidades: number[]) =>
  capacidades.map((capacidad, i) => ({ id: `mesa-${i + 1}`, numero: i + 1, capacidad }));

const HORARIOS = [
  { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0, horaInicio: '12:00', horaFin: '16:00' },
  { id: 'f-cena', nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' },
];

const PLATOS = [
  { id: 'p1', precio: 7500 },
  { id: 'p2', precio: 2500 },
  { id: 'p3', precio: 18000 },
  { id: 'p4', precio: 14000 },
  { id: 'p5', precio: 5500 },
  { id: 'p6', precio: 2000 },
];

const HOY = new Date('2026-11-03T15:00:00Z');

const centro: EntradaHistorial = {
  semilla: SEMILLA_HISTORIAL,
  hoy: HOY,
  semanas: 12,
  mesas: mesasDe([2, 2, 4, 4, 4, 6, 6, 8, 2, 4]),
  horarios: [...HORARIOS],
  platos: PLATOS,
};

const items = PLATOS.map((p) => ({ ...p, nombre: p.id }));

describe('generarReservasHistorial', () => {
  const reservas = generarReservasHistorial(centro);

  it('es determinista', () => {
    expect(generarReservasHistorial(centro)).toEqual(reservas);
  });

  it('toma cada reserva antes de su turno', () => {
    for (const r of reservas) expect(r.creadaEn.getTime()).toBeLessThan(r.inicio.getTime());
  });

  it('respeta la capacidad y no repite mesa en la misma hora', () => {
    const capacidad = new Map(centro.mesas.map((m) => [m.id, m.capacidad]));
    const usadas = new Set<string>();
    for (const r of reservas) {
      expect(r.cantidadPersonas).toBeLessThanOrEqual(capacidad.get(r.mesaId)!);
      const clave = `${r.mesaId}|${r.inicio.toISOString()}`;
      expect(usadas.has(clave)).toBe(false);
      usadas.add(clave);
      expect(r.lineas.reduce((s, l) => s + l.cantidad, 0)).toBe(r.cantidadPersonas);
    }
  });

  it('no genera reservas los días de cierre', () => {
    const cerrado = generarReservasHistorial({ ...centro, diasCierre: ['LUNES', 'MARTES'] });
    const dias = new Set(
      cerrado.map((r) => new Date(r.inicio.getTime() - 3 * 3_600_000).getUTCDay()),
    );
    expect(dias.has(1)).toBe(false);
    expect(dias.has(2)).toBe(false);
    expect(dias.has(5)).toBe(true);
  });

  it('un servicio nuevo usa el factor por defecto y reparte la demanda', () => {
    const conMerienda = generarReservasHistorial({
      ...centro,
      horarios: [
        ...HORARIOS,
        { id: 'f-merienda', nombre: 'Merienda', orden: 2, horaInicio: '17:00', horaFin: '19:00' },
      ],
    });
    const horas = (r: { inicio: Date }) => (r.inicio.getUTCHours() + 21) % 24;
    expect(conMerienda.some((r) => horas(r) >= 17 && horas(r) < 19)).toBe(true);
  });
});
