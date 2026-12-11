import type { Componente, Receta } from '../receta/receta';
import type { FranjaRef } from '@pgim/shared';
import {
  crearVerificadorMesas,
  crearVerificadorStock,
  margenSemanal,
  momentoLegible,
  type PronosticoAVerificar,
} from './verificadores';

const insumo = (id: string, nombre: string, extra: Partial<Componente> = {}): Componente => ({
  id,
  nombre,
  tipo: 'INSUMO',
  unidadBase: 'GRAMO',
  activo: true,
  costoCompraVigente: 1,
  llevaStock: false,
  receta: null,
  ...extra,
});

const receta = (lineas: [Componente, number][], rendimiento = 1): Receta => ({
  lineas: lineas.map(([componente, cantidad]) => ({
    componente,
    cantidad,
    unidad: 'GRAMO',
    porcentajeMerma: 0,
  })),
  rendimiento,
  instrucciones: null,
});

const ALMUERZO: FranjaRef = { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0 };
const CENA: FranjaRef = { id: 'f-cena', nombre: 'Cena', orden: 1 };
const MERIENDA: FranjaRef = { id: 'f-merienda', nombre: 'Merienda', orden: 2 };

// 2026-11-09 es lunes.
const pron = (
  id: string,
  fecha: string,
  franja: FranjaRef,
  demanda: { itemMenuId: string; cantidad: number }[],
  cubiertosEstimados = 10,
): PronosticoAVerificar => ({
  id,
  fecha,
  franja,
  cubiertosEstimados,
  cubiertosPersonal: cubiertosEstimados,
  desvio: 0,
  demanda,
});

const harina = insumo('h', 'Harina');
const stock = (cantidad: number) => ({
  existenciaId: 'e-h',
  nombre: 'Harina',
  unidad: 'g',
  cantidad,
});

describe('verificador de stock', () => {
  const recetas = new Map([['pizza', receta([[harina, 100]])]]);
  const semanaDesde = '2026-11-09';

  it('alerta en la primera franja donde lo acumulado supera el stock, una sola vez', () => {
    const v = crearVerificadorStock({
      semanaDesde,
      recetas,
      existencias: new Map([['h', stock(250)]]),
    });
    const alertas = v.verificar([
      pron('p1', '2026-11-09', ALMUERZO, [{ itemMenuId: 'pizza', cantidad: 2 }]),
      pron('p2', '2026-11-09', CENA, [{ itemMenuId: 'pizza', cantidad: 2 }]),
      pron('p3', '2026-11-13', CENA, [{ itemMenuId: 'pizza', cantidad: 2.5 }]),
    ]);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({
      tipo: 'FALTANTE_STOCK_PREVISTO',
      pronosticoId: 'p2',
      existenciaId: 'e-h',
      franja: CENA,
      fecha: '2026-11-09',
      arquetipo: null,
      cantidad: 400, // 650 de consumo semanal menos 250 de stock
    });
  });

  it('severidad CRITICA en los dos primeros días y ADVERTENCIA después', () => {
    const existencias = new Map([['h', stock(0)]]);
    const v = crearVerificadorStock({ semanaDesde, recetas, existencias });
    const demanda = [{ itemMenuId: 'pizza', cantidad: 1 }];
    expect(v.verificar([pron('p', '2026-11-10', CENA, demanda)])[0]!.severidad).toBe('CRITICA');
    expect(v.verificar([pron('p', '2026-11-11', ALMUERZO, demanda)])[0]!.severidad).toBe(
      'ADVERTENCIA',
    );
  });

  it('un intermedio con stock se descuenta a sí mismo y no a sus insumos', () => {
    const salsa = insumo('s', 'Salsa', {
      tipo: 'INTERMEDIO',
      llevaStock: true,
      receta: receta([[harina, 50]]),
    });
    const v = crearVerificadorStock({
      semanaDesde,
      recetas: new Map([['pasta', receta([[salsa, 30]])]]),
      existencias: new Map([
        ['s', { existenciaId: 'e-s', nombre: 'Salsa', unidad: 'g', cantidad: 10 }],
        ['h', stock(0)],
      ]),
    });
    const alertas = v.verificar([
      pron('p', '2026-11-09', CENA, [{ itemMenuId: 'pasta', cantidad: 1 }]),
    ]);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({ existenciaId: 'e-s', cantidad: 20 });
  });

  it('con stock suficiente devuelve []', () => {
    const v = crearVerificadorStock({
      semanaDesde,
      recetas,
      existencias: new Map([['h', stock(1000)]]),
    });
    expect(
      v.verificar([pron('p', '2026-11-09', CENA, [{ itemMenuId: 'pizza', cantidad: 2 }])]),
    ).toEqual([]);
  });

  it('un componente sin Existencia cuenta como stock 0 y lleva su nombre', () => {
    const v = crearVerificadorStock({ semanaDesde, recetas, existencias: new Map() });
    const [alerta] = v.verificar([
      pron('p', '2026-11-12', CENA, [{ itemMenuId: 'pizza', cantidad: 1 }]),
    ]);
    expect(alerta).toMatchObject({ existenciaId: null, cantidad: 100 });
    expect(alerta!.descripcion).toContain('Harina');
    expect(alerta!.descripcion).toContain('desde la cena del jueves 12');
    expect(alerta!.descripcion).toContain('faltan 100 g para la semana');
  });

  it('un insumo sin Existencia toma la unidad de su unidad base', () => {
    const leche = insumo('l', 'Leche', { unidadBase: 'MILILITRO' });
    const v = crearVerificadorStock({
      semanaDesde,
      recetas: new Map([['flan', receta([[leche, 250]])]]),
      existencias: new Map(),
    });
    const [alerta] = v.verificar([
      pron('p', '2026-11-12', CENA, [{ itemMenuId: 'flan', cantidad: 1 }]),
    ]);
    expect(alerta!.descripcion).toContain('faltan 250 ml');
  });

  it('desde 1000 pasa los gramos a kg y los mililitros a l, con hasta un decimal', () => {
    const casos: [string, 'GRAMO' | 'MILILITRO', number, string, number][] = [
      ['Harina', 'GRAMO', 27_600, '27,6 kg', 27_600],
      ['Harina', 'GRAMO', 1000, '1 kg', 1000],
      ['Harina', 'GRAMO', 999, '999 g', 999],
      ['Leche', 'MILILITRO', 2_340, '2,3 l', 2_340],
    ];
    for (const [nombre, base, cantidad, texto, esperada] of casos) {
      const componente = insumo('x', nombre, { unidadBase: base });
      const v = crearVerificadorStock({
        semanaDesde,
        recetas: new Map([['plato', receta([[componente, cantidad]])]]),
        existencias: new Map(),
      });
      const [alerta] = v.verificar([
        pron('p', '2026-11-12', CENA, [{ itemMenuId: 'plato', cantidad: 1 }]),
      ]);
      expect(alerta!.descripcion).toContain(`faltan ${texto} para la semana`);
      expect(alerta!.cantidad).toBe(esperada);
    }
  });

  it('un plato sin receta no aporta consumo ni lanza error', () => {
    const v = crearVerificadorStock({
      semanaDesde,
      recetas,
      existencias: new Map([['h', stock(1000)]]),
    });
    expect(
      v.verificar([pron('p', '2026-11-09', CENA, [{ itemMenuId: 'huerfano', cantidad: 5 }])]),
    ).toEqual([]);
  });

  it('redondea el faltante hacia arriba', () => {
    const v = crearVerificadorStock({
      semanaDesde,
      recetas,
      existencias: new Map([['h', stock(0)]]),
    });
    const [alerta] = v.verificar([
      pron('p', '2026-11-09', CENA, [{ itemMenuId: 'pizza', cantidad: 1.005 }]),
    ]);
    expect(alerta!.cantidad).toBe(101);
  });
});

describe('verificador de mesas', () => {
  const horasPorFranja = new Map<string, number>([
    [ALMUERZO.id, 3],
    [CENA.id, 4],
    [MERIENDA.id, 2],
  ]);
  const ctx = (capacidadMesas: number[], reservados = new Map<string, number>()) =>
    crearVerificadorMesas({ capacidadMesas, horasPorFranja, reservados });

  it('alerta si los estimados superan la capacidad', () => {
    // capacidad 10 * 3 = 30; estimados 35.
    const [alerta] = ctx([4, 6]).verificar([pron('p', '2026-11-14', ALMUERZO, [], 35)]);
    expect(alerta).toMatchObject({
      tipo: 'CAPACIDAD_MESAS',
      severidad: 'ADVERTENCIA',
      cantidad: 5,
      pronosticoId: 'p',
      existenciaId: null,
      arquetipo: null,
    });
  });

  it('usa las reservas tomadas si son más que los estimados', () => {
    const v = ctx([10], new Map([['2026-11-14|f-cena', 50]]));
    const [alerta] = v.verificar([pron('p', '2026-11-14', CENA, [], 20)]);
    expect(alerta!.cantidad).toBe(10);
    expect(alerta!.descripcion).toContain('ya hay 50 cubiertos reservados');
  });

  it('con estimados mayores que las reservas habla de cubiertos esperados', () => {
    const v = ctx([10], new Map([['2026-11-14|f-cena', 20]]));
    const [alerta] = v.verificar([pron('p', '2026-11-14', CENA, [], 45)]);
    expect(alerta!.descripcion).toContain('se esperan 45 cubiertos');
  });

  it('justo en la capacidad no alerta', () => {
    expect(ctx([10]).verificar([pron('p', '2026-11-14', CENA, [], 40)])).toEqual([]);
  });

  it('0 cubiertos y 0 mesas no alerta', () => {
    expect(ctx([]).verificar([pron('p', '2026-11-14', CENA, [], 0)])).toEqual([]);
  });
});

describe('momentoLegible', () => {
  it('usa el nombre del servicio, también uno nuevo', () => {
    expect(momentoLegible('2026-11-09', MERIENDA)).toBe('en la merienda del lunes 9');
    expect(momentoLegible('2026-11-13', CENA)).toBe('en la cena del viernes 13');
    expect(momentoLegible('2026-11-14', ALMUERZO)).toBe('en el almuerzo del sábado 14');
  });

  it('sin terminación -o ni -a dice "el servicio de"', () => {
    expect(momentoLegible('2026-11-15', { nombre: 'Brunch' })).toBe(
      'en el servicio de brunch del domingo 15',
    );
  });

  it('las alertas de mesas nombran el servicio nuevo', () => {
    const v = crearVerificadorMesas({
      capacidadMesas: [4],
      horasPorFranja: new Map([[MERIENDA.id, 2]]),
      reservados: new Map(),
    });
    const [alerta] = v.verificar([pron('p', '2026-11-10', MERIENDA, [], 20)]);
    expect(alerta!.descripcion).toContain('En la merienda del martes 10 se esperan 20 cubiertos');
  });
});

describe('margen semanal y stock', () => {
  const semanaDesde = '2026-11-09';
  const dias = ['09', '10', '11', '12', '13', '14', '15'];
  // 14 servicios de media 11 y varianza 33.
  const semana = (demanda: { itemMenuId: string; cantidad: number }[]) =>
    dias.flatMap((d) =>
      [ALMUERZO, CENA].map((f) => ({
        ...pron(`p-${d}-${f.id}`, `2026-11-${d}`, f, demanda, 11),
        desvio: Math.sqrt(33),
      })),
    );
  const recetas = new Map([['pizza', receta([[harina, 100]])]]);
  const demanda = [{ itemMenuId: 'pizza', cantidad: 1 }]; // 1400 g la semana

  it('el margen de 14 servicios de media 11 y varianza 33 es 176/154', () => {
    expect(margenSemanal(semana(demanda))).toBeCloseTo(176 / 154, 10);
  });

  it('el margen es 1 con media 0 o con desvío 0', () => {
    expect(margenSemanal([pron('p', '2026-11-09', CENA, [], 0)])).toBe(1);
    expect(margenSemanal([pron('p', '2026-11-09', CENA, [], 10)])).toBe(1);
  });

  it('si no alcanza ni sin margen, avisa desde ese servicio y el faltante incluye el margen', () => {
    const v = crearVerificadorStock({
      semanaDesde,
      recetas,
      existencias: new Map([['h', stock(100)]]),
    });
    const alertas = v.verificar(semana(demanda));
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({
      pronosticoId: 'p-09-f-cena',
      severidad: 'CRITICA',
      cantidad: Math.ceil((1400 * 176) / 154 - 100 - 1e-9),
    });
  });

  it('si solo falta por el margen, ADVERTENCIA en el último servicio', () => {
    const v = crearVerificadorStock({
      semanaDesde,
      recetas,
      existencias: new Map([['h', stock(1500)]]),
    });
    const alertas = v.verificar(semana(demanda));
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({
      severidad: 'ADVERTENCIA',
      pronosticoId: 'p-15-f-cena',
      fecha: '2026-11-15',
      cantidad: Math.ceil((1400 * 176) / 154 - 1500 - 1e-9),
    });
    expect(alertas[0]!.descripcion).toContain('alcanza justo para la semana');
  });

  it('con desvío 0 todo da igual que antes', () => {
    const v = crearVerificadorStock({
      semanaDesde,
      recetas,
      existencias: new Map([['h', stock(1400)]]),
    });
    expect(v.verificar(semana(demanda).map((p) => ({ ...p, desvio: 0 })))).toEqual([]);
  });
});
