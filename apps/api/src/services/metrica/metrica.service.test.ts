import type { CodigoPermiso, DiaSemana } from '@pgim/shared';
import type { AperturaRepository } from '../../repositories/apertura.repository';
import type { MetricaRepository } from '../../repositories/metrica.repository';
import { AppError } from '../../lib/errors';
import { periodoAnterior } from '@pgim/shared';
import { createMetricaService, type ContextoMetricas } from './metrica.service';

const AHORA = new Date('2026-11-04T15:00:00Z');
const CENTRO = { id: 's1', nombre: 'Centro' };
const PALERMO = { id: 's2', nombre: 'Palermo' };

const repo = (): jest.Mocked<MetricaRepository> => ({
  sucursalesActivas: jest.fn().mockResolvedValue([CENTRO, PALERMO]),
  pagosAprobados: jest.fn().mockResolvedValue([]),
  lineasEntregadas: jest.fn().mockResolvedValue([]),
  costosDePlatos: jest.fn().mockResolvedValue(new Map()),
  mermaPorMotivo: jest.fn().mockResolvedValue([]),
  datosDeOcupacion: jest.fn().mockResolvedValue([]),
  diasCierreDe: jest.fn().mockResolvedValue([]),
});
const apertura = (): jest.Mocked<AperturaRepository> => ({
  obtenerConfiguracion: jest.fn().mockResolvedValue(null),
  actualizarConfiguracion: jest.fn(),
  contextoPronostico: jest.fn(),
  contarReservasNuevas: jest.fn(),
  pronosticosDeSemana: jest.fn().mockResolvedValue([]),
});

const ctx = (permisos: CodigoPermiso[], sucursales = [CENTRO]): ContextoMetricas => ({
  restauranteId: 'r1',
  permisos,
  sucursales,
});

describe('alcance por sucursal', () => {
  it('quien administra sucursales ve todas las activas y el total se llama "Todas las sucursales"', async () => {
    const r = repo();
    const m = await createMetricaService(r, apertura()).consultar(
      ctx(['metrica.ver', 'sucursal.crear']),
      {},
      AHORA,
    );
    expect(m.alcance).toEqual({
      sucursales: [CENTRO, PALERMO],
      etiquetaTotal: 'Todas las sucursales',
    });
    expect(r.pagosAprobados).toHaveBeenCalledWith('r1', ['s1', 's2'], '2026-10-05', '2026-11-03');
  });

  it('el resto ve las asignadas: "Mis sucursales" con varias y null con una', async () => {
    const svc = createMetricaService(repo(), apertura());
    const varias = await svc.consultar(ctx(['metrica.ver'], [CENTRO, PALERMO]), {}, AHORA);
    expect(varias.alcance.etiquetaTotal).toBe('Mis sucursales');
    const una = await svc.consultar(ctx(['metrica.ver']), {}, AHORA);
    expect(una.alcance).toEqual({ sucursales: [CENTRO], etiquetaTotal: null });
  });

  it('una sucursal fuera del alcance responde 403 y no consulta nada', async () => {
    const r = repo();
    const svc = createMetricaService(r, apertura());
    const error = await svc
      .consultar(ctx(['metrica.ver']), { sucursalId: PALERMO.id }, AHORA)
      .catch((e) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.status).toBe(403);
    expect(r.pagosAprobados).not.toHaveBeenCalled();
  });

  it('con una sucursal elegida, consulta solo esa', async () => {
    const r = repo();
    await createMetricaService(r, apertura()).consultar(
      ctx(['metrica.ver'], [CENTRO, PALERMO]),
      { sucursalId: PALERMO.id },
      AHORA,
    );
    expect(r.mermaPorMotivo).toHaveBeenCalledWith('r1', ['s2'], '2026-10-05', '2026-11-03');
  });

  it('un período inválido responde 400', async () => {
    const svc = createMetricaService(repo(), apertura());
    const error = await svc
      .consultar(ctx(['metrica.ver']), { desde: '2024-01-01' }, AHORA)
      .catch((e) => e);
    expect(error.status).toBe(400);
  });
});

describe('platos y margen', () => {
  it('divide el costo de la receta por su rendimiento y ordena los platos por unidades', async () => {
    const r = repo();
    r.lineasEntregadas.mockResolvedValue([
      { itemMenuId: 'sin', nombre: 'Sin receta', categoria: null, unidades: 50, ingresos: 5000 },
      // Rendimiento 4: el repositorio informa el costo por porción (500 / 4 = 125).
      {
        itemMenuId: 'tarta',
        nombre: 'Tarta',
        categoria: { id: 'c1', nombre: 'Principales' },
        unidades: 10,
        ingresos: 3000,
      },
      { itemMenuId: 'agua', nombre: 'Agua', categoria: null, unidades: 20, ingresos: 6000 },
    ]);
    r.costosDePlatos.mockResolvedValue(
      new Map([
        ['sin', null],
        ['tarta', 125],
        ['agua', 100],
      ]),
    );
    const { platos: margenPorPlato } = await createMetricaService(r, apertura()).consultar(
      ctx(['metrica.ver']),
      {},
      AHORA,
    );
    expect(margenPorPlato.map((p) => p.itemMenuId)).toEqual(['sin', 'agua', 'tarta']);
    expect(margenPorPlato[2]).toMatchObject({
      precioPromedio: 300,
      costo: 125,
      margenUnitario: 175,
      margenTotal: 1750,
    });
    expect(margenPorPlato[2]?.categoria).toEqual({ id: 'c1', nombre: 'Principales' });
    expect(margenPorPlato[0]?.categoria).toBeNull();
    expect(margenPorPlato[0]).toMatchObject({
      costo: null,
      margenUnitario: null,
      margenTotal: null,
    });
  });
});

describe('ocupación', () => {
  const datos = (
    reservas: { inicio: Date; cantidadPersonas: number }[],
    diasCierre: DiaSemana[] = [],
  ) => [
    {
      sucursalId: 's1',
      horarios: [
        { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0, horaInicio: '12:00', horaFin: '14:00' },
      ],
      diasCierre,
      capacidadesMesas: [4],
      reservas,
    },
  ];
  const consultar = (
    r: ReturnType<typeof repo>,
    consulta: Parameters<ReturnType<typeof createMetricaService>['consultar']>[1],
  ) => createMetricaService(r, apertura()).consultar(ctx(['metrica.ver']), consulta, AHORA);

  it('cuenta la capacidad solo hasta ayer aunque el período llegue a hoy o más', async () => {
    const r = repo();
    r.datosDeOcupacion.mockResolvedValue(
      datos([{ inicio: new Date('2026-11-02T15:30:00Z'), cantidadPersonas: 4 }]),
    );
    const corto = await consultar(r, { desde: '2026-11-02', hasta: '2026-11-03' });
    const largo = await consultar(r, { desde: '2026-11-02', hasta: '2026-11-10' });
    expect(largo.resumen.actual.ocupacion).toEqual(corto.resumen.actual.ocupacion);
    expect(largo.resumen.actual.ocupacion.porcentaje).toBeGreaterThan(0);
  });

  it('si el período empieza hoy, no queda ningún día y la ocupación es null', async () => {
    const r = repo();
    r.datosDeOcupacion.mockResolvedValue(datos([]));
    const m = await consultar(r, { desde: '2026-11-04', hasta: '2026-11-10' });
    expect(m.resumen.actual.ocupacion).toEqual({ porcentaje: null, porFranja: [] });
  });

  it('un día de cierre no cuenta en la capacidad ni sus reservas en los cubiertos', async () => {
    const r = repo();
    const reservas = [
      { inicio: new Date('2026-11-02T15:30:00Z'), cantidadPersonas: 4 }, // lunes
      { inicio: new Date('2026-11-03T15:30:00Z'), cantidadPersonas: 4 }, // martes
    ];
    r.datosDeOcupacion.mockResolvedValue(datos(reservas));
    const abierto = await consultar(r, { desde: '2026-11-02', hasta: '2026-11-03' });
    expect(abierto.resumen.actual.ocupacion.porcentaje).toBe(50); // 8 / 16

    r.datosDeOcupacion.mockResolvedValue(datos(reservas, ['LUNES']));
    const cerrado = await consultar(r, { desde: '2026-11-02', hasta: '2026-11-03' });
    expect(cerrado.resumen.actual.ocupacion).toEqual({
      porcentaje: 50, // 4 / 8: solo cuenta el martes
      porFranja: [{ franja: { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0 }, porcentaje: 50 }],
    });
  });

  it('con varias sucursales junta los servicios por nombre y los ordena', async () => {
    const r = repo();
    const sucursal = (id: string, franjas: [string, string, number][]) => ({
      sucursalId: id,
      horarios: franjas.map(([fid, nombre, orden]) => ({
        id: fid,
        nombre,
        orden,
        horaInicio: orden === 0 ? '12:00' : '17:00',
        horaFin: orden === 0 ? '14:00' : '19:00',
      })),
      diasCierre: [],
      capacidadesMesas: [4],
      reservas: [],
    });
    r.datosDeOcupacion.mockResolvedValue([
      sucursal('s1', [['a1', 'Almuerzo', 0]]),
      sucursal('s2', [
        ['a2', 'almuerzo', 0],
        ['m2', 'Merienda', 1],
      ]),
    ]);
    const m = await consultar(r, { desde: '2026-11-02', hasta: '2026-11-03' });
    expect(m.resumen.actual.ocupacion.porFranja.map((f) => f.franja.nombre)).toEqual([
      'Almuerzo',
      'Merienda',
    ]);
  });
});

const pago = (fecha: string, monto: number) => ({ fecha: new Date(`${fecha}T15:00:00Z`), monto });

describe('período anterior', () => {
  it('es el rango del mismo largo inmediatamente antes', () => {
    expect(periodoAnterior('2026-10-05', '2026-11-03')).toEqual({
      desde: '2026-09-05',
      hasta: '2026-10-04',
    });
  });

  it('un período de 1 día compara con el día anterior', () => {
    expect(periodoAnterior('2026-03-01', '2026-03-01')).toEqual({
      desde: '2026-02-28',
      hasta: '2026-02-28',
    });
  });

  it('un período de 366 días compara con los 366 anteriores', () => {
    // 2024 es bisiesto: 366 días.
    expect(periodoAnterior('2024-01-01', '2024-12-31')).toEqual({
      desde: '2022-12-31',
      hasta: '2023-12-31',
    });
  });

  it('consulta el rango anterior en el repositorio y lo informa', async () => {
    const r = repo();
    const m = await createMetricaService(r, apertura()).consultar(ctx(['metrica.ver']), {}, AHORA);
    expect(m.periodoAnterior).toEqual({ desde: '2026-09-05', hasta: '2026-10-04' });
    expect(r.pagosAprobados).toHaveBeenCalledWith('r1', ['s1'], '2026-09-05', '2026-10-04');
  });
});

describe('resumen', () => {
  const sinAnteriores = (r: ReturnType<typeof repo>) =>
    r.pagosAprobados.mockImplementation(async (_r, _ids, desde) =>
      desde === '2026-10-05' ? [pago('2026-10-10', 100.5), pago('2026-10-10', 50)] : [],
    );

  it('anterior es null si el rango anterior no tuvo pagos aprobados', async () => {
    const r = repo();
    sinAnteriores(r);
    const m = await createMetricaService(r, apertura()).consultar(ctx(['metrica.ver']), {}, AHORA);
    expect(m.resumen.actual.ventas).toBe(150.5);
    expect(m.resumen.anterior).toBeNull();
    expect(m.ventas.porDiaAnterior).toEqual([]);
    expect(m.ventas.porDia).toEqual([{ fecha: '2026-10-10', monto: 150.5 }]);
  });

  it('con pagos previos trae el resumen anterior y sus ventas por día', async () => {
    const r = repo();
    r.pagosAprobados.mockImplementation(async (_r, _ids, desde) =>
      desde === '2026-10-05' ? [pago('2026-10-10', 200)] : [pago('2026-09-20', 80)],
    );
    r.mermaPorMotivo.mockResolvedValue([{ motivo: 'VENCIMIENTO', valor: 12.345 }]);
    const m = await createMetricaService(r, apertura()).consultar(ctx(['metrica.ver']), {}, AHORA);
    expect(m.resumen.anterior?.ventas).toBe(80);
    expect(m.resumen.actual.merma).toBe(12.35);
    expect(m.ventas.porDiaAnterior).toEqual([{ fecha: '2026-09-20', monto: 80 }]);
  });

  it('margen es null y platosSinCosto cuenta los platos sin costo', async () => {
    const r = repo();
    r.lineasEntregadas.mockResolvedValue([
      { itemMenuId: 'a', nombre: 'A', categoria: null, unidades: 2, ingresos: 100 },
      { itemMenuId: 'b', nombre: 'B', categoria: null, unidades: 1, ingresos: 50 },
    ]);
    r.costosDePlatos.mockResolvedValue(new Map());
    const m = await createMetricaService(r, apertura()).consultar(ctx(['metrica.ver']), {}, AHORA);
    expect(m.resumen.actual.margen).toBeNull();
    expect(m.resumen.actual.platosSinCosto).toBe(2);
  });

  it('el margen suma solo los platos con costo', async () => {
    const r = repo();
    r.lineasEntregadas.mockResolvedValue([
      { itemMenuId: 'a', nombre: 'A', categoria: null, unidades: 2, ingresos: 100 },
      { itemMenuId: 'b', nombre: 'B', categoria: null, unidades: 1, ingresos: 50 },
    ]);
    r.costosDePlatos.mockResolvedValue(
      new Map([
        ['a', 30],
        ['b', null],
      ]),
    );
    const m = await createMetricaService(r, apertura()).consultar(ctx(['metrica.ver']), {}, AHORA);
    expect(m.resumen.actual.margen).toBe(40);
    expect(m.resumen.actual.platosSinCosto).toBe(1);
  });
});

describe('días con ventas', () => {
  it('cuenta los días distintos con pagos en el actual, el anterior y cada sucursal', async () => {
    const r = repo();
    r.pagosAprobados.mockImplementation(async (_r, ids, desde) => {
      const actual = desde === '2026-10-05';
      if (actual) {
        return ids.length === 2
          ? [
              pago('2026-10-10', 10),
              pago('2026-10-10', 5),
              pago('2026-10-11', 20),
              pago('2026-10-12', 1),
            ]
          : ids[0] === 's1'
            ? [pago('2026-10-10', 10), pago('2026-10-10', 5), pago('2026-10-11', 20)]
            : [pago('2026-10-12', 1)];
      }
      return ids.includes('s1') ? [pago('2026-09-20', 10), pago('2026-09-21', 10)] : [];
    });
    const m = await createMetricaService(r, apertura()).consultar(
      ctx(['metrica.ver', 'sucursal.crear']),
      {},
      AHORA,
    );
    expect(m.resumen.actual.diasConVentas).toBe(3);
    expect(m.resumen.anterior?.diasConVentas).toBe(2);
    expect(m.porSucursal?.[0]?.actual.diasConVentas).toBe(2);
    expect(m.porSucursal?.[0]?.anterior?.diasConVentas).toBe(2);
    expect(m.porSucursal?.[1]?.actual.diasConVentas).toBe(1);
    expect(m.porSucursal?.[1]?.anterior).toBeNull();
  });

  it('sin pagos es 0', async () => {
    const m = await createMetricaService(repo(), apertura()).consultar(
      ctx(['metrica.ver']),
      {},
      AHORA,
    );
    expect(m.resumen.actual.diasConVentas).toBe(0);
  });
});

describe('desglose por sucursal', () => {
  const svc = () => {
    const r = repo();
    r.pagosAprobados.mockImplementation(async (_r, ids, desde) =>
      desde === '2026-10-05'
        ? ids.map((id) => pago('2026-10-10', id === 's1' ? 100 : 40))
        : id1(ids, desde),
    );
    return { r, s: createMetricaService(r, apertura()) };
  };
  const id1 = (ids: string[], _desde: string) =>
    ids.includes('s1') ? [pago('2026-09-20', 10)] : [];

  it('viene con 2 o más sucursales y sin sucursalId', async () => {
    const { s } = svc();
    const m = await s.consultar(ctx(['metrica.ver', 'sucursal.crear']), {}, AHORA);
    expect(m.porSucursal?.map((x) => x.sucursal.id)).toEqual(['s1', 's2']);
    expect(m.porSucursal?.[0]?.actual.ventas).toBe(100);
    expect(m.porSucursal?.[1]?.actual.ventas).toBe(40);
    expect(m.porSucursal?.[0]?.anterior?.ventas).toBe(10);
    expect(m.porSucursal?.[1]?.anterior).toBeNull();
    expect(m.porSucursal?.[0]?.porDia).toEqual([{ fecha: '2026-10-10', monto: 100 }]);
  });

  it('es null con una sucursal elegida o con una sola en el alcance', async () => {
    const { s } = svc();
    const elegida = await s.consultar(
      ctx(['metrica.ver', 'sucursal.crear']),
      { sucursalId: 's2' },
      AHORA,
    );
    expect(elegida.porSucursal).toBeNull();
    const una = await s.consultar(ctx(['metrica.ver']), {}, AHORA);
    expect(una.porSucursal).toBeNull();
  });

  it('la ocupación del total pondera cubiertos sobre capacidad, sin promediar porcentajes', async () => {
    const r = repo();
    const horarios = [
      { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0, horaInicio: '12:00', horaFin: '14:00' },
    ];
    // s1: 1 mesa de 4 (capacidad 8 en el almuerzo), s2: 1 mesa de 40 (80), un solo día.
    r.datosDeOcupacion.mockImplementation(async (_r, ids) =>
      [
        {
          sucursalId: 's1',
          horarios,
          diasCierre: [],
          capacidadesMesas: [4],
          reservas: [{ inicio: new Date('2026-11-02T15:30:00Z'), cantidadPersonas: 4 }],
        },
        { sucursalId: 's2', horarios, diasCierre: [], capacidadesMesas: [40], reservas: [] },
      ].filter((d) => ids.includes(d.sucursalId)),
    );
    const m = await createMetricaService(r, apertura()).consultar(
      ctx(['metrica.ver', 'sucursal.crear']),
      { desde: '2026-11-02', hasta: '2026-11-02' },
      AHORA,
    );
    const porSuc = Object.fromEntries(
      (m.porSucursal ?? []).map((x) => [x.sucursal.id, x.actual.ocupacion.porcentaje]),
    );
    expect(porSuc).toEqual({ s1: 50, s2: 0 });
    // 4 cubiertos sobre 88 de capacidad (8 + 80): 4,5 %, no el promedio (25 %).
    expect(m.resumen.actual.ocupacion.porcentaje).toBe(4.5);
  });
});

describe('días de cierre', () => {
  const cierres = (r: ReturnType<typeof repo>) =>
    r.diasCierreDe.mockResolvedValue([
      { sucursalId: 's1', diasCierre: ['LUNES', 'MARTES'] },
      { sucursalId: 's2', diasCierre: ['MARTES', 'DOMINGO'] },
    ]);
  const consultar = (
    r: ReturnType<typeof repo>,
    consulta: Parameters<ReturnType<typeof createMetricaService>['consultar']>[1] = {},
  ) =>
    createMetricaService(r, apertura()).consultar(
      ctx(['metrica.ver', 'sucursal.crear']),
      consulta,
      AHORA,
    );

  it('el total cierra solo los días en que cierran todas las sucursales', async () => {
    const r = repo();
    cierres(r);
    const m = await consultar(r);
    expect(m.diasCierre).toEqual(['MARTES']);
    expect(r.diasCierreDe).toHaveBeenCalledWith('r1', ['s1', 's2']);
  });

  it('cada sucursal del desglose trae sus propios días de cierre', async () => {
    const r = repo();
    cierres(r);
    const m = await consultar(r);
    expect(m.porSucursal?.map((x) => x.diasCierre)).toEqual([
      ['LUNES', 'MARTES'],
      ['MARTES', 'DOMINGO'],
    ]);
  });

  it('con una sucursal elegida, los días son los de esa sucursal', async () => {
    const r = repo();
    cierres(r);
    const m = await consultar(r, { sucursalId: 's2' });
    expect(m.diasCierre).toEqual(['MARTES', 'DOMINGO']);
    expect(m.porSucursal).toBeNull();
    expect(r.diasCierreDe).toHaveBeenCalledWith('r1', ['s2']);
  });

  it('sin sucursales en el alcance no hay días de cierre', async () => {
    const r = repo();
    r.sucursalesActivas.mockResolvedValue([]);
    const m = await consultar(r);
    expect(m.diasCierre).toEqual([]);
  });
});

describe('día operativo', () => {
  it('un pago del lunes a las 02:00 cuenta para el domingo y el lunes de Palermo queda sin ventas', async () => {
    const r = repo();
    r.diasCierreDe.mockResolvedValue([{ sucursalId: 's2', diasCierre: ['LUNES'] }]);
    r.pagosAprobados.mockImplementation(async (_r, _ids, desde) =>
      desde === '2026-10-05'
        ? [
            // Domingo 11 a las 23:00 y lunes 12 a las 02:00 (hora de Argentina).
            { fecha: new Date('2026-10-12T02:00:00Z'), monto: 10 },
            { fecha: new Date('2026-10-12T05:00:00Z'), monto: 5 },
          ]
        : [],
    );
    const m = await createMetricaService(r, apertura()).consultar(
      ctx(['metrica.ver'], [PALERMO]),
      { sucursalId: 's2' },
      AHORA,
    );
    expect(m.ventas.porDia).toEqual([{ fecha: '2026-10-11', monto: 15 }]);
    expect(m.diasCierre).toEqual(['LUNES']);
  });
});

describe('proyección de ingresos', () => {
  const fila = (fecha: string, ingresoEstimado: number) =>
    ({ fecha, ingresoEstimado }) as Awaited<
      ReturnType<AperturaRepository['pronosticosDeSemana']>
    >[number];

  it('suma lo guardado de la semana siguiente, sin los días cerrados, y avisa de las que no tienen pronóstico', async () => {
    const r = repo();
    r.diasCierreDe.mockResolvedValue([{ sucursalId: 's1', diasCierre: ['MARTES'] }]);
    const a = apertura();
    a.pronosticosDeSemana.mockImplementation(async (_r, id) =>
      id === 's1' ? [fila('2026-11-09', 100.1), fila('2026-11-10', 999)] : [],
    );
    const m = await createMetricaService(r, a).consultar(
      ctx(['metrica.ver'], [CENTRO, PALERMO]),
      {},
      AHORA,
    );
    expect(m.proyeccion).toEqual({
      total: 100.1,
      semanaDesde: '2026-11-09',
      sinPronostico: ['Palermo'],
    });
    expect(a.obtenerConfiguracion).not.toHaveBeenCalled();
    expect(a.contextoPronostico).not.toHaveBeenCalled();
  });
});
