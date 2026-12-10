import { sumarDias } from '../franjas/franjas';
import {
  CURVA_GENERICA,
  FACTOR_DIA_GENERICO,
  estimarAsistencia,
  estimarCurva,
  estimarPatron,
  type ReservaPronostico,
} from './parametros';
import type { Observacion } from './pronostico';

const DIA = 86_400_000;
const INICIO = new Date('2026-06-10T23:00:00Z');

const reserva = (extra: Partial<ReservaPronostico> = {}): ReservaPronostico => ({
  inicio: INICIO,
  cantidadPersonas: 2,
  estado: 'FINALIZADA',
  creadaEn: new Date(INICIO.getTime() - 10 * DIA),
  canceladaEn: null,
  lineas: [],
  ...extra,
});

const varias = (n: number, extra: Partial<ReservaPronostico>) =>
  Array.from({ length: n }, () => reserva(extra));

describe('estimarAsistencia', () => {
  it('sin reservas devuelve 0,88', () => {
    expect(estimarAsistencia([], 3)).toBeCloseTo(0.88, 10);
  });

  it('con 24 finalizadas y 6 vencidas vigentes da 0,84', () => {
    const rs = [...varias(24, {}), ...varias(6, { estado: 'VENCIDA' })];
    expect(estimarAsistencia(rs, 3)).toBeCloseTo(0.84, 10);
  });

  it('una cancelada antes de esa anticipación no cuenta; una cancelada después sí', () => {
    const base = varias(24, {});
    const antes = reserva({
      estado: 'CANCELADA',
      canceladaEn: new Date(INICIO.getTime() - 5 * DIA),
    });
    const despues = reserva({
      estado: 'CANCELADA',
      canceladaEn: new Date(INICIO.getTime() - 1 * DIA),
    });
    const sola = estimarAsistencia(base, 3);
    expect(estimarAsistencia([...base, antes], 3)).toBeCloseTo(sola, 10);
    expect(estimarAsistencia([...base, despues], 3)).toBeCloseTo((26.4 + 24) / (30 + 25), 10);
  });

  it('sin creadaEn, o cancelada sin canceladaEn, no cuenta', () => {
    const base = varias(24, {});
    const sola = estimarAsistencia(base, 3);
    const sinCreada = [
      reserva({ creadaEn: null }),
      reserva({ creadaEn: null, estado: 'VENCIDA' }),
      reserva({ creadaEn: null, estado: 'CANCELADA', canceladaEn: INICIO }),
    ];
    const sinCancelada = reserva({ estado: 'CANCELADA', canceladaEn: null });
    expect(estimarAsistencia([...base, ...sinCreada, sinCancelada], 3)).toBeCloseTo(sola, 10);
  });

  it('una reserva creada después de esa anticipación no cuenta', () => {
    const base = varias(24, {});
    const tarde = reserva({ creadaEn: new Date(INICIO.getTime() - 1 * DIA) });
    expect(estimarAsistencia([...base, tarde], 3)).toBeCloseTo(estimarAsistencia(base, 3), 10);
  });
});

describe('estimarCurva', () => {
  it('sin datos interpola la genérica', () => {
    const curva = estimarCurva([]);
    expect(curva(2.5)).toBeCloseTo(0.375, 10);
    expect(curva(0)).toBe(1);
    expect(curva(31)).toBe(0);
  });

  it('con 50 finalizadas creadas 10 días antes, curva(7) = 0,575', () => {
    const curva = estimarCurva(varias(50, {}));
    expect(curva(7)).toBeCloseTo(0.575, 10);
    expect(curva(31)).toBe(0);
  });

  it('nunca crece', () => {
    const curva = estimarCurva([
      ...varias(30, {}),
      ...varias(20, { creadaEn: new Date(INICIO.getTime() - 2 * DIA) }),
    ]);
    let previo = Infinity;
    for (let l = 0; l <= 35; l += 0.25) {
      const v = curva(l);
      expect(v).toBeLessThanOrEqual(previo + 1e-12);
      previo = v;
    }
  });

  it('las reservas sin creadaEn no entran', () => {
    const curva = estimarCurva(varias(50, { creadaEn: null }));
    expect(curva(7)).toBeCloseTo(estimarCurva([])(7), 10);
  });

  it('la genérica es decreciente de 1 a 0', () => {
    expect(CURVA_GENERICA[0]).toEqual([0, 1]);
    expect(CURVA_GENERICA.at(-1)).toEqual([30, 0]);
  });
});

describe('estimarPatron', () => {
  const HOY = '2026-06-15'; // lunes
  const inicial = () => ({
    nivel: new Map([['almuerzo', 10]]),
    factorDia: [1, 1, 1, 1, 1, 1, 1],
  });
  // Una observación por día de las últimas 8 semanas.
  const diarias = (valor: number): Observacion[] =>
    Array.from({ length: 56 }, (_, i) => ({ fecha: sumarDias(HOY, i - 56), valor }));

  it('sin series devuelve el inicial y dispersión 3', () => {
    const p = estimarPatron({ series: new Map(), inicial: inicial(), hoy: HOY });
    expect(p.nivel.get('almuerzo')?.media).toBe(10);
    expect(p.factorDia).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(p.dispersion).toBe(3);
  });

  it('8 semanas constantes en 10 con nivel inicial 10 dan nivel 10 y dispersión 1', () => {
    const p = estimarPatron({
      series: new Map([['almuerzo', diarias(10)]]),
      inicial: inicial(),
      hoy: HOY,
    });
    expect(p.nivel.get('almuerzo')!.media).toBeCloseTo(10, 8);
    p.factorDia.forEach((f) => expect(f).toBeCloseTo(1, 8));
    expect(p.dispersion).toBe(1);
  });

  it('con inicial 50 y 8 semanas en 10 el nivel queda por debajo de 15', () => {
    const p = estimarPatron({
      series: new Map([['almuerzo', diarias(10)]]),
      inicial: { nivel: new Map([['almuerzo', 50]]), factorDia: [1, 1, 1, 1, 1, 1, 1] },
      hoy: HOY,
    });
    expect(p.nivel.get('almuerzo')!.media).toBeLessThan(15);
  });

  it('8 semanas en 0 no dan NaN', () => {
    const p = estimarPatron({
      series: new Map([['almuerzo', diarias(0)]]),
      inicial: inicial(),
      hoy: HOY,
    });
    const n = p.nivel.get('almuerzo')!;
    expect(Number.isFinite(n.media)).toBe(true);
    expect(Number.isFinite(n.varianza)).toBe(true);
    expect(p.factorDia.every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(p.dispersion)).toBe(true);
    expect(n.media).toBeLessThan(10);
  });

  it('con nivel inicial 0 y todo en 0 tampoco da NaN', () => {
    const p = estimarPatron({
      series: new Map([['almuerzo', diarias(0)]]),
      inicial: { nivel: new Map([['almuerzo', 0]]), factorDia: FACTOR_DIA_GENERICO },
      hoy: HOY,
    });
    expect(p.nivel.get('almuerzo')!.media).toBe(0);
    expect(p.factorDia.every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(p.dispersion)).toBe(true);
  });
});
