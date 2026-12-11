import type { AlertaPanel, CambioPedido, EstadoReserva, PedidoCola } from '@pgim/shared';

// Bus de eventos de dominio (Observer). Se publica después de que la escritura
// quedó confirmada en la base, y solo para efectos secundarios (avisos en
// tiempo real, alertas y visitas): stock, puntos y pagos nunca dependen de un evento, se
// resuelven con llamadas directas dentro de la transacción.

export type TipoEventoReserva =
  | 'RESERVA_CREADA'
  | 'RESERVA_CANCELADA'
  | 'RESERVA_ACTIVADA'
  | 'RESERVA_VENCIDA'
  | 'RESERVA_FINALIZADA';

export interface ReservaDelEvento {
  id: string;
  sucursalId: string;
  // Para el aviso al comensal, sin volver a la base.
  sucursalNombre: string;
  comensalId: string;
  mesaId: string;
  inicio: Date;
  estado: EstadoReserva;
}

export interface EventoReserva {
  tipo: TipoEventoReserva;
  reserva: ReservaDelEvento;
  // Solo en RESERVA_CANCELADA: motivo que ve el comensal y si la canceló el
  // restaurante (staff, día de cierre o cambio de horario) y no él.
  motivoCancelacion?: string | null;
  porRestaurante?: boolean;
}

// Cada evento lleva la sucursal y el titular para que los notificadores
// elijan la sala sin volver a la base.
export type EventoDominio =
  | EventoReserva
  | { tipo: 'PEDIDO_CONFIRMADO'; pedido: PedidoCola; sucursalId: string; comensalId: string }
  | {
      tipo: 'PEDIDO_CAMBIO_ESTADO' | 'PEDIDO_CANCELADO';
      cambio: CambioPedido;
      sucursalId: string;
      comensalId: string;
    }
  | {
      tipo: 'PAGO_APROBADO';
      pagoId: string;
      cuentaMesaId: string;
      sucursalId: string;
      comensalId: string;
      puntosSumados: number;
      // Nombres de las recompensas que este pago dejó listas para usar.
      desbloqueados: string[];
    }
  // Pago creado que quedó PENDIENTE en Mercado Pago: solo avisa a Pagos del día.
  | {
      tipo: 'PAGO_REGISTRADO';
      pagoId: string;
      cuentaMesaId: string;
      sucursalId: string;
      comensalId: string;
    }
  | {
      tipo: 'PAGO_RECHAZADO';
      pagoId: string;
      cuentaMesaId: string;
      sucursalId: string;
      comensalId: string;
    }
  | { tipo: 'CUENTA_MESA_CERRADA'; cuentaMesaId: string; restauranteId: string; comensalId: string }
  // Secuencia de CU-04, 5a y 5b: las guarda GeneradorAlertas.
  | { tipo: 'STOCK_INSUFICIENTE'; sucursalId: string; componenteId: string; itemMenuId: string }
  | { tipo: 'PLATO_SIN_RECETA'; sucursalId: string; itemMenuId: string }
  | { tipo: 'ALERTA_CREADA'; sucursalId: string; alerta: AlertaPanel }
  // CU-09: el gerente confirmó los turnos de la semana.
  | { tipo: 'PLANIFICACION_CONFIRMADA'; sucursalId: string; planificacionId: string }
  // CU-09: el gerente sumó un turno a una planificación ya confirmada.
  | { tipo: 'TURNO_ASIGNADO'; sucursalId: string; planificacionId: string }
  // CU-14: el gerente creó, movió o dio de baja una mesa.
  | { tipo: 'MAPA_EDITADO'; sucursalId: string }
  // El escaneo pasó a EN_REVISION: se avisa solo al empleado que lo hizo.
  | {
      tipo: 'ESCANEO_EN_REVISION';
      restauranteId: string;
      empleadoId: string;
      escaneoId: string;
      platoId: string;
      platoNombre: string;
    };

export type OyenteEventos = (evento: EventoDominio) => void;

export function esEventoReserva(evento: EventoDominio): evento is EventoReserva {
  return evento.tipo.startsWith('RESERVA_');
}

export interface BusEventos {
  publicar(evento: EventoDominio): void;
  suscribir(oyente: OyenteEventos): () => void;
}

export function crearBusEventos(): BusEventos {
  const oyentes = new Set<OyenteEventos>();
  return {
    // Síncrono: un oyente que falla se registra y no afecta a los demás ni a
    // la operación que publicó, que ya está confirmada.
    publicar(evento) {
      for (const oyente of oyentes) {
        try {
          oyente(evento);
        } catch (e) {
          console.error('Error en un oyente de eventos', e);
        }
      }
    },
    suscribir(oyente) {
      oyentes.add(oyente);
      return () => {
        oyentes.delete(oyente);
      };
    },
  };
}

export const busEventos = crearBusEventos();
