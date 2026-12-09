// Stock y producción de la seed de producción, por sucursal: compras, tandas, mermas, ajustes y el
// consumo de cada línea entregada. Todo sale del azar con semilla; las cantidades se llevan en
// milésimas enteras (como el Decimal(14,3) de la base), así que el saldo nunca baja de 0.
import { abreEl, type DiaSemana } from '@pgim/shared';
import type { Prisma } from '../generated/prisma/client';
import {
  tieneStock,
  insumosNecesarios,
  type Componente,
  type Receta,
} from '../domain/receta/receta';
import { costoTanda, type ConsumoTanda } from '../domain/tanda/tanda';
import { uuidDesde, type Azar } from './azar';
import { costoEnFecha } from './precios';
import { instanteBA, sumarDias } from './reloj';
import type { CuentaCerrada } from './tipos';

export type MotivoMerma =
  'VENCIMIENTO' | 'DETERIORO' | 'PREPARACION' | 'ERROR' | 'RECEPCION' | 'OTRO';

export interface ComponenteConCosto extends Componente {
  costoHoy: number;
  // Inflación mensual propia y ruido mensual (fracción; 0,005 = 0,5 pp), como pide `costoEnFecha`.
  tasa: number;
  ruido: number[];
}

// Un grupo de mermas: un presupuesto en pesos (cantidad × costo unitario) repartido en eventos.
// Lo define el orquestador por sucursal; cada grupo sortea sus propios eventos.
export interface GrupoMerma {
  // Valor total de la merma de los 6 meses, en pesos.
  presupuesto: number;
  // Si se indica, solo se pierde de estos componentes.
  componentes?: ReadonlySet<string>;
  // Motivos posibles, con su peso relativo.
  motivos: readonly (readonly [MotivoMerma, number])[];
  // Eventos por semana (1,5 si no se indica).
  eventosPorSemana?: number;
  // Más peso en los últimos `dias` días del historial.
  pesoFinal?: { dias: number; factor: number };
}

export interface EntradaStock {
  sucursalId: string;
  dias: string[];
  consumos: CuentaCerrada['lineasEntregadas'];
  recetas: Map<string, Receta>;
  // Platos sin receta que se revenden: descuentan una unidad del insumo.
  reventa: Map<string, string>;
  componentes: Map<string, ComponenteConCosto>;
  existenciaIds: Map<string, string>;
  empleados: { gerente: string; cocina: string[] };
  // Insumos o intermedios que quedan bajos (3 a 5 días) al final; los elige el orquestador.
  escasos: Set<string>;
  // Mermas de la sucursal.
  mermas: readonly GrupoMerma[];
  // Nombre de cada plato, para el texto de la alerta.
  nombresPlato: Map<string, string>;
  // Días de la semana en que la sucursal no abre: no hay mermas ni tandas esos días.
  diasCierre?: readonly DiaSemana[];
}

export interface SalidaStock {
  movimientos: Prisma.MovimientoStockCreateManyInput[];
  tandas: Prisma.TandaProduccionCreateManyInput[];
  existenciaFinal: Map<string, number>;
  costoVigente: Map<string, number>;
  alertas: Prisma.AlertaCreateManyInput[];
}

const MIN_MS = 60_000;
const DIAS_VENTANA_FINAL = 7;
const OFFSET_BA_MS = 3 * 3_600_000;
const milli = (x: number): number => Math.round(x * 1000);
const aUnidades = (m: number): number => m / 1000;
const aCostoDb = (x: number): number => Math.round(x * 10_000) / 10_000;

// Consumo medio diario de una existencia (unidad base): lo que descontaron los pedidos y las
// tandas, repartido en todos los días del historial.
export function consumoMedioDiario(
  movimientos: Prisma.MovimientoStockCreateManyInput[],
  existenciaId: string,
  nDias: number,
): number {
  let total = 0;
  for (const m of movimientos) {
    if (m.existenciaId !== existenciaId) continue;
    if (m.tipo === 'CONSUMO_PEDIDO' || m.tipo === 'CONSUMO_PRODUCCION') total -= Number(m.cantidad);
  }
  return total / nDias;
}

interface PlanTanda {
  intermedio: string;
  esperada: number;
  obtenida: number;
  consumos: { id: string; teorica: number; usada: number }[];
  empleado: string;
}

const SEMANA_FINAL = 7;

export function generarStock(azar: Azar, entrada: EntradaStock): SalidaStock {
  const { dias, componentes, escasos } = entrada;
  const diasCierre = entrada.diasCierre ?? [];
  const n = dias.length;
  const hoy = sumarDias(dias[n - 1]!, 1);
  const inicioVentana = Math.max(0, n - DIAS_VENTANA_FINAL);
  const indiceDia = new Map(dias.map((d, i) => [d, i]));
  const ids = [...componentes.values()]
    .filter(tieneStock)
    .map((c) => c.id)
    .sort();
  for (const id of ids) {
    if (!entrada.existenciaIds.has(id)) throw new Error(`Falta la existencia de ${id}`);
  }
  const comp = (id: string): ComponenteConCosto => componentes.get(id)!;
  const esInsumo = (id: string): boolean => comp(id).tipo === 'INSUMO';

  // ── Demanda real de cada día ──
  const unitario = new Map<string, Map<string, number>>();
  const consumoUnitario = (itemMenuId: string): Map<string, number> => {
    let m = unitario.get(itemMenuId);
    if (!m) {
      const receta = entrada.recetas.get(itemMenuId);
      const reventa = entrada.reventa.get(itemMenuId);
      m = receta
        ? insumosNecesarios(receta, 1)
        : reventa
          ? new Map([[reventa, 1]])
          : new Map<string, number>();
      unitario.set(itemMenuId, m);
    }
    return m;
  };
  const demanda = new Map<string, number[]>(ids.map((id) => [id, new Array<number>(n).fill(0)]));
  interface LineaConsumo {
    lineaId: string;
    fecha: Date;
    dia: number;
    comp: string;
    milli: number;
  }
  const lineasDelDia: LineaConsumo[][] = Array.from({ length: n }, () => []);
  const primeraLinea = new Array<number>(n).fill(Infinity);
  const platoDelDia = new Map<string, string>(); // `${dia}|${comp}` → primer plato que lo usa
  const platosDe = new Map<string, string>(); // comp → algún plato que lo usa
  const ordenadas = [...entrada.consumos].sort(
    (a, b) => a.fecha.getTime() - b.fecha.getTime() || (a.id < b.id ? -1 : 1),
  );
  for (const l of ordenadas) {
    const dia = indiceDia.get(
      new Date(l.fecha.getTime() - OFFSET_BA_MS).toISOString().slice(0, 10),
    );
    if (dia === undefined) throw new Error('Una línea cae fuera de los días del historial');
    primeraLinea[dia] = Math.min(primeraLinea[dia]!, l.fecha.getTime());
    for (const [id, q] of consumoUnitario(l.itemMenuId)) {
      const cant = milli(q * l.cantidad);
      if (cant <= 0) continue;
      if (!demanda.has(id)) throw new Error(`El consumo usa ${id}, que no lleva stock`);
      lineasDelDia[dia]!.push({ lineaId: l.id, fecha: l.fecha, dia, comp: id, milli: cant });
      demanda.get(id)![dia]! += cant;
      if (!platoDelDia.has(`${dia}|${id}`)) platoDelDia.set(`${dia}|${id}`, l.itemMenuId);
      if (!platosDe.has(id)) platosDe.set(id, l.itemMenuId);
    }
  }

  // ── Profundidad: un intermedio con stock que usa a otro se produce después ──
  const profundidad = new Map<string, number>();
  const profundidadDe = (id: string): number => {
    const dado = profundidad.get(id);
    if (dado !== undefined) return dado;
    const c = comp(id);
    let p = 0;
    if (c.tipo !== 'INSUMO' && c.receta) {
      for (const dep of insumosNecesarios(c.receta, 1).keys()) {
        if (dep !== id && componentes.has(dep)) p = Math.max(p, 1 + profundidadDe(dep));
      }
    }
    profundidad.set(id, p);
    return p;
  };
  for (const id of ids) profundidadDe(id);
  const intermedios = ids.filter((id) => !esInsumo(id));
  for (const id of intermedios) {
    if (!comp(id).receta) throw new Error(`${id} lleva stock pero no tiene receta`);
  }
  const intermediosDesc = [...intermedios].sort(
    (a, b) => profundidad.get(b)! - profundidad.get(a)! || (a < b ? -1 : 1),
  );

  // ── Consumo medio estimado (pedidos directos + lo que consumen las tandas) ──
  const medio = new Map<string, number>();
  const indirecto = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const id of ids) medio.set(id, demanda.get(id)!.reduce((s, x) => s + x, 0) / n);
  for (const id of intermediosDesc) {
    const total = medio.get(id)! + indirecto.get(id)!;
    medio.set(id, total);
    if (total <= 0) continue;
    for (const [dep, q] of insumosNecesarios(comp(id).receta!, aUnidades(total) / 0.985)) {
      indirecto.set(dep, indirecto.get(dep)! + milli(q) * 1.01);
    }
  }
  for (const id of ids) {
    if (!intermedios.includes(id)) medio.set(id, medio.get(id)! + indirecto.get(id)!);
  }
  // Demanda directa restante desde el día d (inclusive).
  const restante = new Map<string, number[]>();
  for (const id of ids) {
    const d = demanda.get(id)!;
    const r = new Array<number>(n + 1).fill(0);
    for (let i = n - 1; i >= 0; i--) r[i] = r[i + 1]! + d[i]!;
    restante.set(id, r);
  }

  // ── Parámetros por componente (en días de consumo medio) ──
  const par = new Map<
    string,
    { rop: number; objetivo: number; final: number; produccion: number }
  >();
  for (const id of ids) {
    par.set(id, {
      rop: 3.5 + azar(),
      objetivo: 7.5 + azar(),
      final: escasos.has(id) ? 3.8 + azar() * 0.4 : 11.5 + azar(),
      produccion: escasos.has(id) ? 4 : 4.5 + azar(),
    });
  }

  // ── Calendario de compras: 1 o 2 días por semana ──
  const unaVez = azar.ponderado<boolean>([
    [true, 0.25],
    [false, 0.75],
  ]);
  const diaSemana0 = azar.entero(0, 6);
  const diasDeCompra = new Set<number>([diaSemana0]);
  if (!unaVez) diasDeCompra.add((diaSemana0 + 3) % 7);
  const semanaDe = (i: number): number => new Date(`${dias[i]}T00:00:00Z`).getUTCDay();

  // ── Mermas y ajustes ──
  // Las mermas se sortean como eventos con un valor en pesos; la cantidad se fija cada día con el
  // costo vigente de ese momento, así el valor total queda cerca del presupuesto de cada grupo.
  interface EventoMerma {
    comp: string;
    valor: number;
    motivo: MotivoMerma;
  }
  const eventosMerma = new Map<number, EventoMerma[]>();
  const ajustes = new Map<number, { comp: string; delta: number }[]>();
  const candidatos = ids.filter((id) => medio.get(id)! > 0 && !escasos.has(id));
  const entero = (id: string, x: number): number =>
    comp(id).unidadBase === 'UNIDAD'
      ? Math.max(1000, Math.round(x / 1000) * 1000)
      : Math.max(1, Math.round(x));
  // Los dos primeros días todavía no hay costo vigente ni existencias.
  const PRIMER_DIA_MERMA = 2;
  for (const g of entrada.mermas) {
    if (g.presupuesto <= 0) continue;
    // Un grupo con componentes propios los pierde aunque estén escasos al final: las mermas
    // entran en la necesidad del día y la compra se adelanta.
    const pool = g.componentes
      ? ids.filter((id) => g.componentes!.has(id) && medio.get(id)! > 0)
      : candidatos;
    if (pool.length === 0) throw new Error('Un grupo de mermas no tiene componentes candidatos');
    const pesos: [number, number][] = [];
    for (let d = PRIMER_DIA_MERMA; d < n; d++) {
      if (!abreEl(diasCierre, dias[d]!)) continue;
      pesos.push([d, g.pesoFinal && d >= n - g.pesoFinal.dias ? g.pesoFinal.factor : 1]);
    }
    if (pesos.length === 0) continue;
    const cuantos = Math.max(1, Math.round((pesos.length / 7) * (g.eventosPorSemana ?? 1.5)));
    const crudos = Array.from({ length: cuantos }, () => 0.4 + azar() * 1.2);
    const suma = crudos.reduce((x, y) => x + y, 0);
    for (const crudo of crudos) {
      const d = azar.ponderado<number>(pesos);
      const lista = eventosMerma.get(d) ?? [];
      lista.push({
        comp: azar.elegir(pool),
        valor: (g.presupuesto * crudo) / suma,
        motivo: azar.ponderado<MotivoMerma>(
          g.motivos.map(([m, w]) => [m, w] as [MotivoMerma, number]),
        ),
      });
      eventosMerma.set(d, lista);
    }
  }
  const meses = new Map<string, number[]>();
  dias.forEach((d, i) => meses.set(d.slice(0, 7), [...(meses.get(d.slice(0, 7)) ?? []), i]));
  if (candidatos.length > 0) {
    for (const idxs of meses.values()) {
      if (idxs.length >= 5) {
        const d = idxs[azar.entero(0, idxs.length - 1)]!;
        const id = azar.elegir(candidatos);
        const signo = azar() < 0.6 ? -1 : 1;
        const lista = ajustes.get(d) ?? [];
        lista.push({ comp: id, delta: signo * entero(id, medio.get(id)! * (0.1 + azar() * 0.25)) });
        ajustes.set(d, lista);
      }
    }
  }

  // ── Simulación día por día ──
  const saldo = new Map<string, number>(ids.map((id) => [id, 0]));
  const vigente = new Map<string, number>();
  const ingresoEnVentana = new Set<string>();
  const movimientos: Prisma.MovimientoStockCreateManyInput[] = [];
  const tandas: Prisma.TandaProduccionCreateManyInput[] = [];
  const alertas: Prisma.AlertaCreateManyInput[] = [];
  const alertasPorMes = new Map<string, number>();
  const cocinaOGerente = (): string =>
    entrada.empleados.cocina.length > 0
      ? azar.elegir(entrada.empleados.cocina)
      : entrada.empleados.gerente;
  const compradorDeIngreso = (): string =>
    entrada.empleados.cocina.length > 0 && azar() < 0.5
      ? entrada.empleados.cocina[0]!
      : entrada.empleados.gerente;

  const consumido = new Map<string, number>();
  const mover = (
    id: string,
    tipo: Prisma.MovimientoStockCreateManyInput['tipo'],
    cantidadMilli: number,
    costo: number,
    fecha: Date,
    extra: Partial<Prisma.MovimientoStockCreateManyInput> = {},
  ): void => {
    const nuevo = (saldo.get(id) ?? 0) + cantidadMilli;
    if (nuevo < 0) throw new Error(`El saldo de ${id} bajaría de 0 el ${fecha.toISOString()}`);
    saldo.set(id, nuevo);
    if (tipo === 'CONSUMO_PEDIDO' || tipo === 'CONSUMO_PRODUCCION') {
      consumido.set(id, (consumido.get(id) ?? 0) - cantidadMilli);
    }
    movimientos.push({
      id: uuidDesde(azar),
      existenciaId: entrada.existenciaIds.get(id)!,
      tipo,
      cantidad: aUnidades(cantidadMilli),
      costoUnitario: aCostoDb(costo),
      fecha,
      ...extra,
    });
  };

  for (let d = 0; d < n; d++) {
    const dia = dias[d]!;
    const enVentana = d >= inicioVentana;
    const ultimo = d === n - 1;
    // La reposición final se reparte en la última semana: cada día se exige una fracción
    // creciente de la cobertura que se busca al cierre, y no una tanda enorme el último día.
    const avance = d >= n - SEMANA_FINAL ? (d - (n - SEMANA_FINAL) + 1) / SEMANA_FINAL : 0;
    const base = new Date(
      Math.min(instanteBA(dia, '08:00').getTime(), primeraLinea[d]! - 4 * 60 * MIN_MS),
    );
    const en = (minutos: number): Date => new Date(base.getTime() + minutos * MIN_MS);

    // Necesidad del día de cada componente: pedidos + mermas + ajustes negativos + tandas.
    const R = new Map<string, number>(ids.map((id) => [id, demanda.get(id)![d]!]));
    // Solo lo que se consume (pedidos y tandas): con eso el último día se mide la cobertura
    // contra el consumo medio real de todo el historial.
    const RC = new Map(R);
    const medioReal = (id: string): number => ((consumido.get(id) ?? 0) + RC.get(id)!) / n;
    // La cantidad de cada merma sale del costo vigente al empezar el día.
    const mermasHoy = (eventosMerma.get(d) ?? []).flatMap((e) => {
      const costo = vigente.get(e.comp) ?? comp(e.comp).costoHoy;
      if (!(costo > 0)) return [];
      return [{ comp: e.comp, motivo: e.motivo, milli: entero(e.comp, (e.valor / costo) * 1000) }];
    });
    for (const m of mermasHoy) R.set(m.comp, R.get(m.comp)! + m.milli);
    for (const a of ajustes.get(d) ?? []) if (a.delta < 0) R.set(a.comp, R.get(a.comp)! - a.delta);

    // Tandas: primero las de los intermedios que usan a otros.
    const plan: PlanTanda[] = [];
    // Un día cerrado no se cocina: la reposición la hacen los días abiertos.
    for (const id of abreEl(diasCierre, dia) ? intermediosDesc : []) {
      const m = medio.get(id)!;
      const p = par.get(id)!;
      const rt = R.get(id)!;
      const s = saldo.get(id)!;
      let objetivo = 0;
      if (s - rt < 2 * m || s < rt) objetivo = rt + p.produccion * m - s;
      if (avance > 0) {
        const fin = s - rt;
        const piso = escasos.has(id) ? 3.2 : 10.3;
        const mr = medioReal(id);
        if (fin < piso * mr * avance) {
          objetivo = Math.max(objetivo, rt + p.final * mr * avance - s);
        }
      }
      if (objetivo <= 0) continue;
      const esperada = Math.ceil(objetivo / 0.955) + 2;
      const obtenida = Math.round(esperada * (0.955 + azar() * 0.065));
      const consumos = [...insumosNecesarios(comp(id).receta!, aUnidades(esperada))]
        .map(([dep, q]) => {
          const teorica = milli(q);
          return { id: dep, teorica, usada: Math.round(teorica * (0.99 + azar() * 0.04)) };
        })
        .filter((c) => c.teorica > 0 || c.usada > 0);
      for (const c of consumos) {
        R.set(c.id, R.get(c.id)! + c.usada);
        RC.set(c.id, RC.get(c.id)! + c.usada);
      }
      plan.push({ intermedio: id, esperada, obtenida, consumos, empleado: cocinaOGerente() });
    }

    // Compras de insumos.
    const compras: { id: string; cantidad: number; inicial: boolean; adelantada: boolean }[] = [];
    for (const id of ids) {
      if (!esInsumo(id)) continue;
      const m = medio.get(id)!;
      const rc = R.get(id)!;
      const s = saldo.get(id)!;
      if (m <= 0 && rc <= 0) continue;
      const p = par.get(id)!;
      const programada = diasDeCompra.has(semanaDe(d));
      const manana = d + 1 < n ? demanda.get(id)![d + 1]! + (indirecto.get(id) ?? 0) : 0;
      const proyectado = s - rc;
      let compra = 0;
      let adelantada = false;
      if (enVentana) {
        const resto = restante.get(id)![d]! + (indirecto.get(id) ?? 0) * (n - d);
        const fin = s - resto;
        const alFinal = resto + p.final * m - s;
        const histeresis = escasos.has(id) ? 0 : 0.8 * m;
        if (programada && fin < p.final * m - histeresis && alFinal > 0) compra = alFinal;
        else if (!programada && proyectado < manana) {
          compra = Math.max(alFinal, rc + manana - s);
          adelantada = true;
        }
      } else if (programada && proyectado <= p.rop * m) {
        compra = rc + p.objetivo * m - s;
      } else if (!programada && proyectado < manana) {
        compra = rc + p.objetivo * m - s;
        adelantada = true;
      }
      if (avance > 0) {
        const fin = s + compra - rc;
        const piso = escasos.has(id) ? 3.2 : 10.3;
        const mr = medioReal(id);
        if (fin < piso * mr * avance) compra = Math.max(compra, rc + p.final * mr * avance - s);
      }
      if (ultimo) {
        const fin = s + compra - rc;
        const mr = medioReal(id);
        if (!ingresoEnVentana.has(id) && compra <= 0) {
          // Todo insumo tiene un ingreso en la última semana, también los escasos (poco).
          const minimo = Math.max(1000, 0.05 * mr);
          if (!escasos.has(id) || fin + minimo <= 4.9 * mr) compra = minimo;
        }
      }
      if (d === 0) {
        compra = Math.max(compra, rc + p.objetivo * m - s);
        adelantada = false;
      }
      if (compra <= 0) continue;
      const cantidad = Math.ceil(compra / 1000) * 1000;
      if (enVentana) ingresoEnVentana.add(id);
      compras.push({ id, cantidad, inicial: d === 0, adelantada });
    }

    // 1. Ingresos (a primera hora).
    for (const c of compras) {
      const x = comp(c.id);
      const costo = enVentana ? x.costoHoy : costoEnFecha(x.costoHoy, x.tasa, x.ruido, hoy, dia);
      mover(c.id, 'INGRESO', c.cantidad, costo, base, {
        empleadoId: compradorDeIngreso(),
        motivo: c.inicial ? 'Stock inicial' : 'Compra a proveedor',
      });
      vigente.set(c.id, costo);
      // Una compra que se adelanta deja su alerta resuelta, con un máximo de 2 por mes y sucursal.
      const plato = platoDelDia.get(`${d}|${c.id}`) ?? platosDe.get(c.id);
      const nombre = plato ? entrada.nombresPlato.get(plato) : undefined;
      const mes = dia.slice(0, 7);
      if (c.adelantada && plato && nombre && (alertasPorMes.get(mes) ?? 0) < 2) {
        alertasPorMes.set(mes, (alertasPorMes.get(mes) ?? 0) + 1);
        alertas.push({
          id: uuidDesde(azar),
          sucursalId: entrada.sucursalId,
          existenciaId: entrada.existenciaIds.get(c.id)!,
          itemMenuId: plato,
          tipo: 'STOCK_INSUFICIENTE',
          severidad: 'CRITICA',
          descripcion: `No alcanzó ${x.nombre} para ${nombre}`,
          creadaEn: base,
          resuelta: true,
        });
      }
    }

    // 2. Tandas, de adentro hacia afuera, un minuto cada una.
    const ordenTandas = [...plan].sort(
      (a, b) =>
        profundidad.get(a.intermedio)! - profundidad.get(b.intermedio)! ||
        (a.intermedio < b.intermedio ? -1 : 1),
    );
    ordenTandas.forEach((t, j) => {
      const fecha = en(120 + j);
      const tandaId = uuidDesde(azar);
      const cons: ConsumoTanda[] = [];
      for (const c of t.consumos) {
        const costo = vigente.get(c.id) ?? comp(c.id).costoHoy;
        cons.push({
          componenteId: c.id,
          teorica: aUnidades(c.teorica),
          usada: aUnidades(c.usada),
          costoUnitario: costo,
        });
        mover(c.id, 'CONSUMO_PRODUCCION', -c.usada, costo, fecha, {
          cantidadTeorica: aUnidades(-c.teorica),
          tandaId,
          empleadoId: t.empleado,
        });
      }
      const costo = costoTanda(cons, aUnidades(t.obtenida));
      tandas.push({
        id: tandaId,
        sucursalId: entrada.sucursalId,
        intermedioId: t.intermedio,
        empleadoId: t.empleado,
        cantidadEsperada: aUnidades(t.esperada),
        cantidadObtenida: aUnidades(t.obtenida),
        fecha,
        observacion: null,
      });
      mover(t.intermedio, 'PRODUCCION', t.obtenida, costo, fecha, {
        tandaId,
        empleadoId: t.empleado,
      });
      vigente.set(t.intermedio, aCostoDb(costo));
    });

    // 3. Mermas y ajustes de conteo, después de las tandas y antes del servicio.
    let k = 0;
    for (const m of mermasHoy) {
      mover(
        m.comp,
        'MERMA',
        -m.milli,
        vigente.get(m.comp) ?? comp(m.comp).costoHoy,
        en(200 + k++),
        {
          motivoMerma: m.motivo,
          motivo: null,
          empleadoId: cocinaOGerente(),
        },
      );
    }
    for (const a of ajustes.get(d) ?? []) {
      mover(
        a.comp,
        'AJUSTE',
        a.delta,
        vigente.get(a.comp) ?? comp(a.comp).costoHoy,
        en(200 + k++),
        {
          motivo: 'Conteo de inventario',
          empleadoId: entrada.empleados.gerente,
        },
      );
    }

    // 4. Consumo de cada línea entregada, a la hora del pedido.
    for (const l of lineasDelDia[d]!) {
      mover(
        l.comp,
        'CONSUMO_PEDIDO',
        -l.milli,
        vigente.get(l.comp) ?? comp(l.comp).costoHoy,
        l.fecha,
        {
          lineaPedidoId: l.lineaId,
        },
      );
    }
  }

  // Orden por fecha; si comparten instante, primero lo que suma.
  const ordenado = movimientos
    .map((m, i) => ({ m, i }))
    .sort(
      (a, b) =>
        (a.m.fecha as Date).getTime() - (b.m.fecha as Date).getTime() ||
        Number(Number(a.m.cantidad) <= 0) - Number(Number(b.m.cantidad) <= 0) ||
        a.i - b.i,
    )
    .map((x) => x.m);

  return {
    movimientos: ordenado,
    tandas,
    existenciaFinal: new Map(ids.map((id) => [id, aUnidades(saldo.get(id)!)])),
    costoVigente: new Map([...vigente].map(([id, c]) => [id, c])),
    alertas,
  };
}
