import { describe, expect, it } from '@jest/globals';
import { completarDias } from './diasPeriodo';

// 2026-11-02 es lunes.
describe('completarDias con días de cierre', () => {
  it('marca cerrado el día de cierre sin pagos', () => {
    const dias = completarDias(
      '2026-11-02',
      '2026-11-04',
      [{ fecha: '2026-11-03', monto: 50 }],
      ['LUNES'],
    );
    expect(dias).toEqual([
      { fecha: '2026-11-02', monto: null, cerrado: true },
      { fecha: '2026-11-03', monto: 50, cerrado: false },
      { fecha: '2026-11-04', monto: null, cerrado: false },
    ]);
  });

  it('un día de cierre con pagos no es cerrado: la venta gana', () => {
    const dias = completarDias(
      '2026-11-02',
      '2026-11-02',
      [{ fecha: '2026-11-02', monto: 80 }],
      ['LUNES'],
    );
    expect(dias).toEqual([{ fecha: '2026-11-02', monto: 80, cerrado: false }]);
  });
});
