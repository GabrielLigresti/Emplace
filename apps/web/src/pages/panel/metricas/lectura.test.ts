import { describe, expect, it } from '@jest/globals';
import type { Metricas } from '@pgim/shared';
import { diasSemanaCerrados, diasSinVentas, veredicto } from './lectura';

// 2026-11-02 es lunes.
const periodo = { desde: '2026-11-02', hasta: '2026-11-08' };

describe('diasSinVentas', () => {
  it('un día cerrado sin pagos no es sin ventas ni cuenta como día abierto', () => {
    expect(
      diasSinVentas(
        periodo,
        [
          { fecha: '2026-11-03', monto: 10 },
          { fecha: '2026-11-04', monto: 10 },
        ],
        ['LUNES'],
      ),
    ).toEqual({ abiertos: 6, sinVentas: 4 });
  });

  it('un día cerrado con pagos cuenta como abierto: la venta gana', () => {
    expect(diasSinVentas(periodo, [{ fecha: '2026-11-02', monto: 10 }], ['LUNES'])).toEqual({
      abiertos: 7,
      sinVentas: 6,
    });
  });
});

describe('diasSemanaCerrados', () => {
  it('solo marca el día de cierre sin ventas', () => {
    expect(
      diasSemanaCerrados([null, 100, null, null, null, null, null], ['LUNES', 'MARTES']),
    ).toEqual([true, false, false, false, false, false, false]);
  });
});

describe('veredicto con días de cierre', () => {
  const resumen = {
    ventas: 20,
    margen: null,
    platosSinCosto: 0,
    diasConVentas: 2,
    merma: 0,
    ocupacion: { porcentaje: null, porFranja: [] },
  };
  const metricas = (diasCierre: Metricas['diasCierre'], porDia: Metricas['ventas']['porDia']) =>
    ({
      periodo,
      periodoAnterior: { desde: '2026-10-26', hasta: '2026-11-01' },
      alcance: { sucursales: [{ id: 's1', nombre: 'Barracas' }], etiquetaTotal: null },
      resumen: { actual: resumen, anterior: null },
      ventas: { porDia, porDiaAnterior: [] },
      diasCierre,
      porSucursal: null,
    }) as unknown as Metricas;
  const texto = (m: Metricas) =>
    veredicto(m, { sucursalId: 's1' })
      .detalle.map((p) => p.texto)
      .join('');

  it('dice "N de M" sobre los días abiertos', () => {
    const porDia = [
      { fecha: '2026-11-03', monto: 10 },
      { fecha: '2026-11-04', monto: 10 },
    ];
    expect(texto(metricas(['LUNES'], porDia))).toContain('4 de 6 días sin ventas registradas.');
  });

  it('no dice nada si lo único sin pagos son días cerrados', () => {
    const porDia = ['03', '04', '05', '06', '07', '08'].map((d) => ({
      fecha: `2026-11-${d}`,
      monto: 10,
    }));
    expect(texto(metricas(['LUNES'], porDia))).not.toContain('sin ventas registradas');
  });
});
