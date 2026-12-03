import { crearAzar, uuidDesde } from './azar';
import {
  consumoMedioDiario,
  generarStock,
  type ComponenteConCosto,
  type EntradaStock,
  type GrupoMerma,
} from './stock';
import { diasDelHistorial, instanteBA, sumarDias } from './reloj';
import { insumosNecesarios, type Receta } from '../domain/receta/receta';
import type { CuentaCerrada } from './tipos';
import { abreEl } from '@pgim/shared';

const HOY = '2026-11-27';
const DIAS = diasDelHistorial(HOY).slice(-28);
const PICO = [14, 15, 16];
const SEMILLA = 7;

function insumo(
  id: string,
  nombre: string,
  unidadBase: 'GRAMO' | 'MILILITRO' | 'UNIDAD',
  costoHoy: number,
): ComponenteConCosto {
  return {
    id,
    nombre,
    tipo: 'INSUMO',
    unidadBase,
    activo: true,
    costoCompraVigente: costoHoy,
    llevaStock: false,
    receta: null,
    costoHoy,
    tasa: 0.023,
    ruido: [0.004, -0.003, 0.002, -0.004, 0.001, 0.003],
  };
}

const MOTIVOS_VARIADOS = [
  ['VENCIMIENTO', 1],
  ['DETERIORO', 1],
  ['PREPARACION', 1],
  ['ERROR', 1],
  ['RECEPCION', 1],
] as const;
const PRESUPUESTO = 60_000;

function armar(escasos: string[], pico = true, mermas?: GrupoMerma[]) {
  const azar = crearAzar(SEMILLA);
  const tomate = insumo('tomate', 'Tomate', 'GRAMO', 4.2);
  const aceite = insumo('aceite', 'Aceite', 'MILILITRO', 2.4);
  const carne = insumo('carne', 'Carne', 'GRAMO', 12);
  const papa = insumo('papa', 'Papa', 'GRAMO', 1.5);
  const harina = insumo('harina', 'Harina', 'GRAMO', 1.1);
  const lechuga = insumo('lechuga', 'Lechuga', 'GRAMO', 3);
  const cerveza = insumo('cerveza', 'Cerveza', 'UNIDAD', 900);
  const salsa: ComponenteConCosto = {
    ...insumo('salsa', 'Salsa', 'GRAMO', 0),
    tipo: 'INTERMEDIO',
    llevaStock: true,
    costoCompraVigente: null,
    receta: {
      rendimiento: 1000,
      instrucciones: null,
      lineas: [
        { componente: tomate, cantidad: 800, unidad: 'GRAMO', porcentajeMerma: 5 },
        { componente: aceite, cantidad: 100, unidad: 'MILILITRO', porcentajeMerma: 0 },
      ],
    },
  };
  const receta = (lineas: Receta['lineas']): Receta => ({
    rendimiento: 1,
    instrucciones: null,
    lineas,
  });
  const recetas = new Map<string, Receta>([
    [
      'milanesa',
      receta([
        { componente: carne, cantidad: 250, unidad: 'GRAMO', porcentajeMerma: 10 },
        { componente: papa, cantidad: 300, unidad: 'GRAMO', porcentajeMerma: 0 },
        { componente: salsa, cantidad: 80, unidad: 'GRAMO', porcentajeMerma: 0 },
      ]),
    ],
    [
      'pasta',
      receta([
        { componente: harina, cantidad: 120, unidad: 'GRAMO', porcentajeMerma: 0 },
        { componente: salsa, cantidad: 150, unidad: 'GRAMO', porcentajeMerma: 0 },
      ]),
    ],
    [
      'ensalada',
      receta([
        { componente: lechuga, cantidad: 150, unidad: 'GRAMO', porcentajeMerma: 0 },
        { componente: tomate, cantidad: 100, unidad: 'GRAMO', porcentajeMerma: 0 },
      ]),
    ],
  ]);
  const todos = [tomate, aceite, carne, papa, harina, lechuga, cerveza, salsa];
  const componentes = new Map(todos.map((c) => [c.id, c]));
  const existenciaIds = new Map(todos.map((c) => [c.id, uuidDesde(azar)]));
  const platos = ['milanesa', 'pasta', 'ensalada', 'cerveza'];
  const consumos: CuentaCerrada['lineasEntregadas'] = [];
  DIAS.forEach((dia, i) => {
    const lineas = (PICO.includes(i) && pico ? 2 : 1) * azar.entero(26, 40);
    for (let j = 0; j < lineas; j++) {
      const hora = azar() < 0.45 ? azar.entero(12, 15) : azar.entero(20, 23);
      consumos.push({
        id: uuidDesde(azar),
        itemMenuId: azar.elegir(platos),
        cantidad: azar.entero(1, 3),
        fecha: instanteBA(dia, `${hora}:00`, azar.entero(0, 59)),
      });
    }
  });
  const entrada: EntradaStock = {
    sucursalId: uuidDesde(azar),
    dias: DIAS,
    consumos,
    recetas,
    reventa: new Map([['cerveza', 'cerveza']]),
    componentes,
    existenciaIds,
    empleados: { gerente: 'gerente-1', cocina: ['cocina-1', 'cocina-2'] },
    escasos: new Set(escasos),
    mermas: mermas ?? [{ presupuesto: PRESUPUESTO, motivos: MOTIVOS_VARIADOS }],
    nombresPlato: new Map([
      ['milanesa', 'Milanesa'],
      ['pasta', 'Pasta'],
      ['ensalada', 'Ensalada'],
      ['cerveza', 'Cerveza'],
    ]),
  };
  return { entrada, todos };
}

const ESCASOS = ['lechuga', 'cerveza'];
// Lo que ve Métricas: Σ |cantidad| × costo unitario.
const valorMerma = (movs: { cantidad: unknown; costoUnitario?: unknown }[]): number =>
  movs.reduce((t, m) => t + Math.abs(Number(m.cantidad)) * Number(m.costoUnitario), 0);
const FIN = instanteBA(HOY, '00:00').getTime();
const INICIO = instanteBA(DIAS[0]!, '00:00').getTime();

describe('generarStock', () => {
  const { entrada, todos } = armar(ESCASOS);
  const s = generarStock(crearAzar(SEMILLA + 1), entrada);
  const idDe = (id: string) => entrada.existenciaIds.get(id)!;
  const deComp = (id: string) => s.movimientos.filter((m) => m.existenciaId === idDe(id));

  it('el saldo nunca baja de 0, ni en el orden devuelto ni ordenando por fecha con lo positivo primero', () => {
    const recorrer = (movs: typeof s.movimientos) => {
      const saldo = new Map<string, number>();
      for (const m of movs) {
        const nuevo = Math.round(((saldo.get(m.existenciaId) ?? 0) + Number(m.cantidad)) * 1000);
        expect(nuevo).toBeGreaterThanOrEqual(0);
        saldo.set(m.existenciaId, nuevo / 1000);
      }
    };
    recorrer(s.movimientos);
    const porFecha = s.movimientos
      .map((m, i) => ({ m, i }))
      .sort(
        (a, b) =>
          (a.m.fecha as Date).getTime() - (b.m.fecha as Date).getTime() ||
          Number(Number(a.m.cantidad) <= 0) - Number(Number(b.m.cantidad) <= 0) ||
          a.i - b.i,
      )
      .map((x) => x.m);
    recorrer(porFecha);
    const fechas = s.movimientos.map((m) => (m.fecha as Date).getTime());
    expect([...fechas].sort((a, b) => a - b)).toEqual(fechas);
  });

  it('todo cae dentro del historial, antes de hoy', () => {
    for (const m of s.movimientos) {
      const t = (m.fecha as Date).getTime();
      expect(t).toBeGreaterThanOrEqual(INICIO);
      expect(t).toBeLessThan(FIN);
    }
    for (const t of s.tandas) expect((t.fecha as Date).getTime()).toBeLessThan(FIN);
  });

  it('existenciaFinal es la suma de sus movimientos, con signo', () => {
    for (const c of todos) {
      const suma = deComp(c.id).reduce((acc, m) => acc + Number(m.cantidad), 0);
      expect(s.existenciaFinal.get(c.id)).toBeCloseTo(suma, 3);
    }
  });

  it('cada línea entregada genera un CONSUMO_PEDIDO por componente, con lineaPedidoId', () => {
    for (const l of entrada.consumos) {
      const esperado = entrada.recetas.has(l.itemMenuId)
        ? insumosNecesarios(entrada.recetas.get(l.itemMenuId)!, l.cantidad)
        : new Map([[entrada.reventa.get(l.itemMenuId)!, l.cantidad]]);
      for (const [id, q] of esperado) {
        const movs = s.movimientos.filter(
          (m) =>
            m.tipo === 'CONSUMO_PEDIDO' && m.lineaPedidoId === l.id && m.existenciaId === idDe(id),
        );
        expect(movs).toHaveLength(1);
        expect(Number(movs[0]!.cantidad)).toBeCloseTo(-q, 3);
        expect((movs[0]!.fecha as Date).getTime()).toBe(l.fecha.getTime());
      }
    }
  });

  it('el día 0 arranca con "Stock inicial" y el último INGRESO de cada insumo cuesta costoHoy', () => {
    for (const c of todos.filter((x) => x.tipo === 'INSUMO')) {
      const ingresos = deComp(c.id).filter((m) => m.tipo === 'INGRESO');
      expect(ingresos[0]!.motivo).toBe('Stock inicial');
      expect(Number(ingresos.at(-1)!.costoUnitario)).toBeCloseTo(c.costoHoy, 4);
      expect(s.costoVigente.get(c.id)).toBeCloseTo(c.costoHoy, 4);
      for (const m of ingresos) expect(['gerente-1', 'cocina-1']).toContain(m.empleadoId);
    }
  });

  it('cada PRODUCCION tiene su tanda y sus CONSUMO_PRODUCCION, con cantidadTeorica', () => {
    expect(s.tandas.length).toBeGreaterThan(0);
    for (const t of s.tandas) {
      const movs = s.movimientos.filter((m) => m.tandaId === t.id);
      const prod = movs.filter((m) => m.tipo === 'PRODUCCION');
      expect(prod).toHaveLength(1);
      expect(prod[0]!.existenciaId).toBe(idDe(t.intermedioId));
      expect(Number(prod[0]!.cantidad)).toBeCloseTo(Number(t.cantidadObtenida), 3);
      const ratio = Number(t.cantidadObtenida) / Number(t.cantidadEsperada);
      expect(ratio).toBeGreaterThanOrEqual(0.95);
      expect(ratio).toBeLessThanOrEqual(1.02);
      const cons = movs.filter((m) => m.tipo === 'CONSUMO_PRODUCCION');
      expect(cons.length).toBeGreaterThan(0);
      for (const c of cons) {
        expect(Number(c.cantidad)).toBeLessThan(0);
        expect(Number(c.cantidadTeorica)).toBeLessThan(0);
      }
      expect(Number(prod[0]!.costoUnitario)).toBeGreaterThan(0);
    }
  });

  it('la MERMA guarda cantidad negativa y motivoMerma, y vale cerca del presupuesto', () => {
    const mermas = s.movimientos.filter((x) => x.tipo === 'MERMA');
    expect(mermas.length).toBeGreaterThan(0);
    for (const m of mermas) {
      expect(m.motivoMerma).toBeTruthy();
      expect(Number(m.cantidad)).toBeLessThan(0);
    }
    expect(valorMerma(mermas)).toBeGreaterThan(PRESUPUESTO * 0.85);
    expect(valorMerma(mermas)).toBeLessThan(PRESUPUESTO * 1.15);
    expect(new Set(mermas.map((m) => m.motivoMerma)).size).toBeGreaterThan(1);
  });

  it('un grupo concentrado pierde solo de sus componentes y motivos, con más peso al final', () => {
    const grupos: GrupoMerma[] = [
      {
        presupuesto: PRESUPUESTO,
        componentes: new Set(['carne', 'papa']),
        motivos: [
          ['VENCIMIENTO', 6],
          ['DETERIORO', 4],
        ],
        eventosPorSemana: 4,
        pesoFinal: { dias: 7, factor: 5 },
      },
    ];
    const { entrada: e } = armar(ESCASOS, true, grupos);
    const sal = generarStock(crearAzar(SEMILLA + 3), e);
    const mermas = sal.movimientos.filter((x) => x.tipo === 'MERMA');
    const ids = new Set(['carne', 'papa'].map((c) => e.existenciaIds.get(c)!));
    expect(mermas.every((m) => ids.has(m.existenciaId))).toBe(true);
    expect(
      mermas.every((m) => ['VENCIMIENTO', 'DETERIORO'].includes(m.motivoMerma as string)),
    ).toBe(true);
    expect(valorMerma(mermas)).toBeGreaterThan(PRESUPUESTO * 0.85);
    expect(valorMerma(mermas)).toBeLessThan(PRESUPUESTO * 1.15);
    const corte = instanteBA(sumarDias(HOY, -7), '00:00').getTime();
    const final = mermas.filter((m) => (m.fecha as Date).getTime() >= corte);
    expect(valorMerma(final)).toBeGreaterThan(valorMerma(mermas) * 0.5);
  });

  it('los AJUSTE guardan la diferencia contada, distinta de 0', () => {
    for (const m of s.movimientos.filter((x) => x.tipo === 'AJUSTE')) {
      expect(Number(m.cantidad)).not.toBe(0);
      expect(m.motivo).toBeTruthy();
    }
  });

  it('al final, solo los escasos cubren de 3 a 5 días; el resto, 10 o más', () => {
    for (const c of todos) {
      const media = consumoMedioDiario(deComp(c.id), idDe(c.id), DIAS.length);
      const dias = s.existenciaFinal.get(c.id)! / media;
      if (ESCASOS.includes(c.id)) {
        expect(dias).toBeGreaterThanOrEqual(3);
        expect(dias).toBeLessThanOrEqual(5);
      } else {
        expect(dias).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('ninguna tanda de la última semana supera a la mayor de las anteriores', () => {
    const corte = FIN - 7 * 24 * 3600_000;
    const porIntermedio = new Map<string, { antes: number; ultima: number }>();
    for (const t of s.tandas) {
      const x = porIntermedio.get(t.intermedioId) ?? { antes: 0, ultima: 0 };
      const cant = Number(t.cantidadObtenida);
      if ((t.fecha as Date).getTime() < corte) x.antes = Math.max(x.antes, cant);
      else x.ultima = Math.max(x.ultima, cant);
      porIntermedio.set(t.intermedioId, x);
    }
    expect(porIntermedio.size).toBeGreaterThan(0);
    for (const x of porIntermedio.values()) expect(x.ultima).toBeLessThanOrEqual(x.antes);
  });

  it('las compras adelantadas dejan una alerta STOCK_INSUFICIENTE resuelta, con un máximo de 2 por mes', () => {
    expect(s.alertas.length).toBeGreaterThanOrEqual(1);
    const porMes = new Map<string, number>();
    for (const a of s.alertas) {
      expect(a.tipo).toBe('STOCK_INSUFICIENTE');
      expect(a.severidad).toBe('CRITICA');
      expect(a.resuelta).toBe(true);
      expect(a.sucursalId).toBe(entrada.sucursalId);
      expect(a.descripcion).toMatch(/^No alcanzó .+ para (Milanesa|Pasta|Ensalada|Cerveza)$/);
      expect(a.existenciaId).toBeTruthy();
      expect(a.itemMenuId).toBeTruthy();
      const mes = (a.creadaEn as Date).toISOString().slice(0, 7);
      porMes.set(mes, (porMes.get(mes) ?? 0) + 1);
    }
    for (const cuantas of porMes.values()) expect(cuantas).toBeLessThanOrEqual(2);
  });

  it('con la misma semilla, la salida es idéntica', () => {
    const otra = generarStock(crearAzar(SEMILLA + 1), armar(ESCASOS).entrada);
    expect(JSON.stringify(otra, (_, v) => (v instanceof Map ? [...v] : v))).toBe(
      JSON.stringify(s, (_, v) => (v instanceof Map ? [...v] : v)),
    );
  });

  it('sin escasos, todos cubren 10 días o más', () => {
    const { entrada: e, todos: t } = armar([], false);
    const r = generarStock(crearAzar(3), e);
    for (const c of t) {
      const movs = r.movimientos.filter((m) => m.existenciaId === e.existenciaIds.get(c.id));
      const media = consumoMedioDiario(movs, e.existenciaIds.get(c.id)!, DIAS.length);
      expect(r.existenciaFinal.get(c.id)! / media).toBeGreaterThanOrEqual(10);
    }
    expect(sumarDias(DIAS.at(-1)!, 1)).toBe(HOY);
  });

  it('con día de cierre, ni mermas ni tandas caen en un día cerrado', () => {
    const { entrada: base } = armar(ESCASOS);
    const diasCierre = ['LUNES' as const];
    const diaDe = (fecha: unknown) =>
      new Date((fecha as Date).getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
    // Como en la seed real, un día cerrado no tiene pedidos.
    const e: EntradaStock = {
      ...base,
      diasCierre,
      consumos: base.consumos.filter((c) => abreEl(diasCierre, diaDe(c.fecha))),
    };
    expect(DIAS.some((d) => !abreEl(diasCierre, d))).toBe(true);
    const r = generarStock(crearAzar(SEMILLA + 5), e);
    expect(r.tandas.length).toBeGreaterThan(0);
    expect(r.movimientos.some((m) => m.tipo === 'MERMA')).toBe(true);
    for (const t of r.tandas) expect(abreEl(diasCierre, diaDe(t.fecha))).toBe(true);
    for (const m of r.movimientos.filter((x) => x.tipo === 'MERMA')) {
      expect(abreEl(diasCierre, diaDe(m.fecha))).toBe(true);
    }
  });
});
