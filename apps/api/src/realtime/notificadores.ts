import type { Server } from 'socket.io';
import {
  EVENTOS_SOCKET,
  salaComensal,
  salaEmpleado,
  salaPersonal,
  salaSucursal,
  tiposAlertaVisibles,
  type CambioMesa,
  type EscaneoEnRevision,
  type Sesion,
  type ResultadoPago,
  type CambioReserva,
  type CambioSalon,
  type MapaEditado,
} from '@pgim/shared';
import { esEventoReserva, type BusEventos } from '../domain/eventos/eventos';

// Oyentes del bus de eventos que avisan por Socket.IO. Son efectos
// secundarios: si un aviso no llega, la operación ya quedó guardada igual.
export function registrarNotificadores(io: Pick<Server, 'to' | 'in'>, bus: BusEventos): () => void {
  // NotificadorSalon: la mesa cambió de estado en esa franja. La sala de la
  // sucursal la sigue cualquier sesión, así que no lleva datos de pedidos.
  const dejarSalon = bus.suscribir((evento) => {
    if (evento.tipo === 'MAPA_EDITADO') {
      const aviso: MapaEditado = { sucursalId: evento.sucursalId };
      io.to(salaSucursal(evento.sucursalId)).emit(EVENTOS_SOCKET.mapaEditado, aviso);
      return;
    }
    if (!esEventoReserva(evento)) return;
    const { reserva } = evento;
    const cambio: CambioSalon = {
      sucursalId: reserva.sucursalId,
      inicio: reserva.inicio.toISOString(),
      mesaId: reserva.mesaId,
    };
    io.to(salaSucursal(reserva.sucursalId)).emit(EVENTOS_SOCKET.cambioSalon, cambio);
  });

  // NotificadorComensal: el titular ve su reserva, sus pedidos y su mesa.
  const dejarComensal = bus.suscribir((evento) => {
    if (esEventoReserva(evento)) {
      const { reserva } = evento;
      const cambio: CambioReserva = {
        id: reserva.id,
        estado: reserva.estado,
        inicio: reserva.inicio.toISOString(),
        sucursal: reserva.sucursalNombre,
        motivoCancelacion: evento.motivoCancelacion ?? null,
        // Solo la cancelación que hace el restaurante abre el aviso al comensal.
        porRestaurante: evento.porRestaurante ?? false,
      };
      io.to(salaComensal(evento.reserva.comensalId)).emit(EVENTOS_SOCKET.cambioReserva, cambio);
      return;
    }
    switch (evento.tipo) {
      case 'PEDIDO_CAMBIO_ESTADO':
      case 'PEDIDO_CANCELADO':
        io.to(salaComensal(evento.comensalId)).emit(EVENTOS_SOCKET.pedidoCambio, evento.cambio);
        break;
      case 'PAGO_APROBADO':
      case 'PAGO_RECHAZADO': {
        const aprobado = evento.tipo === 'PAGO_APROBADO';
        const resultado: ResultadoPago = {
          pagoId: evento.pagoId,
          cuentaMesaId: evento.cuentaMesaId,
          estado: aprobado ? 'APROBADO' : 'RECHAZADO',
          puntosSumados: aprobado ? evento.puntosSumados : 0,
          desbloqueados: aprobado ? evento.desbloqueados : [],
        };
        io.to(salaComensal(evento.comensalId)).emit(EVENTOS_SOCKET.pagoResultado, resultado);
        const cambio: CambioMesa = { cuentaMesaId: evento.cuentaMesaId };
        io.to(salaComensal(evento.comensalId)).emit(EVENTOS_SOCKET.mesaCambio, cambio);
        break;
      }
      case 'CUENTA_MESA_CERRADA': {
        const cambio: CambioMesa = { cuentaMesaId: evento.cuentaMesaId };
        io.to(salaComensal(evento.comensalId)).emit(EVENTOS_SOCKET.mesaCambio, cambio);
        break;
      }
    }
  });

  // NotificadorStaff: cola de cocina y alertas, solo para el personal.
  const dejarStaff = bus.suscribir((evento) => {
    switch (evento.tipo) {
      case 'PEDIDO_CONFIRMADO':
        io.to(salaPersonal(evento.sucursalId)).emit(EVENTOS_SOCKET.pedidoNuevo, evento.pedido);
        break;
      case 'PEDIDO_CAMBIO_ESTADO':
      case 'PEDIDO_CANCELADO':
        io.to(salaPersonal(evento.sucursalId)).emit(EVENTOS_SOCKET.pedidoCambio, evento.cambio);
        break;
      // Cada alerta depende de un permiso distinto (stock o reservas), así que no
      // va a la sala: se emite solo a los sockets de la sucursal cuya sesión la ve.
      case 'ALERTA_CREADA': {
        const { sucursalId, alerta } = evento;
        void io
          .in(salaSucursal(sucursalId))
          .fetchSockets()
          .then((sockets) => {
            for (const socket of sockets) {
              const sesion = socket.data.sesion as Sesion | undefined;
              if (sesion?.usuario.tipo !== 'EMPLEADO') continue;
              if (sesion.sucursalActiva?.id !== sucursalId) continue;
              if (!tiposAlertaVisibles(sesion.permisos).includes(alerta.tipo)) continue;
              socket.emit(EVENTOS_SOCKET.alertaNueva, alerta);
            }
          })
          .catch(() => {}); // efecto secundario: la alerta ya está guardada
        break;
      }
      // "Pagos del día" es solo para quien tiene pago.ver: el aviso no lleva datos
      // y va únicamente a los sockets de la sucursal cuya sesión lo tiene.
      case 'PAGO_REGISTRADO':
      case 'PAGO_APROBADO':
      case 'PAGO_RECHAZADO': {
        const { sucursalId } = evento;
        void io
          .in(salaSucursal(sucursalId))
          .fetchSockets()
          .then((sockets) => {
            for (const socket of sockets) {
              const sesion = socket.data.sesion as Sesion | undefined;
              if (sesion?.usuario.tipo !== 'EMPLEADO') continue;
              if (sesion.sucursalActiva?.id !== sucursalId) continue;
              if (!sesion.permisos.includes('pago.ver')) continue;
              socket.emit(EVENTOS_SOCKET.pagosCambio);
            }
          })
          .catch(() => {}); // efecto secundario: el pago ya quedó guardado
        break;
      }
      // El modelo 3D quedó listo: solo lo recibe quien escaneó el plato.
      case 'ESCANEO_EN_REVISION': {
        const aviso: EscaneoEnRevision = {
          escaneoId: evento.escaneoId,
          platoId: evento.platoId,
          platoNombre: evento.platoNombre,
        };
        io.to(salaEmpleado(evento.empleadoId)).emit(EVENTOS_SOCKET.escaneoEnRevision, aviso);
        break;
      }
      // Aviso a toda la sucursal, sin datos: cada empleado consulta sus turnos.
      case 'PLANIFICACION_CONFIRMADA':
      case 'TURNO_ASIGNADO':
        io.to(salaSucursal(evento.sucursalId)).emit(EVENTOS_SOCKET.turnosPublicados);
        break;
    }
  });

  return () => {
    dejarSalon();
    dejarComensal();
    dejarStaff();
  };
}
