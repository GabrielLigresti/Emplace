import { describe, expect, it } from '@jest/globals';
import { diaSinVentas, hayDiasSinVentas, type Serie } from './seriesVentas';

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
