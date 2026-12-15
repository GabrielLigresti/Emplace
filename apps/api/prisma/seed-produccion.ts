// Seed final de producción: 6 restaurantes de 2 sucursales, su personal, 1.000 comensales y
// 6 meses de operativa coherente (reservas, pedidos, pagos, stock, fidelización, turnos y alertas),
// más las reservas pendientes desde el momento de la corrida hasta dentro de 30 días. Todo sale de
// una semilla fija: con la misma `hoy` y `hora`, los datos generados quedan idénticos (misma huella).
//
//   npm run db:seed:produccion -w @pgim/api -- [--hoy=AAAA-MM-DD [--hora=HH:MM]] [--semilla=N]
//     [--anticipacion=F] [--vaciar --confirmar]
//
// Sin --hoy, el corte de las reservas futuras es la hora real de la corrida más 30 minutos,
// redondeado al minuto y sin pasar de las 23:59 de hoy. Con --hoy, el corte es --hora; sin
// --hora, la medianoche de hoy, y las futuras arrancan mañana. El asistente de apertura mira la
// semana desde el corte (o desde hoy a las 12:00, si no hay).
//
// --semilla cambia la semilla de los datos y --anticipacion multiplica los días de la curva con
// que se toman las reservas (0.5 = la mitad de anticipación, 2 = el doble); sirven para medir.

// Sobre una base con datos aborta sin escribir; con --vaciar --confirmar la vacía primero.
import { createHash } from 'node:crypto';
import { CONFIGURACION_APERTURA_POR_DEFECTO } from '@pgim/shared';
import { prisma } from '../src/lib/prisma';
import { aperturaRepository } from '../src/repositories/apertura.repository';
import { guardarPronosticos } from '../src/repositories/planificacion.repository';
import { fotoA } from '../src/domain/pronostico/error-semanal';
import { pronosticarPorReservas } from '../src/domain/pronostico/por-reservas';
import { lunesDeSemana } from '../src/domain/pronostico/pronostico';
import { aperturaService } from '../src/services/apertura/apertura.service';
import { hashPassword } from '../src/lib/password';
import type { Prisma } from '../src/generated/prisma/client';
import { crearRolesPredeterminados, upsertRol } from '../src/repositories/roles-predeterminados';
import {
  costoTeorico,
  insumosNecesarios,
  tieneStock,
  type Receta,
} from '../src/domain/receta/receta';
import { CATALOGO, RESTAURANTES } from './datos/restaurantes';
import { NOMBRES_ARGENTINOS } from './datos/nombres';
import type { PlatoSeed, RestauranteSeed, SucursalSeed } from './datos/tipos';
import { ROLES_STAFF, hora, insertarPorLotes, seedModelosRa, seedPermisos } from './seed-comun';
import { costoInsumoHoy } from '../src/seed-produccion/ajuste-precios';
import { crearAzar, uuidDesde, type Azar } from '../src/seed-produccion/azar';
import { generarFidelizacion, aplicarMontoPago } from '../src/seed-produccion/fidelizacion';
import { generarOperativa } from '../src/seed-produccion/operativa';
import { armarComensales, armarPlantel } from '../src/seed-produccion/personas';
import type { ComensalGenerado, EmpleadoGenerado } from '../src/seed-produccion/personas';
import { crearEscalonesCarta, type Escalon } from '../src/seed-produccion/precios';
import { diasDelHistorial, fechaAMs, instanteBA, sumarDias } from '../src/seed-produccion/reloj';
import { generarReservasFuturas } from '../src/seed-produccion/futuro';
import { distribuirSalon } from '../src/seed-produccion/salon';
import {
  escalarCurva,
  semillasDeAnticipacion,
  type CurvaTabulada,
} from '../src/seed-produccion/anticipacion';
import { CURVA_GENERICA } from '../src/domain/pronostico/parametros';
import {
  generarStock,
  type ComponenteConCosto,
  type GrupoMerma,
} from '../src/seed-produccion/stock';
import type { CuentaCerrada, EstructuraSucursal, Filas } from '../src/seed-produccion/tipos';
import {
  cubiertosPorDiaFranja,
  crearUsoEmpleados,
  generarTurnos,
} from '../src/seed-produccion/turnos';
import {
  perfilesFueraDeRango,
  totalesPorCuenta,
  verificar,
  verificarFilas,
  type FilasVerificables,
} from '../src/seed-produccion/verificacion';

// Mermas: alrededor del 0,5 % de las ventas en todas las sucursales y, en Hoshi Puerto Madero, un
// problema de conservación del pescado y los mariscos (3 a 4 % de las ventas, con más peso en las
// últimas semanas, para que se note en los últimos 30 días y al comparar sucursales).
const MERMA_BASE = 0.005;
const MERMA_PESCADO = 0.032;
const MERMA_PESCADO_RESTO = 0.003;
const MOTIVOS_VARIADOS: GrupoMerma['motivos'] = [
  ['VENCIMIENTO', 1],
  ['DETERIORO', 1],
  ['PREPARACION', 1],
  ['ERROR', 1],
  ['RECEPCION', 1],
];
const MOTIVOS_PESCADO: GrupoMerma['motivos'] = [
  ['VENCIMIENTO', 56],
  ['DETERIORO', 40],
  ['PREPARACION', 2],
  ['RECEPCION', 2],
];
const INSUMOS_DE_MAR = new Set(['Salmón', 'Langostino', 'Kanikama']);
// El descuento de los beneficios saca alrededor del 1,5 % de lo cobrado: los pagos todavía no
// tienen su monto final cuando se genera el stock.
const FACTOR_COBRADO = 0.985;
const DIAS_PESO_FINAL = 28;

// Semilla fija: con la misma `hoy` y el mismo corte (`--hora`), todas las corridas generan los
// mismos datos.
const SEMILLA_POR_DEFECTO = 20261127;
// Sin --hoy, el corte de las reservas futuras va este margen después de la hora real: las de los
// primeros minutos ya estarían pasadas (y la tarea periódica de la API las vencería) antes de que
// termine la corrida y se controle la base.
const MARGEN_CORTE_MS = 30 * 60_000;
const PASSWORD = 'demo1234';
const COMENSALES = 1000;
const SEMANAS_DE_TURNOS = 26;
const TAMANO_LOTE = 2000;

// Mismas franjas y carta que la seed de deploy (copiadas: ese archivo corre al importarse).
const FRANJAS = [
  { nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00' },
  { nombre: 'Cena', horaInicio: '20:00', horaFin: '00:00' },
] as const;
type FranjaDeSeed = NonNullable<SucursalSeed['franjas']>[number];
const CARTA = { nombre: 'Carta principal', descripcion: 'La carta de todo el año.' };

type ComponenteArmado = ComponenteConCosto;

interface PlatoArmado {
  id: string;
  seed: PlatoSeed;
  precioHoy: number;
  receta: Receta | null;
  reventaId: string | null;
  popularidad: number;
}

interface SucursalArmada {
  id: string;
  indice: number;
  estructura: EstructuraSucursal;
  existenciaIds: Map<string, string>;
  empleados: EmpleadoGenerado[];
}

interface RestauranteArmado {
  seed: RestauranteSeed;
  id: string;
  categoriaIds: Map<string, string>;
  componentes: ComponenteArmado[];
  platos: PlatoArmado[];
  menuId: string;
  escalones: Escalon[];
  plantel: EmpleadoGenerado[];
  sucursales: SucursalArmada[];
}

// ───────────────────────────── Argumentos ─────────────────────────────

function fechaDeHoyBA(): string {
  return new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
}

// Hora real más el margen, truncada al minuto (para que --hoy y --hora la reproduzcan) y sin
// pasar de hoy: el asistente de apertura tiene que planificar la semana siguiente a hoy.
function corteDeLaCorrida(): number {
  const hoy = fechaDeHoyBA();
  const conMargen = Math.floor((Date.now() + MARGEN_CORTE_MS) / 60_000) * 60_000;
  return Math.min(conMargen, instanteBA(hoy, '23:59').getTime());
}

function leerArgumentos(): {
  hoy: string;
  // Instante de la corrida para las reservas futuras, en ms.
  corte: number | undefined;
  semilla: number;
  anticipacion: number;
  vaciar: boolean;
  confirmar: boolean;
} {
  const args = process.argv.slice(2);
  const valorDe = (nombre: string): string | undefined =>
    args.find((a) => a.startsWith(`--${nombre}=`))?.slice(nombre.length + 3);
  const hoyArg = valorDe('hoy');
  if (hoyArg !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(hoyArg)) {
    throw new Error(`--hoy tiene que ser AAAA-MM-DD (llegó "${hoyArg}")`);
  }
  const horaArg = valorDe('hora');
  if (horaArg !== undefined && (hoyArg === undefined || !/^\d{2}:\d{2}$/.test(horaArg))) {
    throw new Error(`--hora tiene que ser HH:MM y va con --hoy (llegó "${horaArg}")`);
  }
  const semillaArg = valorDe('semilla');
  if (semillaArg !== undefined && !/^\d{1,10}$/.test(semillaArg)) {
    throw new Error(`--semilla tiene que ser un entero positivo (llegó "${semillaArg}")`);
  }
  const anticipacionArg = valorDe('anticipacion');
  if (
    anticipacionArg !== undefined &&
    !(/^\d+(\.\d+)?$/.test(anticipacionArg) && Number(anticipacionArg) > 0)
  ) {
    throw new Error(
      `--anticipacion tiene que ser un número mayor que 0 (llegó "${anticipacionArg}")`,
    );
  }
  return {
    hoy: hoyArg ?? fechaDeHoyBA(),
    corte:
      hoyArg === undefined
        ? corteDeLaCorrida()
        : horaArg === undefined
          ? undefined
          : instanteBA(hoyArg, horaArg).getTime(),
    semilla: semillaArg === undefined ? SEMILLA_POR_DEFECTO : Number(semillaArg),
    anticipacion: anticipacionArg === undefined ? 1 : Number(anticipacionArg),
    vaciar: args.includes('--vaciar'),
    confirmar: args.includes('--confirmar'),
  };
}

// ───────────────────────────── Estructura en memoria ─────────────────────────────

// Insumos que alimentan (directa o indirectamente) las tandas de un intermedio con stock.
function insumosDeTandas(r: RestauranteSeed): Set<string> {
  const intermedios = new Map(r.intermedios.map((i) => [i.nombre, i]));
  const resultado = new Set<string>();
  const visitar = (nombre: string, visto: Set<string>): void => {
    const i = intermedios.get(nombre);
    if (!i) {
      resultado.add(nombre);
      return;
    }
    if (visto.has(nombre)) return;
    visto.add(nombre);
    for (const [c] of i.receta.lineas) visitar(c, visto);
  };
  for (const i of r.intermedios) {
    if (!i.llevaStock) continue;
    for (const [c] of i.receta.lineas) visitar(c, new Set([i.nombre]));
  }
  return resultado;
}

// Nombres de los insumos que alcanza una receta, abriendo los intermedios.
function insumosAlcanzados(
  lineas: readonly [string, ...unknown[]][],
  intermedios: Map<string, RestauranteSeed['intermedios'][number]>,
  destino: Set<string>,
  visto = new Set<string>(),
): void {
  for (const [nombre] of lineas) {
    const i = intermedios.get(nombre);
    if (!i) {
      destino.add(nombre);
      continue;
    }
    if (visto.has(nombre)) continue;
    visto.add(nombre);
    insumosAlcanzados(i.receta.lineas, intermedios, destino, visto);
  }
}

function armarRestaurante(
  azar: Azar,
  seed: RestauranteSeed,
  plantel: EmpleadoGenerado[],
  hoy: string,
): RestauranteArmado {
  const id = uuidDesde(azar);
  const intermediosPorNombre = new Map(seed.intermedios.map((i) => [i.nombre, i]));

  // Insumos en orden de aparición, con las categorías de plato que los usan.
  const usos = new Map<string, Set<string>>();
  const usar = (insumo: string, categoria: string): void => {
    if (!usos.has(insumo)) usos.set(insumo, new Set());
    usos.get(insumo)!.add(categoria);
  };
  for (const i of seed.intermedios) {
    const alcanzados = new Set<string>();
    insumosAlcanzados(i.receta.lineas, intermediosPorNombre, alcanzados);
    for (const n of alcanzados) if (!usos.has(n)) usos.set(n, new Set());
  }
  for (const p of seed.platos) {
    const alcanzados = new Set<string>();
    if (p.receta) insumosAlcanzados(p.receta.lineas, intermediosPorNombre, alcanzados);
    if (p.reventa) alcanzados.add(p.reventa);
    for (const n of alcanzados) usar(n, p.categoria);
  }

  const porNombre = new Map<string, ComponenteArmado>();
  const componentes: ComponenteArmado[] = [];
  for (const [nombre, categorias] of usos) {
    const entrada = CATALOGO[nombre];
    if (!entrada) throw new Error(`Falta "${nombre}" en el catálogo de insumos`);
    const [unidadBase, costoCatalogo] = entrada;
    const costoHoy = costoInsumoHoy(seed.nombre, nombre, costoCatalogo, categorias);
    const c: ComponenteArmado = {
      id: uuidDesde(azar),
      nombre,
      tipo: 'INSUMO',
      unidadBase,
      activo: true,
      costoCompraVigente: costoHoy,
      llevaStock: false,
      receta: null,
      costoHoy,
      // Inflación mensual propia del insumo (1,5 % a 3,5 %, media 2,3 %) y ruido de ±0,5 pp.
      tasa: Math.min(0.035, Math.max(0.015, azar.normal(0.023, 0.006))),
      ruido: Array.from({ length: 6 }, () =>
        Math.min(0.005, Math.max(-0.005, azar.normal(0, 0.0025))),
      ),
    };
    porNombre.set(nombre, c);
    componentes.push(c);
  }
  for (const i of seed.intermedios) {
    const c: ComponenteArmado = {
      id: uuidDesde(azar),
      nombre: i.nombre,
      tipo: 'INTERMEDIO',
      unidadBase: 'GRAMO',
      activo: true,
      costoCompraVigente: null,
      llevaStock: i.llevaStock ?? false,
      receta: null,
      costoHoy: 0,
      tasa: 0,
      ruido: [],
    };
    porNombre.set(i.nombre, c);
    componentes.push(c);
  }
  const armarReceta = (r: RestauranteSeed['intermedios'][number]['receta']): Receta => ({
    rendimiento: r.rendimiento,
    instrucciones: r.instrucciones,
    lineas: r.lineas.map(([nombre, cantidad, unidad, merma = 0]) => {
      const componente = porNombre.get(nombre);
      if (!componente) throw new Error(`Falta el componente "${nombre}" en ${seed.nombre}`);
      return { componente, cantidad, unidad, porcentajeMerma: merma };
    }),
  });
  for (const i of seed.intermedios) porNombre.get(i.nombre)!.receta = armarReceta(i.receta);
  // El costo de hoy de un intermedio es el teórico de su receta con los insumos de hoy.
  for (const c of componentes) {
    if (c.tipo === 'INTERMEDIO') c.costoHoy = Math.round(costoTeorico(c) * 10_000) / 10_000;
  }

  const categoriaIds = new Map(seed.categorias.map((c) => [c.nombre, uuidDesde(azar)]));
  const platos: PlatoArmado[] = seed.platos.map((p) => ({
    id: uuidDesde(azar),
    seed: p,
    precioHoy: seed.ajustePrecio(p),
    receta: p.receta ? armarReceta(p.receta) : null,
    reventaId: p.reventa ? porNombre.get(p.reventa)!.id : null,
    popularidad: Math.round((1 + azar() * 7) * 10) / 10,
  }));

  const escalones = crearEscalonesCarta(azar, hoy);
  const sucursales: SucursalArmada[] = seed.sucursales.map((s, indice) => {
    const sucursalId = uuidDesde(azar);
    const empleados = plantel.filter((e) => e.sucursales.includes(indice));
    const existenciaIds = new Map(
      componentes.filter(tieneStock).map((c) => [c.id, uuidDesde(azar)]),
    );
    const franjas: readonly FranjaDeSeed[] = s.franjas ?? FRANJAS;
    const estructura: EstructuraSucursal = {
      id: sucursalId,
      restaurante: seed.nombre,
      grande: indice === 0,
      mesas: s.salon.capacidades.map((capacidad, i) => ({
        id: uuidDesde(azar),
        numero: i + 1,
        capacidad,
      })),
      horarios: franjas.map(({ nombre, horaInicio, horaFin }, orden) => ({
        id: uuidDesde(azar),
        orden,
        nombre,
        horaInicio,
        horaFin,
      })),
      diasCierre: s.diasCierre ?? [],
      platos: platos.map((p) => ({
        id: p.id,
        categoria: p.seed.categoria,
        precioHoy: p.precioHoy,
        admiteObservaciones:
          seed.categorias.find((c) => c.nombre === p.seed.categoria)?.admiteObservaciones ?? false,
        popularidad: p.popularidad,
      })),
      escalones,
      empleadosCocina: empleados.filter((e) => e.arquetipo === 'COCINERO').map((e) => e.id),
    };
    const demandaExtra = franjas.flatMap((f, i) =>
      f.demandaExtra ? [[estructura.horarios[i]!.id, f.demandaExtra] as const] : [],
    );
    if (demandaExtra.length > 0) estructura.demandaExtra = Object.fromEntries(demandaExtra);
    return { id: sucursalId, indice, estructura, existenciaIds, empleados };
  });

  return {
    seed,
    id,
    categoriaIds,
    componentes,
    platos,
    menuId: uuidDesde(azar),
    escalones,
    plantel,
    sucursales,
  };
}

// ───────────────────────────── Generación ─────────────────────────────

interface Generado {
  filas: Filas;
  futuras: Prisma.ReservaCreateManyInput[];
  stock: {
    movimientos: Prisma.MovimientoStockCreateManyInput[];
    tandas: Prisma.TandaProduccionCreateManyInput[];
    alertas: Prisma.AlertaCreateManyInput[];
    // Existencia por sucursal y componente.
    existencias: { id: string; sucursalId: string; componenteId: string; cantidadActual: number }[];
  };
  costoVigente: Map<string, number>;
  fidelizacion: {
    programas: Prisma.ProgramaFidelidadCreateManyInput[];
    beneficios: Prisma.BeneficioCreateManyInput[];
    cuentas: Prisma.CuentaFidelidadCreateManyInput[];
    visitas: Prisma.VisitaCreateManyInput[];
    movimientosPuntos: Prisma.MovimientoPuntosCreateManyInput[];
    aplicados: Prisma.BeneficioAplicadoCreateManyInput[];
  };
  turnos: {
    planificaciones: Prisma.PlanificacionTurnosCreateManyInput[];
    turnos: Prisma.TurnoCreateManyInput[];
    alertas: Prisma.AlertaCreateManyInput[];
  };
}

// Los `n` lunes que terminan en el lunes de la semana de `hoy`.
function lunesDeTurnos(hoy: string, n: number): string[] {
  const dia = new Date(fechaAMs(hoy)).getUTCDay();
  const ultimo = sumarDias(hoy, -((dia + 6) % 7));
  return Array.from({ length: n }, (_, i) => sumarDias(ultimo, -7 * (n - 1 - i)));
}

// Elige, por restaurante, 1 o 2 sucursales y en cada una 1 o 2 insumos de uso directo con
// consumo: son los únicos faltantes previstos al final.
function elegirEscasos(
  azar: Azar,
  r: RestauranteArmado,
  consumosPorSucursal: Map<string, CuentaCerrada['lineasEntregadas']>,
): Map<string, Set<string>> {
  const deTandas = insumosDeTandas(r.seed);
  const porId = new Map(r.componentes.map((c) => [c.id, c]));
  const escasos = new Map<string, Set<string>>(r.sucursales.map((s) => [s.id, new Set<string>()]));
  const cuantas = azar.entero(1, 2);
  const elegidas = r.sucursales
    .map((s) => ({ s, orden: azar() }))
    .sort((a, b) => a.orden - b.orden)
    .slice(0, cuantas)
    .map((x) => x.s);
  for (const sucursal of elegidas) {
    const porPlato = new Map<string, number>();
    for (const l of consumosPorSucursal.get(sucursal.id) ?? []) {
      porPlato.set(l.itemMenuId, (porPlato.get(l.itemMenuId) ?? 0) + l.cantidad);
    }
    const consumidos = new Set<string>();
    for (const p of r.platos) {
      const cantidad = porPlato.get(p.id);
      if (!cantidad) continue;
      if (p.receta)
        for (const id of insumosNecesarios(p.receta, cantidad).keys()) consumidos.add(id);
      if (p.reventaId) consumidos.add(p.reventaId);
    }
    const directos = [...consumidos]
      .filter((id) => porId.get(id)?.tipo === 'INSUMO' && !deTandas.has(porId.get(id)!.nombre))
      .sort();
    const candidatos =
      directos.length > 0
        ? directos
        : [...consumidos].filter((id) => porId.get(id)?.tipo === 'INSUMO').sort();
    const n = Math.min(azar.entero(1, 2), candidatos.length);
    for (let k = 0; k < n; k++) {
      const i = azar.entero(0, candidatos.length - 1);
      escasos.get(sucursal.id)!.add(candidatos.splice(i, 1)[0]!);
    }
  }
  return escasos;
}

function generar(
  azar: Azar,
  restaurantes: RestauranteArmado[],
  comensales: ComensalGenerado[],
  hoy: string,
  dias: string[],
  semilla: number,
  curva: CurvaTabulada,
  corte: number | undefined,
): Generado {
  const sucursales = restaurantes.flatMap((r) => r.sucursales);
  const { filas, cuentasCerradas } = generarOperativa(
    azar,
    sucursales.map((s) => s.estructura),
    comensales,
    dias,
    // Azar propio para `creadaEn` y `canceladaEn`: el resto de los datos no se mueve.
    { curva, azarAnticipacion: crearAzar(semillasDeAnticipacion(semilla).historial) },
  );
  console.log(
    `  operativa: ${filas.reserva.length} reservas, ${filas.pedido.length} pedidos, ${filas.pago.length} pagos`,
  );

  const consumosPorSucursal = new Map<string, CuentaCerrada['lineasEntregadas']>();
  const ventasPorSucursal = new Map<string, number>();
  for (const c of cuentasCerradas) {
    ventasPorSucursal.set(
      c.sucursalId,
      (ventasPorSucursal.get(c.sucursalId) ?? 0) + c.total * FACTOR_COBRADO,
    );
    const lista = consumosPorSucursal.get(c.sucursalId) ?? [];
    lista.push(...c.lineasEntregadas);
    consumosPorSucursal.set(c.sucursalId, lista);
  }

  const stock: Generado['stock'] = { movimientos: [], tandas: [], alertas: [], existencias: [] };
  const costoVigente = new Map<string, number>();
  const fidelizacion: Generado['fidelizacion'] = {
    programas: [],
    beneficios: [],
    cuentas: [],
    visitas: [],
    movimientosPuntos: [],
    aplicados: [],
  };
  const montoPago = new Map<string, number>();
  const turnos: Generado['turnos'] = { planificaciones: [], turnos: [], alertas: [] };
  const semanas = lunesDeTurnos(hoy, SEMANAS_DE_TURNOS);
  const lunesActual = semanas[semanas.length - 1]!;

  for (const r of restaurantes) {
    // Stock por sucursal.
    const escasos = elegirEscasos(azar, r, consumosPorSucursal);
    const recetas = new Map(r.platos.flatMap((p) => (p.receta ? [[p.id, p.receta] as const] : [])));
    const reventa = new Map(
      r.platos.flatMap((p) => (p.reventaId ? [[p.id, p.reventaId] as const] : [])),
    );
    const nombresPlato = new Map(r.platos.map((p) => [p.id, p.seed.nombre]));
    const componentes = new Map(r.componentes.map((c) => [c.id, c]));
    const ultimaTanda = new Map<string, { fecha: number; costo: number }>();
    for (const s of r.sucursales) {
      const gerente = s.empleados.find((e) => e.rol === 'Gerente de sucursal')!;
      const sede = r.seed.sucursales[s.indice]!;
      const ventas = ventasPorSucursal.get(s.id) ?? 0;
      const mermas: GrupoMerma[] =
        r.seed.nombre === 'Hoshi Sushi Bar' && sede.nombre === 'Puerto Madero'
          ? [
              {
                presupuesto: ventas * MERMA_PESCADO,
                componentes: new Set(
                  r.componentes.filter((c) => INSUMOS_DE_MAR.has(c.nombre)).map((c) => c.id),
                ),
                motivos: MOTIVOS_PESCADO,
                eventosPorSemana: 4,
                pesoFinal: { dias: DIAS_PESO_FINAL, factor: 3 },
              },
              { presupuesto: ventas * MERMA_PESCADO_RESTO, motivos: MOTIVOS_VARIADOS },
            ]
          : [{ presupuesto: ventas * MERMA_BASE, motivos: MOTIVOS_VARIADOS }];
      const salida = generarStock(azar, {
        sucursalId: s.id,
        dias,
        consumos: consumosPorSucursal.get(s.id) ?? [],
        recetas,
        reventa,
        componentes,
        existenciaIds: s.existenciaIds,
        empleados: {
          gerente: gerente.id,
          cocina: s.empleados.filter((e) => e.arquetipo === 'COCINERO').map((e) => e.id),
        },
        escasos: escasos.get(s.id)!,
        mermas,
        nombresPlato,
        diasCierre: s.estructura.diasCierre ?? [],
      });
      for (const m of salida.movimientos) stock.movimientos.push(m);
      for (const t of salida.tandas) stock.tandas.push(t);
      for (const a of salida.alertas) stock.alertas.push(a);
      for (const [componenteId, existenciaId] of s.existenciaIds) {
        stock.existencias.push({
          id: existenciaId,
          sucursalId: s.id,
          componenteId,
          cantidadActual: salida.existenciaFinal.get(componenteId) ?? 0,
        });
      }
      // El costo vigente de un intermedio es el de la tanda más reciente entre las sucursales.
      for (const t of salida.tandas) {
        const fecha = new Date(t.fecha as Date).getTime();
        const previa = ultimaTanda.get(t.intermedioId);
        if (previa && previa.fecha >= fecha) continue;
        const costo = salida.costoVigente.get(t.intermedioId);
        if (costo !== undefined) ultimaTanda.set(t.intermedioId, { fecha, costo });
      }
    }
    for (const c of r.componentes) {
      if (c.tipo === 'INSUMO') costoVigente.set(c.id, c.costoHoy);
      else if (c.llevaStock) costoVigente.set(c.id, ultimaTanda.get(c.id)?.costo ?? c.costoHoy);
    }

    // Fidelización del restaurante.
    const f = generarFidelizacion(azar, {
      restauranteId: r.id,
      hoy,
      inicio: dias[0]!,
      cuentas: cuentasCerradas.filter((c) => c.restaurante === r.seed.nombre),
      menuId: r.menuId,
    });
    fidelizacion.programas.push(f.programa);
    fidelizacion.beneficios.push(...f.beneficios);
    fidelizacion.cuentas.push(...f.cuentasFidelidad);
    fidelizacion.visitas.push(...f.visitas);
    fidelizacion.movimientosPuntos.push(...f.movimientosPuntos);
    fidelizacion.aplicados.push(...f.aplicados);
    for (const [pagoId, monto] of f.montoPago) montoPago.set(pagoId, monto);

    // Turnos: un solo registro de uso por restaurante, compartido por las dos sucursales.
    const uso = crearUsoEmpleados();
    for (const s of r.sucursales) {
      const cubiertos = cubiertosPorDiaFranja(filas.reserva, {
        id: s.id,
        horarios: s.estructura.horarios,
      });
      // De hoy al domingo de la semana en curso no hay historial: se repite el mismo día de la
      // semana anterior.
      for (let f2 = hoy; f2 < sumarDias(lunesActual, 7); f2 = sumarDias(f2, 1)) {
        for (const h of s.estructura.horarios) {
          const previo = cubiertos.get(`${sumarDias(f2, -7)}|${h.id}`);
          if (previo !== undefined) cubiertos.set(`${f2}|${h.id}`, previo);
        }
      }
      const t = generarTurnos(azar, {
        sucursalId: s.id,
        hoy,
        semanas,
        empleados: s.empleados,
        cubiertosPorDiaFranja: cubiertos,
        horarios: s.estructura.horarios,
        uso,
      });
      turnos.planificaciones.push(...t.planificaciones);
      turnos.turnos.push(...t.turnos);
      turnos.alertas.push(...t.alertas);
    }
  }

  aplicarMontoPago(filas.pago, filas.comprobante, montoPago);

  // Merma sobre lo cobrado, por sucursal (lo que muestra Métricas).
  const cobrado = new Map<string, number>();
  for (const c of cuentasCerradas) {
    cobrado.set(
      c.sucursalId,
      (cobrado.get(c.sucursalId) ?? 0) + (montoPago.get(c.pagoAprobadoId) ?? c.total),
    );
  }
  const sucursalDeExistencia = new Map(stock.existencias.map((e) => [e.id, e.sucursalId]));
  const valorMerma = new Map<string, number>();
  for (const m of stock.movimientos) {
    if (m.tipo !== 'MERMA') continue;
    const suc = sucursalDeExistencia.get(m.existenciaId)!;
    valorMerma.set(
      suc,
      (valorMerma.get(suc) ?? 0) + Math.abs(Number(m.cantidad)) * Number(m.costoUnitario),
    );
  }
  for (const r of restaurantes) {
    for (const s of r.sucursales) {
      const pct = ((valorMerma.get(s.id) ?? 0) / (cobrado.get(s.id) || 1)) * 100;
      console.log(
        `  merma ${r.seed.nombre} - ${r.seed.sucursales[s.indice]!.nombre}: ${pct.toFixed(2)} % de lo cobrado`,
      );
    }
  }

  // Reservas a futuro: salen del mismo generador, con su propio azar, para los 12 salones juntos.
  const futuras = generarReservasFuturas(
    semilla,
    sucursales.map((s) => s.estructura),
    comensales,
    hoy,
    curva,
    {
      corte,
      semanaCompleta: new Set(
        restaurantes.filter((r) => r.seed.semanaCompleta).map((r) => r.seed.nombre),
      ),
    },
  );

  return { filas, futuras, stock, costoVigente, fidelizacion, turnos };
}

// ───────────────────────────── Verificación en memoria ─────────────────────────────

function filasVerificables(
  restaurantes: RestauranteArmado[],
  comensales: ComensalGenerado[],
  g: Generado,
): FilasVerificables {
  const { filas } = g;
  const reservas = [...filas.reserva, ...g.futuras].map((r) => ({
    id: r.id!,
    mesaId: r.mesaId,
    comensalId: r.comensalId,
    inicio: r.inicio as Date,
    estado: r.estado as string,
    creadaEn: r.creadaEn as Date,
  }));
  const pedidos = filas.pedido.map((p) => ({
    id: p.id!,
    cuentaMesaId: p.cuentaMesaId,
    estado: p.estado as string,
    creadoEn: p.creadoEn,
    listoEn: p.listoEn,
  }));
  return {
    emails: [
      ...restaurantes.flatMap((r) => r.plantel.map((e) => e.email)),
      ...comensales.map((c) => c.email),
    ],
    existencias: g.stock.existencias,
    movimientosStock: g.stock.movimientos,
    cuentasFidelidad: g.fidelizacion.cuentas.map((c) => ({
      id: c.id!,
      puntos: c.puntos as number,
    })),
    movimientosPuntos: g.fidelizacion.movimientosPuntos.map((m) => ({
      id: m.id!,
      cuentaFidelidadId: m.cuentaFidelidadId,
      puntos: m.puntos,
      fecha: m.fecha,
    })),
    reservas,
    cuentas: filas.cuenta
      .filter((c) => c.estado === 'CERRADA')
      .map((c) => ({ id: c.id!, abiertaEn: c.abiertaEn, cerradaEn: c.cerradaEn })),
    pedidos,
    pagos: filas.pago.map((p) => ({
      id: p.id!,
      cuentaMesaId: p.cuentaMesaId,
      monto: p.monto,
      estado: p.estado as string,
      fecha: p.fecha,
    })),
    aplicados: g.fidelizacion.aplicados,
    comprobantes: filas.comprobante.map((c) => ({
      id: c.id,
      pagoId: c.pagoId,
      fechaEmision: c.fechaEmision,
    })),
    tandas: g.stock.tandas.map((t) => ({ id: t.id!, fecha: t.fecha })),
    visitas: g.fidelizacion.visitas.map((v) => ({ id: v.id!, fecha: v.fecha })),
    alertas: [...filas.alerta, ...g.stock.alertas, ...g.turnos.alertas].map((a) => ({
      id: a.id!,
      creadaEn: a.creadaEn,
      fechaServicio: a.fechaServicio,
    })),
    turnos: g.turnos.turnos.map((t) => ({ id: t.id!, fecha: t.fecha })),
    planificaciones: g.turnos.planificaciones.map((p) => ({
      id: p.id!,
      generadaEn: p.generadaEn,
      confirmadaEn: p.confirmadaEn,
    })),
    totales: totalesPorCuenta(
      pedidos,
      filas.linea.map((l) => ({
        pedidoId: l.pedidoId,
        cantidad: l.cantidad,
        precioUnitario: l.precioUnitario,
      })),
    ),
  };
}

// Huella de las filas generadas: dos corridas con la misma `hoy` tienen que dar la misma.
function huella(g: Generado): string {
  const hash = createHash('sha256');
  const grupos: unknown[][] = [
    g.filas.reserva,
    g.filas.cuenta,
    g.filas.pedido,
    g.filas.linea,
    g.filas.pago,
    g.filas.comprobante,
    g.filas.alerta,
    g.futuras,
    g.stock.movimientos,
    g.stock.tandas,
    g.stock.alertas,
    g.stock.existencias,
    g.fidelizacion.beneficios,
    g.fidelizacion.cuentas,
    g.fidelizacion.visitas,
    g.fidelizacion.movimientosPuntos,
    g.fidelizacion.aplicados,
    g.turnos.planificaciones,
    g.turnos.turnos,
    g.turnos.alertas,
  ];
  for (const filas of grupos) {
    for (let i = 0; i < filas.length; i += 5000) {
      hash.update(JSON.stringify(filas.slice(i, i + 5000)));
    }
  }
  return hash.digest('hex').slice(0, 16);
}

// ───────────────────────────── Carga ─────────────────────────────

type Tx = Prisma.TransactionClient;

async function vaciarBase(tx: Tx): Promise<void> {
  const tablas = await tx.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tablas.length === 0) return;
  const lista = tablas.map((t) => `"${t.tablename.replace(/"/g, '""')}"`).join(', ');
  await tx.$executeRawUnsafe(`TRUNCATE TABLE ${lista} RESTART IDENTITY CASCADE`);
}

async function cargar(
  tx: Tx,
  restaurantes: RestauranteArmado[],
  comensales: ComensalGenerado[],
  g: Generado,
  dias: string[],
  passwordHash: string,
  vaciar: boolean,
): Promise<void> {
  const lote = <T>(filas: T[], insertar: (data: T[]) => Promise<unknown>) =>
    insertarPorLotes(filas, insertar, TAMANO_LOTE);

  if (vaciar) await vaciarBase(tx);
  const permisoIds = await seedPermisos(tx);

  await tx.usuario.createMany({
    data: [
      ...restaurantes.flatMap((r) =>
        r.plantel.map((e) => ({
          id: e.id,
          email: e.email,
          passwordHash,
          tipo: 'EMPLEADO' as const,
          activo: true,
        })),
      ),
      ...comensales.map((c) => ({
        id: c.id,
        email: c.email,
        passwordHash,
        tipo: 'COMENSAL' as const,
        activo: true,
      })),
    ],
  });
  await tx.restaurante.createMany({
    data: restaurantes.map((r) => ({ id: r.id, nombre: r.seed.nombre, cuit: r.seed.cuit })),
  });

  const rolIds = new Map<string, Map<string, string>>();
  for (const r of restaurantes) {
    const ids = await crearRolesPredeterminados(tx, r.id);
    for (const rol of ROLES_STAFF) {
      ids.set(rol.nombre, await upsertRol(tx, r.id, rol, false, permisoIds));
    }
    rolIds.set(r.id, ids);
  }

  await tx.menu.createMany({
    data: restaurantes.map((r) => ({
      id: r.menuId,
      restauranteId: r.id,
      nombre: CARTA.nombre,
      descripcion: CARTA.descripcion,
      vigenciaDesde: new Date(`${dias[0]}T00:00:00.000Z`),
      vigenciaHasta: null,
    })),
  });
  await tx.sucursal.createMany({
    data: restaurantes.flatMap((r) =>
      r.sucursales.map((s) => {
        const sede = r.seed.sucursales[s.indice]!;
        return {
          id: s.id,
          restauranteId: r.id,
          nombre: sede.nombre,
          direccion: sede.direccion,
          barrio: sede.barrio,
          fotoUrl: `/fotos-deploy/sucursales/${sede.foto}`,
          toleranciaNoShowMin: 15,
          diasCierre: s.estructura.diasCierre ?? [],
          menuActivoId: r.menuId,
          activa: true,
        };
      }),
    ),
  });
  const todas = restaurantes.flatMap((r) => r.sucursales);
  await tx.franjaServicio.createMany({
    data: todas.flatMap((s) =>
      s.estructura.horarios.map((h) => ({
        id: h.id,
        sucursalId: s.id,
        nombre: h.nombre,
        horaInicio: hora(h.horaInicio),
        horaFin: hora(h.horaFin),
        orden: h.orden,
      })),
    ),
  });
  await tx.configuracionApertura.createMany({
    data: todas.map((s) => ({ sucursalId: s.id, ...CONFIGURACION_APERTURA_POR_DEFECTO })),
  });
  // Las mesas van repartidas en filas por el lienzo, no amontonadas en la esquina.
  const mesas: Prisma.MesaCreateManyInput[] = [];
  for (const s of todas) {
    const lugares = distribuirSalon(s.estructura.mesas.map((m) => m.capacidad));
    s.estructura.mesas.forEach((m, i) => {
      mesas.push({
        id: m.id,
        sucursalId: s.id,
        numero: m.numero,
        capacidad: m.capacidad,
        vertical: false,
        ...lugares[i]!,
        activa: true,
      });
    });
  }
  await tx.mesa.createMany({ data: mesas });

  await tx.empleado.createMany({
    data: restaurantes.flatMap((r) =>
      r.plantel.map((e) => ({
        usuarioId: e.id,
        restauranteId: r.id,
        rolId: rolIds.get(r.id)!.get(e.rol)!,
        nombreCompleto: e.nombreCompleto,
        horasSemanalesMax: 48,
      })),
    ),
  });
  await tx.empleadoSucursal.createMany({
    data: restaurantes.flatMap((r) =>
      r.plantel.flatMap((e) =>
        e.sucursales.map((i) => ({ empleadoId: e.id, sucursalId: r.sucursales[i]!.id })),
      ),
    ),
  });
  await tx.comensal.createMany({
    data: comensales.map((c) => ({ usuarioId: c.id, nombre: c.nombre, telefono: c.telefono })),
  });

  // Carta, inventario y recetas. El costo vigente es el final: el de hoy para los insumos y el
  // de la última tanda para los intermedios con stock.
  await tx.categoria.createMany({
    data: restaurantes.flatMap((r) =>
      r.seed.categorias.map((c) => ({
        id: r.categoriaIds.get(c.nombre)!,
        restauranteId: r.id,
        nombre: c.nombre,
        requiereReceta: c.requiereReceta,
        admiteObservaciones: c.admiteObservaciones,
      })),
    ),
  });
  await tx.componenteInventario.createMany({
    data: restaurantes.flatMap((r) =>
      r.componentes.map((c) => ({
        id: c.id,
        restauranteId: r.id,
        tipo: c.tipo,
        nombre: c.nombre,
        unidadBase: c.unidadBase,
        costoCompraVigente: g.costoVigente.get(c.id) ?? null,
        llevaStock: c.llevaStock,
        activo: true,
      })),
    ),
  });
  await tx.itemMenu.createMany({
    data: restaurantes.flatMap((r) =>
      r.platos.map((p) => ({
        id: p.id,
        restauranteId: r.id,
        categoriaId: r.categoriaIds.get(p.seed.categoria)!,
        nombre: p.seed.nombre,
        descripcion: p.seed.descripcion,
        precio: p.precioHoy,
        fotoUrl: `/fotos-deploy/${p.seed.foto}`,
        diametroCm: p.seed.diametroCm,
        insumoId: p.reventaId,
        disponible: true,
        activo: true,
      })),
    ),
  });
  await tx.menuItem.createMany({
    data: restaurantes.flatMap((r) =>
      r.platos.map((p) => ({ menuId: r.menuId, itemMenuId: p.id })),
    ),
  });

  const recetas: Prisma.RecetaCreateManyInput[] = [];
  const lineasReceta: Prisma.LineaRecetaCreateManyInput[] = [];
  const agregarReceta = (
    dueno: { itemMenuId: string } | { productoIntermedioId: string },
    receta: Receta,
  ): void => {
    const id = uuidDesde(crearAzar(hashNumero(JSON.stringify(dueno))));
    recetas.push({
      id,
      ...dueno,
      rendimiento: receta.rendimiento,
      instrucciones: receta.instrucciones,
    });
    for (const l of receta.lineas) {
      lineasReceta.push({
        recetaId: id,
        componenteId: l.componente.id,
        cantidad: l.cantidad,
        unidad: l.unidad,
        porcentajeMerma: l.porcentajeMerma,
      });
    }
  };
  for (const r of restaurantes) {
    for (const c of r.componentes) {
      if (c.receta) agregarReceta({ productoIntermedioId: c.id }, c.receta);
    }
    for (const p of r.platos) if (p.receta) agregarReceta({ itemMenuId: p.id }, p.receta);
  }
  await tx.receta.createMany({ data: recetas });
  await tx.lineaReceta.createMany({ data: lineasReceta });

  await lote(g.stock.existencias, (data) => tx.existencia.createMany({ data }));

  // Historial, en el orden de las claves foráneas.
  const { filas } = g;
  await lote([...filas.reserva, ...g.futuras], (data) => tx.reserva.createMany({ data }));
  await lote(filas.cuenta, (data) => tx.cuentaMesa.createMany({ data }));
  await lote(filas.pedido, (data) => tx.pedido.createMany({ data }));
  await lote(filas.linea, (data) => tx.lineaPedido.createMany({ data }));
  await lote(filas.pago, (data) => tx.pago.createMany({ data }));
  await lote(filas.comprobante, (data) => tx.comprobante.createMany({ data }));
  await lote(g.stock.tandas, (data) => tx.tandaProduccion.createMany({ data }));
  await lote(g.stock.movimientos, (data) => tx.movimientoStock.createMany({ data }));

  await tx.programaFidelidad.createMany({ data: g.fidelizacion.programas });
  await tx.beneficio.createMany({ data: g.fidelizacion.beneficios });
  await lote(g.fidelizacion.cuentas, (data) => tx.cuentaFidelidad.createMany({ data }));
  await lote(g.fidelizacion.visitas, (data) => tx.visita.createMany({ data }));
  await lote(g.fidelizacion.movimientosPuntos, (data) => tx.movimientoPuntos.createMany({ data }));
  await lote(g.fidelizacion.aplicados, (data) => tx.beneficioAplicado.createMany({ data }));

  await lote(g.turnos.planificaciones, (data) => tx.planificacionTurnos.createMany({ data }));
  await lote(g.turnos.turnos, (data) => tx.turno.createMany({ data }));
  await lote([...filas.alerta, ...g.stock.alertas, ...g.turnos.alertas], (data) =>
    tx.alerta.createMany({ data }),
  );
}

// Número estable a partir de un texto, para darles ids fijos a las recetas.
function hashNumero(texto: string): number {
  return createHash('sha256').update(texto).digest().readUInt32BE(0);
}

async function resumen(): Promise<[string, number][]> {
  const cuenta = async (nombre: string, n: Promise<number>): Promise<[string, number]> => [
    nombre,
    await n,
  ];
  return Promise.all([
    cuenta('restaurantes', prisma.restaurante.count()),
    cuenta('sucursales', prisma.sucursal.count()),
    cuenta('usuarios', prisma.usuario.count()),
    cuenta('empleados', prisma.empleado.count()),
    cuenta('comensales', prisma.comensal.count()),
    cuenta('mesas', prisma.mesa.count()),
    cuenta('platos', prisma.itemMenu.count()),
    cuenta('componentes', prisma.componenteInventario.count()),
    cuenta('existencias', prisma.existencia.count()),
    cuenta('reservas', prisma.reserva.count()),
    cuenta('cuentas de mesa', prisma.cuentaMesa.count()),
    cuenta('pedidos', prisma.pedido.count()),
    cuenta('líneas de pedido', prisma.lineaPedido.count()),
    cuenta('pagos', prisma.pago.count()),
    cuenta('comprobantes', prisma.comprobante.count()),
    cuenta('movimientos de stock', prisma.movimientoStock.count()),
    cuenta('tandas de producción', prisma.tandaProduccion.count()),
    cuenta('cuentas de fidelidad', prisma.cuentaFidelidad.count()),
    cuenta('visitas', prisma.visita.count()),
    cuenta('movimientos de puntos', prisma.movimientoPuntos.count()),
    cuenta('beneficios', prisma.beneficio.count()),
    cuenta('beneficios aplicados', prisma.beneficioAplicado.count()),
    cuenta('planificaciones', prisma.planificacionTurnos.count()),
    cuenta('turnos', prisma.turno.count()),
    cuenta('alertas', prisma.alerta.count()),
  ]);
}

const segundos = (desde: number): string => `${((Date.now() - desde) / 1000).toFixed(1)} s`;

// Pronóstico de la semana en curso con lo que se sabía el domingo anterior a las 12:00, sin error
// semanal: es lo que la pantalla compara después con lo atendido («se preveían»). Va aparte de la
// planificación, que ya está confirmada con los turnos generados.
async function pronosticarSemanaEnCurso(
  restauranteId: string,
  sucursalId: string,
  ahora: Date,
): Promise<void> {
  const lunes = lunesDeSemana(ahora);
  const corte = instanteBA(sumarDias(lunes, -1), '12:00');
  const c = await aperturaRepository.contextoPronostico(restauranteId, sucursalId, ahora);
  const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  const filas = pronosticarPorReservas(
    {
      ...c,
      reservas: fotoA(c.reservas, corte),
      reservasRestaurante: fotoA(c.reservasRestaurante, corte),
      hermana: c.hermana ? { ...c.hermana, reservas: fotoA(c.hermana.reservas, corte) } : null,
    },
    fechas,
    corte,
  );
  await prisma.$transaction((tx) => guardarPronosticos(tx, sucursalId, filas, null));
}

async function main(): Promise<void> {
  const { hoy, corte, semilla, anticipacion, vaciar, confirmar } = leerArgumentos();
  const hayDatos = (await prisma.usuario.count()) > 0 || (await prisma.restaurante.count()) > 0;
  if (hayDatos && !(vaciar && confirmar)) {
    console.error(
      'La base ya tiene datos y esta seed solo carga sobre una base vacía. No se escribió nada.\n' +
        'Para vaciarla y volver a cargar, correr de nuevo con --vaciar --confirmar.',
    );
    process.exitCode = 1;
    return;
  }

  console.log(
    `Seed de producción (hoy = ${hoy}, semilla ${semilla}, anticipación x${anticipacion})`,
  );
  console.log(
    corte === undefined
      ? '  reservas futuras desde mañana'
      : `  reservas futuras desde ${new Date(corte - 3 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')} (hora de Buenos Aires)`,
  );
  const inicioGeneracion = Date.now();
  const azar = crearAzar(semilla);
  const dias = diasDelHistorial(hoy);
  const passwordHash = await hashPassword(PASSWORD);

  const plantel = RESTAURANTES.map((r) =>
    armarPlantel(
      azar,
      {
        nombre: r.nombre,
        dominio: r.dominio,
        sucursales: [r.sucursales[0].nombre, r.sucursales[1].nombre],
      },
      NOMBRES_ARGENTINOS,
    ),
  );
  const comensales = armarComensales(azar, COMENSALES, NOMBRES_ARGENTINOS);
  const restaurantes = RESTAURANTES.map((r, i) => armarRestaurante(azar, r, plantel[i]!, hoy));

  const curva = escalarCurva(CURVA_GENERICA, anticipacion);
  const g = generar(azar, restaurantes, comensales, hoy, dias, semilla, curva, corte);
  const tiempoGeneracion = segundos(inicioGeneracion);
  console.log(
    `  stock: ${g.stock.movimientos.length} movimientos, ${g.stock.tandas.length} tandas; ` +
      `turnos: ${g.turnos.turnos.length}; futuras: ${g.futuras.length}`,
  );
  console.log(`  huella de los datos generados: ${huella(g)}`);

  // Perfiles fuera de rango: advertencia, no error.
  const reservasPorComensal = new Map<string, number>();
  for (const r of g.filas.reserva) {
    reservasPorComensal.set(r.comensalId, (reservasPorComensal.get(r.comensalId) ?? 0) + 1);
  }
  const fuera = perfilesFueraDeRango(comensales, reservasPorComensal);

  // Verificación en memoria: si falla, no se toca la base.
  const errores = verificarFilas(filasVerificables(restaurantes, comensales, g), hoy, corte);
  if (errores.length > 0) {
    console.error(`La verificación encontró ${errores.length} errores. No se escribió nada:`);
    for (const e of errores) console.error(`  - ${e}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Generación lista en ${tiempoGeneracion}; verificación en memoria sin errores.`);

  const inicioInsercion = Date.now();
  await prisma.$transaction(
    (tx) => cargar(tx, restaurantes, comensales, g, dias, passwordHash, vaciar && confirmar),
    { timeout: 30 * 60_000, maxWait: 5 * 60_000 },
  );
  const tiempoInsercion = segundos(inicioInsercion);
  // Fuera de la transacción porque escribe archivos.
  for (const r of restaurantes) {
    if (r.seed.modelosRa) await seedModelosRa(r.id, r.seed.modelosRa);
  }
  // Pronósticos y planificación en borrador de la semana siguiente, como los crea la app al abrir
  // el asistente de apertura. Va fuera de la transacción: el servicio abre las suyas.
  const ahora = corte === undefined ? instanteBA(hoy, '12:00') : new Date(corte);
  let sinPronostico = 0;
  for (const r of restaurantes) {
    for (const s of r.sucursales) {
      const asistente = await aperturaService.obtenerAsistente(
        { restauranteId: r.id, sucursalId: s.id },
        ahora,
      );
      if (asistente.pronosticos.length === 0 || !asistente.planificacion) sinPronostico++;
      await pronosticarSemanaEnCurso(r.id, s.id, ahora);
    }
  }
  if (sinPronostico > 0) {
    console.error(`El asistente de apertura no generó pronósticos en ${sinPronostico} sucursales.`);
    process.exitCode = 1;
  }

  const erroresBase = await verificar(prisma, hoy, corte);
  console.log(`Inserción lista en ${tiempoInsercion}.`);
  if (erroresBase.length > 0) {
    console.error(`El control contra la base encontró ${erroresBase.length} errores:`);
    for (const e of erroresBase) console.error(`  - ${e}`);
    process.exitCode = 1;
  } else {
    console.log('Control contra la base sin errores.');
  }

  console.log('\nResumen:');
  for (const [nombre, cantidad] of await resumen()) console.log(`  ${nombre}: ${cantidad}`);
  console.log(`\nContraseña de todas las cuentas: ${PASSWORD}`);
  console.log(
    `Tiempos: generación ${tiempoGeneracion}, inserción ${tiempoInsercion} (lote de ${TAMANO_LOTE}).`,
  );
  console.log('\nAdvertencias de perfiles:');
  console.log(
    `  habitual con más de 48 reservas: ${fuera.habitualesSobre48.cantidad}` +
      (fuera.habitualesSobre48.cantidad > 0 ? ` (máximo ${fuera.habitualesSobre48.maximo})` : ''),
  );
  console.log(`  esporádico con 0 reservas: ${fuera.esporadicosEnCero}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
