import { describe, expect, it } from 'vitest';
import type { Metricas } from '@pgim/shared';
import {
  construirSeries,
  descripcionDia,
  diaCerrado,
  diaSinVentas,
  hayDiasCerrados,
  hayDiasSinVentas,
  type Serie,
} from './seriesVentas';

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

describe('días cerrados de las series', () => {
  const cerrada = { fecha: '2026-11-02', monto: null, cerrado: true };
  const abierta = { fecha: '2026-11-02', monto: null, cerrado: false };

  it('un día cerrado sin pagos en todas las series del período es cerrado', () => {
    const s = [serie('a', [cerrada])];
    expect(diaCerrado(s, 0)).toBe(true);
    expect(hayDiasCerrados(s)).toBe(true);
  });

  it('si una serie abría, el día no es cerrado (es "sin ventas")', () => {
    const s = [serie('a', [cerrada]), serie('b', [abierta])];
    expect(diaCerrado(s, 0)).toBe(false);
    expect(hayDiasCerrados(s)).toBe(false);
  });

  it('la serie de referencia no cuenta y sin días cerrados no hay marca', () => {
    const s = [serie('a', [abierta]), serie('ant', [cerrada], true)];
    expect(hayDiasCerrados(s)).toBe(false);
  });
});

describe('descripcionDia', () => {
  const cerrada = { fecha: '2026-11-02', monto: null, cerrado: true };
  const base = { color: 'x', dias: [] };

  it('un día cerrado dice que la sucursal no abrió, sin nombre de serie', () => {
    const actual = { ...base, id: 'actual', nombre: 'Este período' };
    expect(descripcionDia(actual, cerrada)).toEqual({ nombre: null, valor: 'Sucursal cerrada' });
  });

  it('con varias series nombra la sucursal', () => {
    const palermo = { ...base, id: 's2', nombre: 'Palermo' };
    expect(descripcionDia(palermo, cerrada)).toEqual({ nombre: null, valor: 'Palermo cerrada' });
  });

  it('un día con monto o sin ventas conserva el nombre de la serie', () => {
    const a = { ...base, id: 'actual', nombre: 'Este período' };
    expect(descripcionDia(a, { fecha: 'f', monto: 1500, cerrado: false }).nombre).toBe(
      'Este período',
    );
    expect(descripcionDia(a, { fecha: 'f', monto: null, cerrado: false }).valor).toBe('sin ventas');
  });
});
