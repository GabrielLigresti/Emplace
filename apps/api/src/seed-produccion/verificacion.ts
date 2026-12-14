// Verificación de la seed de producción. Las funciones puras trabajan sobre filas (las que
// están en memoria antes de escribir, o las que `verificar` lee de la base) y devuelven la lista
// de errores, vacía si todo está bien.
import { DURACION_FRANJA_MIN } from '../domain/reserva/reserva';
import { semanaSiguiente } from '../domain/pronostico/pronostico';
import type { PrismaClient } from '../generated/prisma/client';
import { fechaAMs, instanteBA, sumarDias } from './reloj';

type Cantidad = number | string | { toString(): string };
type Instante = Date | string | null | undefined;

const num = (x: Cantidad): number => Number(String(x));
const ms = (x: Date | string): number => new Date(x).getTime();
const TOLERANCIA = 0.011;
const MAX_POR_FUNCION = 20;

// Corta la lista: con miles de filas rotas alcanza con las primeras para entender el problema.
function acotar(errores: string[]): string[] {
  if (errores.length <= MAX_POR_FUNCION) return errores;
  return [
    ...errores.slice(0, MAX_POR_FUNCION),
    `... y ${errores.length - MAX_POR_FUNCION} errores más del mismo tipo`,
  ];
}

export function saldosCoinciden(
  existencias: { id: string; cantidadActual: Cantidad }[],
  movimientos: { existenciaId: string; cantidad: Cantidad }[],
): string[] {
  const suma = new Map<string, number>();
  for (const m of movimientos) {
    suma.set(m.existenciaId, (suma.get(m.existenciaId) ?? 0) + num(m.cantidad));
  }
  const errores: string[] = [];
  const conocidas = new Set(existencias.map((e) => e.id));
  for (const e of existencias) {
    const esperado = suma.get(e.id) ?? 0;
    if (Math.abs(num(e.cantidadActual) - esperado) > 0.0005) {
      errores.push(
        `Existencia ${e.id}: el saldo es ${num(e.cantidadActual)} y sus movimientos suman ${esperado}`,
      );
    }
  }
  for (const id of suma.keys()) {
    if (!conocidas.has(id)) errores.push(`Hay movimientos de la existencia ${id}, que no existe`);
  }
  return acotar(errores);
}

// Recorre los movimientos en orden de fecha: el saldo de una existencia no puede bajar de 0.
export function saldosNuncaNegativos(
  movimientos: { existenciaId: string; cantidad: Cantidad; fecha: Date | string }[],
): string[] {
  const orden = movimientos
    .map((m, i) => ({ m, i }))
    .sort((a, b) => ms(a.m.fecha) - ms(b.m.fecha) || a.i - b.i);
  const saldo = new Map<string, number>();
  const rotas = new Set<string>();
  const errores: string[] = [];
  for (const { m } of orden) {
    const nuevo = Math.round(((saldo.get(m.existenciaId) ?? 0) + num(m.cantidad)) * 1000) / 1000;
    saldo.set(m.existenciaId, nuevo);
    if (nuevo < 0 && !rotas.has(m.existenciaId)) {
      rotas.add(m.existenciaId);
      errores.push(
        `Existencia ${m.existenciaId}: el saldo queda en ${nuevo} el ${new Date(m.fecha).toISOString()}`,
      );
    }
  }
  return acotar(errores);
}

export function puntosCoinciden(
  cuentas: { id: string; puntos: number }[],
  movimientos: { cuentaFidelidadId: string; puntos: number }[],
): string[] {
  const suma = new Map<string, number>();
  for (const m of movimientos) {
    suma.set(m.cuentaFidelidadId, (suma.get(m.cuentaFidelidadId) ?? 0) + m.puntos);
  }
  const errores: string[] = [];
  for (const c of cuentas) {
    const esperado = suma.get(c.id) ?? 0;
    if (c.puntos !== esperado) {
      errores.push(
        `Cuenta de fidelidad ${c.id}: tiene ${c.puntos} puntos y sus movimientos suman ${esperado}`,
      );
    }
    if (c.puntos < 0) errores.push(`Cuenta de fidelidad ${c.id}: puntos negativos (${c.puntos})`);
  }
  return acotar(errores);
}

interface ReservaVerificable {
  id: string;
  mesaId: string;
  comensalId: string;
  inicio: Date | string;
  estado: string;
  // Cuándo se tomó la reserva; la seed siempre lo trae.
  creadaEn?: Date | string | null;
}

// Solo estas reservas ocupan mesa y tiempo: las canceladas y las vencidas liberan el lugar.
const OCUPAN = new Set(['PENDIENTE', 'ACTIVA', 'FINALIZADA']);

function superposiciones(
  reservas: ReservaVerificable[],
  clave: (r: ReservaVerificable) => string,
  etiqueta: string,
): string[] {
  const porClave = new Map<string, ReservaVerificable[]>();
  for (const r of reservas) {
    if (!OCUPAN.has(r.estado)) continue;
    const k = clave(r);
    const lista = porClave.get(k);
    if (lista) lista.push(r);
    else porClave.set(k, [r]);
  }
  const errores: string[] = [];
  const duracion = DURACION_FRANJA_MIN * 60_000;
  for (const [k, lista] of porClave) {
    lista.sort((a, b) => ms(a.inicio) - ms(b.inicio));
    for (let i = 1; i < lista.length; i++) {
      const previa = lista[i - 1]!;
      const actual = lista[i]!;
      if (ms(actual.inicio) < ms(previa.inicio) + duracion) {
        errores.push(
          `${etiqueta} ${k}: las reservas ${previa.id} y ${actual.id} se superponen (${new Date(actual.inicio).toISOString()})`,
        );
      }
    }
  }
  return errores;
}

// Dos reservas no pueden ocupar la misma mesa a la vez ni darle dos lugares al mismo comensal.
export function sinReservasSuperpuestas(reservas: ReservaVerificable[]): string[] {
  return acotar([
    ...superposiciones(reservas, (r) => r.mesaId, 'Mesa'),
    ...superposiciones(reservas, (r) => r.comensalId, 'El comensal'),
  ]);
}

// Una cuenta cerrada tiene un solo pago aprobado, y ese monto más el descuento aplicado
// es lo consumido. `totales` es el consumo de cada cuenta (sin los pedidos cancelados).
export function pagosCubrenCuentas(
  cuentas: { id: string }[],
  pagos: { id: string; cuentaMesaId: string; monto: Cantidad; estado: string }[],
  aplicados: { pagoId: string; montoDescontado: Cantidad }[],
  totales: Map<string, number>,
): string[] {
  const descuento = new Map<string, number>();
  for (const a of aplicados) {
    descuento.set(a.pagoId, (descuento.get(a.pagoId) ?? 0) + num(a.montoDescontado));
  }
  const aprobados = new Map<string, typeof pagos>();
  for (const p of pagos) {
    if (p.estado !== 'APROBADO') continue;
    const lista = aprobados.get(p.cuentaMesaId);
    if (lista) lista.push(p);
    else aprobados.set(p.cuentaMesaId, [p]);
  }
  const errores: string[] = [];
  for (const c of cuentas) {
    const lista = aprobados.get(c.id) ?? [];
    if (lista.length !== 1) {
      errores.push(`Cuenta ${c.id}: tiene ${lista.length} pagos aprobados y debería tener 1`);
      continue;
    }
    const pago = lista[0]!;
    const total = totales.get(c.id) ?? 0;
    const cubierto = num(pago.monto) + (descuento.get(pago.id) ?? 0);
    if (Math.abs(cubierto - total) > TOLERANCIA) {
      errores.push(
        `Cuenta ${c.id}: el pago más el descuento suman ${cubierto} y el consumo es ${total}`,
      );
    }
  }
  return acotar(errores);
}

// Consumo de cada cuenta: suma de sus líneas, sin los pedidos cancelados.
export function totalesPorCuenta(
  pedidos: { id: string; cuentaMesaId: string; estado: string }[],
  lineas: { pedidoId: string; cantidad: number; precioUnitario: Cantidad }[],
): Map<string, number> {
  const cuentaDe = new Map<string, string>();
  for (const p of pedidos) if (p.estado !== 'CANCELADO') cuentaDe.set(p.id, p.cuentaMesaId);
  const totales = new Map<string, number>();
  for (const l of lineas) {
    const cuenta = cuentaDe.get(l.pedidoId);
    if (cuenta === undefined) continue;
    totales.set(cuenta, (totales.get(cuenta) ?? 0) + l.cantidad * num(l.precioUnitario));
  }
  for (const [k, v] of totales) totales.set(k, Math.round(v * 100) / 100);
  return totales;
}

export interface InstanteVerificable {
  tabla: string;
  id: string;
  // undefined o null significa que la fila no lo trae y la base pondría la hora real.
  instante: Instante;
  estado?: string;
  // Fecha de servicio (columna date, medianoche UTC): se compara como día, no como instante.
  soloFecha?: boolean;
}

// Nada puede caer en hoy ni después, salvo las reservas PENDIENTES, que van de hoy + 1 a hoy + 30
// (con `corte`, del corte a hoy + 30), y los turnos y alertas de servicio de la semana en curso
// (de hoy al domingo), que son válidos por diseño: la planificación de esa semana ya está
// confirmada.
export function sinFechasFuturas(
  filas: InstanteVerificable[],
  hoy: string,
  corte?: number,
): string[] {
  const limite = instanteBA(hoy, '00:00').getTime();
  const desdeFuturo = corte ?? instanteBA(sumarDias(hoy, 1), '00:00').getTime();
  const hastaFuturo = instanteBA(sumarDias(hoy, 31), '00:00').getTime();
  const errores: string[] = [];
  const diaDeHoy = new Date(fechaAMs(hoy)).getUTCDay();
  const lunesSiguiente = sumarDias(hoy, 7 - ((diaDeHoy + 6) % 7));
  for (const f of filas) {
    const nombre = `${f.tabla} ${f.id}`;
    if (f.instante === undefined || f.instante === null) {
      errores.push(`${nombre}: no trae la fecha y la base pondría la hora real`);
      continue;
    }
    const t = ms(f.instante);
    if (f.soloFecha) {
      const fecha = new Date(t).toISOString().slice(0, 10);
      if (fecha >= lunesSiguiente) {
        errores.push(`${nombre}: cae después del domingo de la semana en curso (${fecha})`);
      }
    } else if (f.tabla === 'reserva' && f.estado === 'PENDIENTE') {
      if (t < desdeFuturo || t >= hastaFuturo) {
        errores.push(`${nombre}: la reserva pendiente cae fuera del corte a hoy + 30`);
      }
    } else if (t >= limite) {
      errores.push(`${nombre}: cae en hoy o después (${new Date(t).toISOString()})`);
    }
  }
  return acotar(errores);
}

// Toda reserva se tomó antes de su turno, y las pendientes ya estaban tomadas antes de hoy (con
// `corte`, antes del corte).
export function reservasConCreacionCoherente(
  reservas: ReservaVerificable[],
  hoy: string,
  corte?: number,
): string[] {
  const limite = corte ?? instanteBA(hoy, '00:00').getTime();
  const errores: string[] = [];
  for (const r of reservas) {
    if (r.creadaEn === undefined || r.creadaEn === null) {
      errores.push(`reserva ${r.id}: no trae creadaEn y la base pondría la hora real`);
      continue;
    }
    const creada = ms(r.creadaEn);
    if (creada >= ms(r.inicio)) {
      errores.push(`reserva ${r.id}: se tomó en o después de su inicio`);
    } else if (r.estado === 'PENDIENTE' && creada >= limite) {
      errores.push(`reserva ${r.id}: la pendiente se tomó en el corte o después`);
    }
  }
  return acotar(errores);
}

export function sinMailsDePrueba(emails: string[]): string[] {
  const errores: string[] = [];
  const vistos = new Set<string>();
  for (const email of emails) {
    const m = email.toLowerCase();
    if (m.endsWith('.test') || m.includes('demo') || m.includes('pgim')) {
      errores.push(`El mail ${email} parece de prueba`);
    }
    if (vistos.has(m)) errores.push(`El mail ${email} está repetido`);
    vistos.add(m);
  }
  return acotar(errores);
}

// Advertencia (no es un error): comensales fuera del rango de su perfil. Con el reparto de
// la seed a escala, algunos habituales pasan de 48 reservas y algunos esporádicos quedan en 0.
export function perfilesFueraDeRango(
  comensales: { id: string; perfil: 'HABITUAL' | 'OCASIONAL' | 'ESPORADICO' }[],
  reservasPorComensal: Map<string, number>,
): { habitualesSobre48: { cantidad: number; maximo: number }; esporadicosEnCero: number } {
  let cantidad = 0;
  let maximo = 0;
  let esporadicosEnCero = 0;
  for (const c of comensales) {
    const n = reservasPorComensal.get(c.id) ?? 0;
    if (c.perfil === 'HABITUAL' && n > 48) {
      cantidad++;
      maximo = Math.max(maximo, n);
    }
    if (c.perfil === 'ESPORADICO' && n === 0) esporadicosEnCero++;
  }
  return { habitualesSobre48: { cantidad, maximo }, esporadicosEnCero };
}

// Todas las filas que alguna verificación necesita, en la forma común a la memoria y a la base.
export interface FilasVerificables {
  emails: string[];
  existencias: { id: string; cantidadActual: Cantidad }[];
  movimientosStock: { existenciaId: string; cantidad: Cantidad; fecha?: Instante }[];
  cuentasFidelidad: { id: string; puntos: number }[];
  movimientosPuntos: { id: string; cuentaFidelidadId: string; puntos: number; fecha: Instante }[];
  reservas: ReservaVerificable[];
  // Solo las cuentas cerradas.
  cuentas: { id: string; abiertaEn: Instante; cerradaEn: Instante }[];
  pedidos: { id: string; creadoEn: Instante; listoEn?: Instante }[];
  pagos: { id: string; cuentaMesaId: string; monto: Cantidad; estado: string; fecha: Instante }[];
  aplicados: { pagoId: string; montoDescontado: Cantidad }[];
  comprobantes: { id?: string; pagoId: string; fechaEmision: Instante }[];
  tandas: { id: string; fecha: Instante }[];
  visitas: { id: string; fecha: Instante }[];
  // `fechaServicio` solo la traen las alertas de planificación y de personal.
  alertas: { id: string; creadaEn: Instante; fechaServicio?: Instante }[];
  turnos: { id: string; fecha: Instante }[];
  planificaciones: { id: string; generadaEn: Instante; confirmadaEn: Instante }[];
  totales: Map<string, number>;
}

export function verificarFilas(f: FilasVerificables, hoy: string, corte?: number): string[] {
  const instantes: InstanteVerificable[] = [
    ...f.reservas.map((r) => ({
      tabla: 'reserva',
      id: r.id,
      instante: r.inicio,
      estado: r.estado,
    })),
    ...f.cuentas.flatMap((c) => [
      { tabla: 'cuenta', id: c.id, instante: c.abiertaEn },
      { tabla: 'cuenta (cierre)', id: c.id, instante: c.cerradaEn },
    ]),
    ...f.pedidos.flatMap((p) => [
      { tabla: 'pedido', id: p.id, instante: p.creadoEn },
      // listoEn es opcional (los pedidos cancelados no lo tienen).
      ...(p.listoEn === undefined || p.listoEn === null
        ? []
        : [{ tabla: 'pedido (listo)', id: p.id, instante: p.listoEn }]),
    ]),
    ...f.pagos.map((p) => ({ tabla: 'pago', id: p.id, instante: p.fecha })),
    ...f.comprobantes.map((c) => ({
      tabla: 'comprobante',
      id: c.id ?? c.pagoId,
      instante: c.fechaEmision,
    })),
    ...f.movimientosStock.map((m, i) => ({
      tabla: 'movimiento de stock',
      id: `${m.existenciaId}#${i}`,
      instante: m.fecha,
    })),
    ...f.tandas.map((t) => ({ tabla: 'tanda', id: t.id, instante: t.fecha })),
    ...f.visitas.map((v) => ({ tabla: 'visita', id: v.id, instante: v.fecha })),
    ...f.movimientosPuntos.map((m) => ({
      tabla: 'movimiento de puntos',
      id: m.id,
      instante: m.fecha,
    })),
    ...f.alertas.map((a) => ({ tabla: 'alerta', id: a.id, instante: a.creadaEn })),
    ...f.alertas
      .filter((a) => a.fechaServicio !== undefined && a.fechaServicio !== null)
      .map((a) => ({
        tabla: 'alerta (servicio)',
        id: a.id,
        instante: a.fechaServicio,
        soloFecha: true,
      })),
    ...f.turnos.map((t) => ({ tabla: 'turno', id: t.id, instante: t.fecha, soloFecha: true })),
    ...f.planificaciones.flatMap((p) => [
      { tabla: 'planificación', id: p.id, instante: p.generadaEn },
      { tabla: 'planificación (confirmada)', id: p.id, instante: p.confirmadaEn },
    ]),
  ];
  return [
    ...sinMailsDePrueba(f.emails),
    ...saldosCoinciden(f.existencias, f.movimientosStock),
    ...saldosNuncaNegativos(
      f.movimientosStock.map((m) => ({
        existenciaId: m.existenciaId,
        cantidad: m.cantidad,
        // Una fecha ausente la informa sinFechasFuturas.
        fecha: m.fecha ?? new Date(0),
      })),
    ),
    ...puntosCoinciden(f.cuentasFidelidad, f.movimientosPuntos),
    ...sinReservasSuperpuestas(f.reservas),
    ...reservasConCreacionCoherente(f.reservas, hoy, corte),
    ...pagosCubrenCuentas(
      f.cuentas.map((c) => ({ id: c.id })),
      f.pagos,
      f.aplicados,
      f.totales,
    ),
    ...sinFechasFuturas(instantes, hoy, corte),
  ];
}

// Lunes de la semana siguiente a `hoy`, la que la app planifica al abrir el asistente de apertura
// (el cálculo es el mismo que usa el servicio).
export function semanaDePronostico(hoy: string): string {
  return semanaSiguiente(instanteBA(hoy, '12:00')).desde;
}

// Control contra la base cargada: lee las mismas filas y corre las mismas verificaciones.
// Acepta de forma explícita lo que la app crea para la semana siguiente (pronósticos y la
// planificación en BORRADOR con sus turnos y alertas): son futuras por diseño, y sus fechas de
// creación salen del reloj real.
export async function verificar(db: PrismaClient, hoy: string, corte?: number): Promise<string[]> {
  const lunesProximo = semanaDePronostico(hoy);
  const proximaSemana = new Date(`${lunesProximo}T00:00:00Z`);
  const borradores = await db.planificacionTurnos.findMany({
    where: { estado: 'BORRADOR', semanaDesde: proximaSemana },
    select: { id: true },
  });
  const idsBorradores = borradores.map((b) => b.id);
  const [
    usuarios,
    existencias,
    movimientosStock,
    cuentasFidelidad,
    movimientosPuntos,
    reservas,
    cuentas,
    pedidos,
    pagos,
    aplicados,
    comprobantes,
    tandas,
    visitas,
    alertas,
    turnos,
    planificaciones,
    pronosticosFuera,
    lineas,
  ] = await Promise.all([
    db.usuario.findMany({ select: { email: true } }),
    db.existencia.findMany({ select: { id: true, cantidadActual: true } }),
    db.movimientoStock.findMany({ select: { existenciaId: true, cantidad: true, fecha: true } }),
    db.cuentaFidelidad.findMany({ select: { id: true, puntos: true } }),
    db.movimientoPuntos.findMany({
      select: { id: true, cuentaFidelidadId: true, puntos: true, fecha: true },
    }),
    db.reserva.findMany({
      select: {
        id: true,
        mesaId: true,
        comensalId: true,
        inicio: true,
        estado: true,
        creadaEn: true,
      },
    }),
    db.cuentaMesa.findMany({
      where: { estado: 'CERRADA' },
      select: { id: true, abiertaEn: true, cerradaEn: true },
    }),
    db.pedido.findMany({
      select: { id: true, cuentaMesaId: true, estado: true, creadoEn: true, listoEn: true },
    }),
    db.pago.findMany({
      select: { id: true, cuentaMesaId: true, monto: true, estado: true, fecha: true },
    }),
    db.beneficioAplicado.findMany({ select: { pagoId: true, montoDescontado: true } }),
    db.comprobante.findMany({ select: { id: true, pagoId: true, fechaEmision: true } }),
    db.tandaProduccion.findMany({ select: { id: true, fecha: true } }),
    db.visita.findMany({ select: { id: true, fecha: true } }),
    db.alerta.findMany({
      where: { OR: [{ planificacionId: null }, { planificacionId: { notIn: idsBorradores } }] },
      select: { id: true, creadaEn: true, fechaServicio: true },
    }),
    db.turno.findMany({
      where: { planificacionId: { notIn: idsBorradores } },
      select: { id: true, fecha: true },
    }),
    db.planificacionTurnos.findMany({
      where: { id: { notIn: idsBorradores } },
      select: { id: true, generadaEn: true, confirmadaEn: true },
    }),
    // Los pronósticos solo pueden ser de la semana en curso y de la siguiente.
    db.pronostico.count({
      where: {
        OR: [
          { fechaServicio: { lt: new Date(proximaSemana.getTime() - 7 * 86_400_000) } },
          { fechaServicio: { gte: new Date(proximaSemana.getTime() + 7 * 86_400_000) } },
        ],
      },
    }),
    db.lineaPedido.findMany({ select: { pedidoId: true, cantidad: true, precioUnitario: true } }),
  ]);

  const errores = verificarFilas(
    {
      emails: usuarios.map((u) => u.email),
      existencias,
      movimientosStock,
      cuentasFidelidad,
      movimientosPuntos,
      reservas,
      cuentas,
      pedidos,
      pagos,
      aplicados,
      comprobantes,
      tandas,
      visitas,
      alertas,
      turnos,
      planificaciones,
      totales: totalesPorCuenta(pedidos, lineas),
    },
    hoy,
    corte,
  );
  return [
    ...errores,
    ...(pronosticosFuera > 0
      ? [
          `Hay ${pronosticosFuera} pronósticos fuera de la semana en curso y la siguiente (${lunesProximo})`,
        ]
      : []),
  ];
}
