import { describe, expect, it } from 'vitest';
import type { Metricas } from '@pgim/shared';
import { construirSeries, diaSinVentas, hayDiasSinVentas, type Serie } from './seriesVentas';

const serie = (id: string, dias: Serie['dias'], referencia = false): Serie => ({
  id,
  nombre: id,
  color: 'x',
  referencia,
  dias,
});

describe('días sin ventas de las series', () => {
  it('un día cerrado sin pagos no es "sin ventas"', () => {
    const s = [serie('a', [{ fecha: '2026-11-02', monto: null, cerrado: true }])];
    expect(diaSinVentas(s, 0)).toBe(false);
    expect(hayDiasSinVentas(s)).toBe(false);
  });

  it('un día abierto sin pagos sí lo es', () => {
    const s = [serie('a', [{ fecha: '2026-11-03', monto: null, cerrado: false }])];
    expect(diaSinVentas(s, 0)).toBe(true);
    expect(hayDiasSinVentas(s)).toBe(true);
  });

  it('un día cerrado con ventas no es "sin ventas"', () => {
    const s = [serie('a', [{ fecha: '2026-11-02', monto: 90, cerrado: false }])];
    expect(diaSinVentas(s, 0)).toBe(false);
  });

  it('con varias sucursales, si una cierra y la otra no vendió, cuenta como sin ventas', () => {
    const s = [
      serie('a', [{ fecha: '2026-11-02', monto: null, cerrado: true }]),
      serie('b', [{ fecha: '2026-11-02', monto: null, cerrado: false }]),
    ];
    expect(diaSinVentas(s, 0)).toBe(true);
  });

  it('el período anterior no cuenta', () => {
    const s = [
      serie('a', [{ fecha: '2026-11-02', monto: 10, cerrado: false }]),
      serie('ant', [{ fecha: '2026-10-26', monto: null, cerrado: false }], true),
    ];
    expect(hayDiasSinVentas(s)).toBe(false);
  });
});

describe('construirSeries', () => {
  it('la serie del período anterior no marca días cerrados', () => {
    // 2026-11-02 y 2026-10-05 son lunes: sin el arreglo, el anterior se marcaba cerrado con sus fechas.
    const m = {
      periodo: { desde: '2026-11-02', hasta: '2026-11-03' },
      periodoAnterior: { desde: '2026-10-05', hasta: '2026-10-06' },
      diasCierre: ['LUNES'],
      ventas: { porDia: [], porDiaAnterior: [] },
      porSucursal: null,
    } as unknown as Metricas;
    const [actual, anterior] = construirSeries(m, 'suc');
    expect(actual!.dias[0]!.cerrado).toBe(true);
    expect(anterior!.referencia).toBe(true);
    expect(anterior!.dias.every((d) => !d.cerrado)).toBe(true);
  });
});
