import {
  ESTADOS_RESERVA,
  type BloqueoCierre,
  type DiaSemana,
  type EstadoReserva,
  type FranjaServicio,
  type Mesa,
  type ModoAsignacion,
  type PaginaReservasPanel,
} from '@pgim/shared';
import type { Prisma } from '../generated/prisma/client';
import { AppError } from '../lib/errors';
import { aHora } from '../lib/hora';
import { prisma } from '../lib/prisma';
import { MARGEN_VENCIMIENTO_MIN, PAGO_VENCE_MIN } from '../domain/pago/pago';
import { limiteDeLlegada } from '../domain/reserva/reserva';
import { totalesDeCuenta } from './cuenta-mesa.repository';
import { aMesa } from './mesa.repository';

export interface SucursalReservable {
  id: string;
  nombre: string;
  restauranteId: string;
  toleranciaNoShowMin: number;
  // Servicios activos, por orden, y días de la semana en que no abre.
  franjas: FranjaServicio[];
  diasCierre: DiaSemana[];
}

export interface FilaReserva {
  id: string;
  sucursalId: string;
  sucursalNombre: string;
  restauranteId: string;
  restauranteNombre: string;
  comensalId: string;
  mesaId: string;
  mesaNumero: number;
  inicio: Date;
  cantidadPersonas: number;
  modoAsignacion: ModoAsignacion;
  estado: EstadoReserva;
  // Solo la cancelación por cierre de la sucursal (o de un servicio) lo guarda.
  motivoCancelacion: string | null;
  toleranciaNoShowMin: number;
}

// Para el panel: la reserva con el contacto del comensal.
export interface FilaReservaPanel extends FilaReserva {
  comensalNombre: string;
  comensalTelefono: string | null;
  pagoEnCurso: boolean;
  // Apertura de la cuenta de mesa; null si la reserva nunca se activó.
  llegadaEn: Date | null;
}

export interface DatosReserva {
  sucursalId: string;
  mesaId: string;
  comensalId: string;
  inicio: Date;
  cantidadPersonas: number;
  modoAsignacion: ModoAsignacion;
}

// Toda consulta va acotada por sucursal (o por comensal, que solo ve las suyas).
export interface ReservaRepository {
  // Solo sucursales activas: el comensal no reserva en una dada de baja.
  buscarSucursalReservable(sucursalId: string): Promise<SucursalReservable | null>;
  listarMesasActivas(sucursalId: string): Promise<Mesa[]>;
  // Mesas con una reserva vigente (PENDIENTE o ACTIVA) en alguno de esos inicios.
  mesasOcupadas(sucursalId: string, inicios: Date[]): Promise<{ mesaId: string; inicio: Date }[]>;
  // Reserva vigente del comensal a esa hora, en cualquier sucursal.
  comensalTieneReservaEn(comensalId: string, inicio: Date): Promise<boolean>;
  // null si, mientras tanto, entró otra reserva vigente del comensal a esa hora.
  // Si la mesa ya está tomada, la base rechaza el alta con P2002. Dentro de la
  // transacción toma el lock de la sucursal (FOR SHARE, que espera a un guardado
  // de la sucursal en curso), la relee y corre `validar` antes del alta; así una
  // reserva no entra en un día que se cierra al mismo tiempo. `validar` lanza si
  // el inicio ya no es válido con los datos recién leídos.
  crear(
    datos: DatosReserva,
    validar: (sucursal: SucursalReservable) => void | Promise<void>,
  ): Promise<FilaReserva | null>;
  buscarDelComensal(comensalId: string, id: string): Promise<FilaReserva | null>;
  listarDelComensal(comensalId: string): Promise<FilaReserva[]>;
  // Cambia el estado solo si sigue en `desde`; false si otra operación lo cambió antes.
  // `motivoCancelacion` solo se guarda si viene (la baja del cierre); con `db`
  // corre dentro de la transacción del llamador.
  cambiarEstado(
    alcance: AlcanceReserva,
    id: string,
    desde: EstadoReserva,
    hacia: EstadoReserva,
    motivoCancelacion?: string,
    db?: Prisma.TransactionClient,
  ): Promise<boolean>;
  // PENDIENTE con inicio desde `desde` en adelante, por inicio: las que se
  // cancelan al cerrar un día o cambiar un servicio. Con `db`, en la transacción del llamador.
  pendientesFuturas(
    restauranteId: string,
    sucursalId: string,
    desde: Date,
    db?: Prisma.TransactionClient,
  ): Promise<FilaReservaPanel[]>;
  // Panel (CU-12): acotadas por restaurante y sucursal de trabajo.
  // Reservas en [desde, hasta), en cualquier estado o solo en `estado`. Los
  // conteos por estado no dependen del filtro de estado ni de la página.
  listarPanel(
    restauranteId: string,
    sucursalId: string,
    filtro: { desde: Date; hasta?: Date; pagina: number; estado?: EstadoReserva },
  ): Promise<Omit<PaginaReservasPanel, 'filas'> & { filas: FilaReservaPanel[] }>;
  buscarEnSucursal(
    restauranteId: string,
    sucursalId: string,
    id: string,
  ): Promise<FilaReservaPanel | null>;
  // Cambio de estado de la activación (lo decide el State) y apertura de la
  // cuenta de mesa, en una transacción. CAMBIO si la reserva ya no estaba en
  // `desde`. Se revisa en este orden: MESA_OCUPADA si hay otra reserva ACTIVA
  // en la mesa (de cualquier fecha); RESERVA_ANTERIOR si una PENDIENTE anterior
  // de la mesa todavía está dentro de su tolerancia; OTRA_MESA_ABIERTA si el
  // comensal ya tiene una mesa abierta en cualquier sucursal (una sola por
  // comensal). Así, el mismo comensal en su propia mesa recibe MESA_OCUPADA.
  activar(
    restauranteId: string,
    sucursalId: string,
    id: string,
    desde: EstadoReserva,
    hacia: EstadoReserva,
    ahora: Date,
  ): Promise<ResultadoActivacion>;
  // CU-18: cierra la mesa de una reserva ACTIVA en una transacción. Se
  // bloquea con pedidos sin entregar o un pago en curso; sin confirmarSaldo,
  // también con un pago que Mercado Pago sigue revisando o con saldo
  // pendiente. CAMBIO si la reserva ya no estaba ACTIVA en esa sucursal.
  cerrar(
    restauranteId: string,
    sucursalId: string,
    id: string,
    confirmarSaldo: boolean,
  ): Promise<ResultadoCierre>;
  // Salón en vivo: ACTIVA de cualquier fecha y PENDIENTE con inicio <= pendientesHasta.
  vigentesDelSalon(
    restauranteId: string,
    sucursalId: string,
    pendientesHasta: Date,
  ): Promise<FilaReservaPanel[]>;
  // CU-21: PENDIENTE ya empezadas, con la tolerancia de su sucursal. Incluye
  // las de sucursales dadas de baja, para que no queden pendientes para siempre.
  pendientesIniciadas(ahora: Date): Promise<FilaReserva[]>;
}

export type ResultadoActivacion =
  | { resultado: 'ACTIVADA'; abiertaEn: Date }
  | { resultado: 'CAMBIO' }
  | { resultado: 'OTRA_MESA_ABIERTA' }
  | { resultado: 'MESA_OCUPADA' }
  | { resultado: 'RESERVA_ANTERIOR'; inicio: Date };

export type ResultadoCierre =
  | { resultado: 'CERRADA'; cuentaMesaId: string; comensalId: string }
  | { resultado: 'BLOQUEADA'; bloqueo: BloqueoCierre }
  | { resultado: 'CAMBIO' };

// Toda escritura va acotada: por el comensal titular, por la sucursal de
// trabajo del personal o, solo en las tareas programadas, por ninguno.
export type AlcanceReserva =
  { comensalId: string } | { restauranteId: string; sucursalId: string } | { sistema: true };

const VIGENTES: EstadoReserva[] = ['PENDIENTE', 'ACTIVA'];
const POR_PAGINA = 25;

export const seleccionReserva = {
  id: true,
  sucursalId: true,
  comensalId: true,
  mesaId: true,
  inicio: true,
  cantidadPersonas: true,
  modoAsignacion: true,
  estado: true,
  motivoCancelacion: true,
  sucursal: {
    select: {
      nombre: true,
      toleranciaNoShowMin: true,
      restaurante: { select: { id: true, nombre: true } },
    },
  },
  mesa: { select: { numero: true } },
} satisfies Prisma.ReservaSelect;

type Fila = Prisma.ReservaGetPayload<{ select: typeof seleccionReserva }>;

export function aFilaReserva({ sucursal, mesa, ...fila }: Fila): FilaReserva {
  return {
    ...fila,
    sucursalNombre: sucursal.nombre,
    restauranteId: sucursal.restaurante.id,
    restauranteNombre: sucursal.restaurante.nombre,
    mesaNumero: mesa.numero,
    toleranciaNoShowMin: sucursal.toleranciaNoShowMin,
  };
}

const seleccionPanel = {
  ...seleccionReserva,
  comensal: { select: { nombre: true, telefono: true } },
  cuentaMesa: {
    select: {
      abiertaEn: true,
      _count: { select: { pagos: { where: { estado: 'PENDIENTE' } } } },
    },
  },
} satisfies Prisma.ReservaSelect;

type FilaPanel = Prisma.ReservaGetPayload<{ select: typeof seleccionPanel }>;

function aFilaReservaPanel({ comensal, cuentaMesa, ...fila }: FilaPanel): FilaReservaPanel {
  return {
    ...aFilaReserva(fila),
    comensalNombre: comensal.nombre,
    comensalTelefono: comensal.telefono,
    pagoEnCurso: (cuentaMesa?._count.pagos ?? 0) > 0,
    llegadaEn: cuentaMesa?.abiertaEn ?? null,
  };
}

function deLaSucursal(restauranteId: string, sucursalId: string) {
  return { sucursalId, sucursal: { restauranteId } };
}

export function filtroDeAlcance(alcance: AlcanceReserva): Prisma.ReservaWhereInput {
  if ('comensalId' in alcance) return { comensalId: alcance.comensalId };
  if ('sucursalId' in alcance) return deLaSucursal(alcance.restauranteId, alcance.sucursalId);
  return {};
}

async function leerSucursalReservable(
  db: Prisma.TransactionClient | typeof prisma,
  sucursalId: string,
): Promise<SucursalReservable | null> {
  {
    const fila = await db.sucursal.findFirst({
      where: { id: sucursalId, activa: true },
      select: {
        id: true,
        nombre: true,
        restauranteId: true,
        toleranciaNoShowMin: true,
        diasCierre: true,
        franjasServicio: {
          where: { activa: true },
          select: { id: true, nombre: true, horaInicio: true, horaFin: true, orden: true },
          orderBy: { orden: 'asc' },
        },
      },
    });
    return (
      fila && {
        ...fila,
        franjas: fila.franjasServicio.map((f) => ({
          ...f,
          horaInicio: aHora(f.horaInicio),
          horaFin: aHora(f.horaFin),
        })),
      }
    );
  }
}

export const reservaRepository: ReservaRepository = {
  buscarSucursalReservable(sucursalId) {
    return leerSucursalReservable(prisma, sucursalId);
  },

  async listarMesasActivas(sucursalId) {
    const filas = await prisma.mesa.findMany({
      where: { sucursalId, activa: true },
      select: {
        id: true,
        numero: true,
        capacidad: true,
        posX: true,
        posY: true,
        vertical: true,
        activa: true,
      },
      orderBy: { numero: 'asc' },
    });
    return filas.map(aMesa);
  },

  mesasOcupadas(sucursalId, inicios) {
    return prisma.reserva.findMany({
      where: { sucursalId, inicio: { in: inicios }, estado: { in: VIGENTES } },
      select: { mesaId: true, inicio: true },
    });
  },

  async comensalTieneReservaEn(comensalId, inicio) {
    return (
      (await prisma.reserva.count({ where: { comensalId, inicio, estado: { in: VIGENTES } } })) > 0
    );
  },

  crear(datos, validar) {
    return prisma.$transaction(async (tx) => {
      // La alta de reservas es del comensal, sin tenant: se acota por la sucursal
      // de la reserva. FOR SHARE alcanza: las altas no se bloquean entre sí y el
      // FOR NO KEY UPDATE del guardado de la sucursal sí espera a las que están en curso
      // (y las ve al cancelar). Va antes de releer los servicios y los días de
      // cierre, que se leen en una consulta aparte para ver lo que confirmó el guardado.
      await tx.$queryRaw`SELECT id FROM sucursal WHERE id = ${datos.sucursalId}::uuid FOR SHARE`;
      const sucursal = await leerSucursalReservable(tx, datos.sucursalId);
      if (!sucursal) throw new AppError(404, 'La sucursal no existe');
      await validar(sucursal);
      // Serializa las altas del mismo comensal a la misma hora: sin el lock,
      // dos pedidos simultáneos a mesas distintas pasarían los dos el control.
      const clave = `${datos.comensalId}|${datos.inicio.toISOString()}`;
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${clave}::text))) AS bloqueo`;
      const yaTiene = await tx.reserva.count({
        where: { comensalId: datos.comensalId, inicio: datos.inicio, estado: { in: VIGENTES } },
      });
      if (yaTiene > 0) return null;
      return aFilaReserva(await tx.reserva.create({ data: datos, select: seleccionReserva }));
    });
  },

  async buscarDelComensal(comensalId, id) {
    const fila = await prisma.reserva.findFirst({
      where: { id, comensalId },
      select: seleccionReserva,
    });
    return fila && aFilaReserva(fila);
  },

  async listarDelComensal(comensalId) {
    // El límite es solo del historial: una reserva vigente nunca queda afuera.
    const vigentes = await prisma.reserva.findMany({
      where: { comensalId, estado: { in: VIGENTES } },
      select: seleccionReserva,
      orderBy: { inicio: 'desc' },
    });
    // Se excluyen por id las que cambiaron de estado entre las dos consultas.
    const anteriores = await prisma.reserva.findMany({
      where: {
        comensalId,
        estado: { notIn: VIGENTES },
        id: { notIn: vigentes.map((r) => r.id) },
      },
      select: seleccionReserva,
      orderBy: { inicio: 'desc' },
      take: 50,
    });
    return [...vigentes, ...anteriores]
      .sort((a, b) => b.inicio.getTime() - a.inicio.getTime())
      .map(aFilaReserva);
  },

  async cambiarEstado(alcance, id, desde, hacia, motivoCancelacion, db = prisma) {
    const { count } = await db.reserva.updateMany({
      where: { id, estado: desde, ...filtroDeAlcance(alcance) },
      data: {
        estado: hacia,
        ...(hacia === 'CANCELADA' && { canceladaEn: new Date() }),
        ...(motivoCancelacion !== undefined && { motivoCancelacion }),
      },
    });
    return count === 1;
  },

  async pendientesFuturas(restauranteId, sucursalId, desde, db = prisma) {
    const filas = await db.reserva.findMany({
      where: {
        ...deLaSucursal(restauranteId, sucursalId),
        estado: 'PENDIENTE',
        inicio: { gte: desde },
      },
      select: seleccionPanel,
      orderBy: [{ inicio: 'asc' }, { id: 'asc' }],
    });
    return filas.map(aFilaReservaPanel);
  },

  async listarPanel(restauranteId, sucursalId, { desde, hasta, pagina, estado }) {
    // Sin el estado: es el alcance de los conteos.
    const alcance = {
      ...deLaSucursal(restauranteId, sucursalId),
      inicio: { gte: desde, lt: hasta },
    };
    const where = estado ? { ...alcance, estado } : alcance;
    const [filas, total, porEstado] = await prisma.$transaction([
      prisma.reserva.findMany({
        where,
        select: seleccionPanel,
        // El id desempata las canceladas de una misma mesa y franja entre páginas.
        orderBy: [{ inicio: 'asc' }, { mesa: { numero: 'asc' } }, { id: 'asc' }],
        skip: (pagina - 1) * POR_PAGINA,
        take: POR_PAGINA,
      }),
      prisma.reserva.count({ where }),
      prisma.reserva.groupBy({ by: ['estado'], where: alcance, _count: { _all: true } }),
    ]);
    const conteos = Object.fromEntries(ESTADOS_RESERVA.map((e) => [e, 0])) as Record<
      EstadoReserva,
      number
    >;
    for (const g of porEstado) conteos[g.estado] = g._count._all;
    return {
      filas: filas.map(aFilaReservaPanel),
      total,
      pagina,
      porPagina: POR_PAGINA,
      conteos,
    };
  },

  async buscarEnSucursal(restauranteId, sucursalId, id) {
    const fila = await prisma.reserva.findFirst({
      where: { id, ...deLaSucursal(restauranteId, sucursalId) },
      select: seleccionPanel,
    });
    return fila && aFilaReservaPanel(fila);
  },

  async vigentesDelSalon(restauranteId, sucursalId, pendientesHasta) {
    const filas = await prisma.reserva.findMany({
      where: {
        ...deLaSucursal(restauranteId, sucursalId),
        OR: [{ estado: 'ACTIVA' }, { estado: 'PENDIENTE', inicio: { lte: pendientesHasta } }],
      },
      select: seleccionPanel,
      orderBy: [{ inicio: 'asc' }, { mesa: { numero: 'asc' } }],
    });
    return filas.map(aFilaReservaPanel);
  },

  activar(restauranteId, sucursalId, id, desde, hacia, ahora) {
    return prisma.$transaction(async (tx): Promise<ResultadoActivacion> => {
      const reserva = await tx.reserva.findFirst({
        where: { id, ...deLaSucursal(restauranteId, sucursalId) },
        select: { comensalId: true, mesaId: true, inicio: true },
      });
      if (!reserva) return { resultado: 'CAMBIO' };
      // Dos sucursales pueden activar a la vez reservas del mismo comensal y no
      // hay una fila común que bloquear: el candado es por comensal.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mesa-comensal:' || ${reserva.comensalId}))`;
      // Bloquea la fila de la mesa (NO KEY UPDATE: no frena las inserciones que
      // la referencian): dos activaciones de la misma mesa se
      // serializan y la segunda ve la ACTIVA de la primera. Se une la sucursal
      // para acotar por restaurante.
      await tx.$queryRaw`SELECT m.id FROM mesa m JOIN sucursal s ON s.id = m.sucursal_id WHERE m.id = ${reserva.mesaId}::uuid AND m.sucursal_id = ${sucursalId}::uuid AND s.restaurante_id = ${restauranteId}::uuid FOR NO KEY UPDATE OF m`;
      const ocupada = await tx.reserva.count({
        where: {
          mesaId: reserva.mesaId,
          estado: 'ACTIVA',
          id: { not: id },
          ...deLaSucursal(restauranteId, sucursalId),
        },
      });
      if (ocupada > 0) return { resultado: 'MESA_OCUPADA' };
      // Una PENDIENTE anterior que todavía puede llegar; si ya pasó su
      // tolerancia no bloquea aunque la tarea programada no la haya vencido.
      const anteriores = await tx.reserva.findMany({
        where: {
          mesaId: reserva.mesaId,
          estado: 'PENDIENTE',
          id: { not: id },
          inicio: { lt: reserva.inicio },
          ...deLaSucursal(restauranteId, sucursalId),
        },
        select: { inicio: true, sucursal: { select: { toleranciaNoShowMin: true } } },
        orderBy: { inicio: 'desc' },
      });
      const enEspera = anteriores.find(
        (r) =>
          limiteDeLlegada({
            inicio: r.inicio,
            toleranciaNoShowMin: r.sucursal.toleranciaNoShowMin,
          }) >= ahora,
      );
      if (enEspera) return { resultado: 'RESERVA_ANTERIOR', inicio: enEspera.inicio };

      // Va al final: el mismo comensal en una mesa ocupada recibe MESA_OCUPADA.
      const abierta = await tx.cuentaMesa.count({
        where: { estado: 'ABIERTA', reserva: { comensalId: reserva.comensalId } },
      });
      if (abierta > 0) return { resultado: 'OTRA_MESA_ABIERTA' };

      const { count } = await tx.reserva.updateMany({
        where: { id, estado: desde, ...deLaSucursal(restauranteId, sucursalId) },
        data: { estado: hacia },
      });
      if (count !== 1) return { resultado: 'CAMBIO' };
      const cuenta = await tx.cuentaMesa.create({
        data: { reservaId: id },
        select: { abiertaEn: true },
      });
      return { resultado: 'ACTIVADA', abiertaEn: cuenta.abiertaEn };
    });
  },

  cerrar(restauranteId, sucursalId, id, confirmarSaldo) {
    return prisma.$transaction(async (tx): Promise<ResultadoCierre> => {
      const reserva = await tx.reserva.findFirst({
        where: { id, estado: 'ACTIVA', ...deLaSucursal(restauranteId, sucursalId) },
        select: { comensalId: true, cuentaMesa: { select: { id: true } } },
      });
      if (!reserva?.cuentaMesa) return { resultado: 'CAMBIO' };
      const cuentaMesaId = reserva.cuentaMesa.id;
      // Bloquea la cuenta: un pedido o un pago no entran mientras se cierra (los
      // dos la bloquean igual).
      await tx.$queryRaw`SELECT id FROM cuenta_mesa WHERE id = ${cuentaMesaId}::uuid FOR UPDATE`;

      const { total, pagado, descuentos, pedidosActivos } = await totalesDeCuenta(tx, cuentaMesaId);
      if (pedidosActivos > 0) {
        return { resultado: 'BLOQUEADA', bloqueo: { pedidosSinEntregar: pedidosActivos } };
      }
      // Con un pago en curso no se cierra: Mercado Pago podría aprobarlo
      // después sobre una mesa cerrada. Pasado el vencimiento, si Mercado Pago
      // lo sigue revisando (puede tardar horas), se cierra con confirmación y
      // el pago queda para conciliar.
      const vencido = new Date(Date.now() - (PAGO_VENCE_MIN + MARGEN_VENCIMIENTO_MIN) * 60_000);
      const pendientes = await tx.pago.findMany({
        where: { cuentaMesaId, estado: 'PENDIENTE' },
        select: { fecha: true },
      });
      if (pendientes.some((p) => p.fecha >= vencido)) {
        return { resultado: 'BLOQUEADA', bloqueo: { pagoEnCurso: true } };
      }
      if (pendientes.length > 0 && !confirmarSaldo) {
        return { resultado: 'BLOQUEADA', bloqueo: { pagoEnRevision: true } };
      }
      const saldo = Math.round((total - pagado - descuentos) * 100) / 100;
      if (saldo > 0 && !confirmarSaldo) {
        return { resultado: 'BLOQUEADA', bloqueo: { saldoPendiente: saldo } };
      }

      const { count } = await tx.reserva.updateMany({
        where: { id, estado: 'ACTIVA' },
        data: { estado: 'FINALIZADA' },
      });
      if (count !== 1) return { resultado: 'CAMBIO' };
      await tx.cuentaMesa.update({
        where: { id: cuentaMesaId },
        data: { estado: 'CERRADA', cerradaEn: new Date() },
      });
      return { resultado: 'CERRADA', cuentaMesaId, comensalId: reserva.comensalId };
    });
  },

  // Tarea de sistema: recorre todos los restaurantes, por eso no filtra por tenant.
  async pendientesIniciadas(ahora) {
    const filas = await prisma.reserva.findMany({
      where: { estado: 'PENDIENTE', inicio: { lt: ahora } },
      select: seleccionReserva,
    });
    return filas.map(aFilaReserva);
  },
};
