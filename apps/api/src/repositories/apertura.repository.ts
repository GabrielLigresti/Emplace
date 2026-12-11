import type { ConfiguracionApertura, PronosticoFranja } from '@pgim/shared';
import { sumarDias } from '../domain/franjas/franjas';
import type { ReservaPronostico } from '../domain/pronostico/parametros';
import { semanasHistorial, type ContextoPronostico } from '../domain/pronostico/por-reservas';
import type { HorarioServicioDatos, ItemPronostico } from '../domain/pronostico/pronostico';
import type { Prisma } from '../generated/prisma/client';
import { aHora } from '../lib/hora';
import { prisma } from '../lib/prisma';

export interface TenantSucursal {
  restauranteId: string;
  sucursalId: string;
}

export interface AperturaRepository {
  obtenerConfiguracion(
    restauranteId: string,
    sucursalId: string,
    db?: Prisma.TransactionClient,
  ): Promise<ConfiguracionApertura | null>;
  actualizarConfiguracion(
    restauranteId: string,
    sucursalId: string,
    config: ConfiguracionApertura,
  ): Promise<ConfiguracionApertura | null>;
  // Todo lo que lee el pronóstico por reservas: las reservas del restaurante de
  // 26 semanas atrás a 14 días adelante (en todos los estados), la carta, las
  // mesas y la otra sucursal con más historial. Las líneas de pedido salen solo
  // de las reservas de la sucursal, de pedidos ENTREGADO de cuentas CERRADA.
  contextoPronostico(
    restauranteId: string,
    sucursalId: string,
    ahora: Date,
    db?: Prisma.TransactionClient,
  ): Promise<ContextoPronostico>;
  // Reservas vigentes (PENDIENTE o ACTIVA) de la semana que arranca en
  // `semanaDesde` (lunes 00:00 a lunes 00:00, hora de Argentina) creadas
  // después de `desde`.
  contarReservasNuevas(t: TenantSucursal, semanaDesde: string, desde: Date): Promise<number>;
  // Los 7 días desde `semanaDesde` (AAAA-MM-DD), ordenados por fecha y franja.
  pronosticosDeSemana(
    restauranteId: string,
    sucursalId: string,
    semanaDesde: string,
  ): Promise<PronosticoFranja[]>;
}

// `fecha_servicio` es date: se guarda y compara como medianoche UTC.
export const aFecha = (fecha: string) => new Date(`${fecha}T00:00:00Z`);
export const deFecha = (fecha: Date) => fecha.toISOString().slice(0, 10);

const aConfiguracion = (c: {
  cubiertosPorMozo: unknown;
  platosPorCocineroHora: unknown;
}): ConfiguracionApertura => ({
  cubiertosPorMozo: Number(c.cubiertosPorMozo),
  platosPorCocineroHora: Number(c.platosPorCocineroHora),
});

const DIA_MS = 86_400_000;
const SEMANAS_HISTORIAL = 26;
const DIAS_ADELANTE = 14;
const SEMANAS_MINIMAS_HERMANA = 4;

const aHorario = (h: {
  id: string;
  nombre: string;
  orden: number;
  horaInicio: Date;
  horaFin: Date;
}): HorarioServicioDatos => ({
  id: h.id,
  nombre: h.nombre,
  orden: h.orden,
  horaInicio: aHora(h.horaInicio),
  horaFin: aHora(h.horaFin),
});

export function rangoSemana(semanaDesde: string) {
  return { gte: aFecha(semanaDesde), lte: aFecha(sumarDias(semanaDesde, 6)) };
}

export const aperturaRepository: AperturaRepository = {
  async obtenerConfiguracion(restauranteId, sucursalId, db = prisma) {
    const c = await db.configuracionApertura.findFirst({
      where: { sucursalId, sucursal: { restauranteId } },
    });
    return c ? aConfiguracion(c) : null;
  },

  async actualizarConfiguracion(restauranteId, sucursalId, config) {
    const { count } = await prisma.configuracionApertura.updateMany({
      where: { sucursalId, sucursal: { restauranteId } },
      data: config,
    });
    return count === 0 ? null : aperturaRepository.obtenerConfiguracion(restauranteId, sucursalId);
  },

  async contextoPronostico(restauranteId, sucursalId, ahora, db = prisma) {
    // En serie: con una transacción interactiva las consultas comparten conexión.
    const inicio = {
      gte: new Date(ahora.getTime() - SEMANAS_HISTORIAL * 7 * DIA_MS),
      lte: new Date(ahora.getTime() + DIAS_ADELANTE * DIA_MS),
    };
    const todas = await db.reserva.findMany({
      where: { sucursal: { restauranteId }, inicio },
      select: {
        id: true,
        sucursalId: true,
        inicio: true,
        cantidadPersonas: true,
        estado: true,
        creadaEn: true,
        canceladaEn: true,
      },
      orderBy: [{ inicio: 'asc' }, { id: 'asc' }],
    });
    const lineasFilas = await db.pedido.findMany({
      where: {
        sucursalId,
        sucursal: { restauranteId },
        estado: 'ENTREGADO',
        cuentaMesa: { estado: 'CERRADA', reserva: { sucursalId, inicio } },
      },
      select: {
        cuentaMesa: { select: { reservaId: true } },
        lineas: { select: { itemMenuId: true, cantidad: true } },
      },
    });
    const lineasPorReserva = new Map<string, { itemMenuId: string; cantidad: number }[]>();
    for (const p of lineasFilas) {
      const lista = lineasPorReserva.get(p.cuentaMesa.reservaId) ?? [];
      lista.push(...p.lineas);
      lineasPorReserva.set(p.cuentaMesa.reservaId, lista);
    }

    const aReserva = (r: (typeof todas)[number], conLineas: boolean): ReservaPronostico => ({
      inicio: r.inicio,
      cantidadPersonas: r.cantidadPersonas,
      estado: r.estado,
      creadaEn: r.creadaEn,
      canceladaEn: r.canceladaEn,
      lineas: conLineas ? (lineasPorReserva.get(r.id) ?? []) : [],
    });
    const deSucursal = (id: string) => todas.filter((r) => r.sucursalId === id);

    const sucursales = await db.sucursal.findMany({
      where: { restauranteId },
      select: { id: true, diasCierre: true, activa: true },
      orderBy: { id: 'asc' },
    });
    const franjas = await db.franjaServicio.findMany({
      where: {
        sucursalId: { in: sucursales.map((s) => s.id) },
        activa: true,
        sucursal: { restauranteId },
      },
      orderBy: { orden: 'asc' },
    });
    const horariosDe = (id: string) => franjas.filter((f) => f.sucursalId === id).map(aHorario);
    const propia = sucursales.find((s) => s.id === sucursalId);

    // La otra sucursal con más semanas de historial propio, si tiene 4 o más.
    let hermana: ContextoPronostico['hermana'] = null;
    let mejor = SEMANAS_MINIMAS_HERMANA - 1;
    for (const s of sucursales) {
      if (s.id === sucursalId || !s.activa) continue;
      const candidata = {
        reservas: deSucursal(s.id).map((r) => aReserva(r, false)),
        horarios: horariosDe(s.id),
        diasCierre: s.diasCierre,
      };
      const semanas = semanasHistorial(candidata, ahora);
      if (semanas > mejor) {
        mejor = semanas;
        hermana = candidata;
      }
    }

    // Ítems activos del menú activo de la sucursal, con su precio vigente.
    const items = await db.itemMenu.findMany({
      where: {
        restauranteId,
        activo: true,
        menus: {
          some: { menu: { sucursalesActivas: { some: { id: sucursalId, restauranteId } } } },
        },
      },
      select: {
        id: true,
        nombre: true,
        precio: true,
        categoria: { select: { requiereReceta: true } },
      },
      orderBy: { id: 'asc' },
    });
    const mesas = await db.mesa.findMany({
      where: { sucursalId, sucursal: { restauranteId }, activa: true },
      select: { capacidad: true },
    });

    return {
      reservas: deSucursal(sucursalId).map((r) => aReserva(r, true)),
      reservasRestaurante: todas.map((r) => aReserva(r, false)),
      horarios: horariosDe(sucursalId),
      diasCierre: propia?.diasCierre ?? [],
      items: items.map<ItemPronostico>((i) => ({
        id: i.id,
        nombre: i.nombre,
        precio: Number(i.precio),
        deCocina: i.categoria.requiereReceta,
      })),
      capacidadMesas: mesas.map((m) => m.capacidad),
      hermana,
    };
  },

  async contarReservasNuevas({ restauranteId, sucursalId }, semanaDesde, desde) {
    return prisma.reserva.count({
      where: {
        sucursalId,
        sucursal: { restauranteId },
        estado: { in: ['PENDIENTE', 'ACTIVA'] },
        creadaEn: { gt: desde },
        inicio: {
          gte: new Date(`${semanaDesde}T00:00:00-03:00`),
          lt: new Date(`${sumarDias(semanaDesde, 7)}T00:00:00-03:00`),
        },
      },
    });
  },

  async pronosticosDeSemana(restauranteId, sucursalId, semanaDesde) {
    const filas = await prisma.pronostico.findMany({
      where: {
        sucursalId,
        sucursal: { restauranteId },
        fechaServicio: rangoSemana(semanaDesde),
      },
      include: {
        franja: { select: { id: true, nombre: true, orden: true } },
        demandasItem: {
          include: {
            itemMenu: { select: { nombre: true, categoria: { select: { requiereReceta: true } } } },
          },
        },
      },
      orderBy: [{ fechaServicio: 'asc' }, { franja: { orden: 'asc' } }],
    });
    return filas.map((p) => ({
      fecha: deFecha(p.fechaServicio),
      franja: p.franja,
      cubiertosReservados: p.cubiertosReservados,
      cubiertosEstimados: p.cubiertosEstimados,
      limiteInferior: p.limiteInferior,
      limiteSuperior: p.limiteSuperior,
      ingresoEstimado: Number(p.ingresoEstimado),
      metodo: p.metodo,
      errorSemanal: p.errorSemanal === null ? null : Number(p.errorSemanal),
      demanda: p.demandasItem
        .map((d) => ({
          itemMenuId: d.itemMenuId,
          nombre: d.itemMenu.nombre,
          cantidad: d.cantidadEstimada,
          deCocina: d.itemMenu.categoria.requiereReceta,
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre) || (a.itemMenuId < b.itemMenuId ? -1 : 1)),
    }));
  },
};
