import { z } from 'zod';
import { fechaSchema, paginaSchema, type Pagina, type Referencia } from './comun';

// CU-03, CU-12 y CU-21: reservas de mesa por franja de 1 h.

export const ESTADOS_RESERVA = [
  'PENDIENTE',
  'ACTIVA',
  'FINALIZADA',
  'CANCELADA',
  'VENCIDA',
] as const;
export type EstadoReserva = (typeof ESTADOS_RESERVA)[number];

export const DIAS_ANTICIPACION_RESERVA = 30;
// La reserva se puede activar desde este margen antes del inicio de la franja.
export const MINUTOS_ANTES_ACTIVACION = 30;
// Con el pedido explícito del personal, desde este margen antes del inicio.
export const MINUTOS_ANTES_ACTIVACION_ANTICIPADA = 60;
export const MAX_PERSONAS_RESERVA = 20;

// Sin cuerpo (Express 5 deja req.body indefinido) vale la ventana normal.
export const activarReservaSchema = z.object({ antesDeHora: z.boolean().optional() }).default({});

const personasSchema = z.coerce.number().int().min(1).max(MAX_PERSONAS_RESERVA);

export const consultaFranjasSchema = z.object({ fecha: fechaSchema, personas: personasSchema });
export const consultaMapaSchema = z.object({ inicio: z.iso.datetime(), personas: personasSchema });

export const reservaInputSchema = z.object({
  sucursalId: z.uuid(),
  inicio: z.iso.datetime(),
  personas: z.number().int().min(1).max(MAX_PERSONAS_RESERVA),
  // null: el sistema asigna la mesa (modo automático).
  mesaId: z.uuid().nullable(),
});

export type ReservaInput = z.infer<typeof reservaInputSchema>;

export interface FranjaDisponible {
  inicio: string;
  // "HH:mm" en hora de Argentina.
  hora: string;
  mesasLibres: number;
}

export type EstadoMesaMapa = 'LIBRE' | 'RESERVADA' | 'CHICA';

export interface MesaMapa {
  id: string;
  numero: number;
  capacidad: number;
  posX: number;
  posY: number;
  vertical: boolean;
  estado: EstadoMesaMapa;
}

export interface MapaDeFranja {
  inicio: string;
  mesas: MesaMapa[];
}

export type ModoAsignacion = 'MANUAL' | 'AUTOMATICA';

export interface ReservaComensal {
  id: string;
  restaurante: Referencia;
  sucursal: Referencia;
  mesa: { id: string; numero: number };
  inicio: string;
  cantidadPersonas: number;
  modoAsignacion: ModoAsignacion;
  estado: EstadoReserva;
  limiteLlegada: string;
  cancelable: boolean;
  // Solo CANCELADA: por qué la canceló el restaurante (por ejemplo, el local cierra ese día).
  motivoCancelacion: string | null;
}

const esVigente = (r: { estado: EstadoReserva }) =>
  r.estado === 'PENDIENTE' || r.estado === 'ACTIVA';

// Agrupa las reservas del comensal por restaurante. Las vigentes van de la más
// próxima a la más lejana y las anteriores, de la más reciente a la más vieja.
// Los grupos se ordenan por su vigente más próxima; los que solo tienen
// historial van al final, por su reserva más reciente.
export function agruparReservasPorRestaurante<
  T extends Pick<ReservaComensal, 'restaurante' | 'estado' | 'inicio'>,
>(reservas: T[]) {
  const porRestaurante = new Map<string, T[]>();
  for (const r of reservas) {
    porRestaurante.set(r.restaurante.id, [...(porRestaurante.get(r.restaurante.id) ?? []), r]);
  }
  const porInicio = (a: T, b: T) => a.inicio.localeCompare(b.inicio);
  return [...porRestaurante.values()]
    .map((filas) => ({
      restaurante: filas[0]!.restaurante,
      vigentes: filas.filter(esVigente).sort(porInicio),
      anteriores: filas.filter((r) => !esVigente(r)).sort((a, b) => porInicio(b, a)),
    }))
    .sort((a, b) => {
      const [va, vb] = [a.vigentes[0], b.vigentes[0]];
      if (va && vb) return porInicio(va, vb);
      if (va || vb) return va ? -1 : 1;
      return porInicio(b.anteriores[0]!, a.anteriores[0]!);
    });
}

// Tiempo real (Socket.IO). El comensal recibe los cambios de sus reservas en
// su sala; la sala de la sucursal recibe los cambios de mesas, sin datos
// personales.
export const EVENTOS_SOCKET = {
  seguirSalon: 'salon:seguir',
  dejarSalon: 'salon:dejar',
  cambioSalon: 'salon:cambio',
  cambioReserva: 'reserva:cambio',
  pedidoNuevo: 'pedido:nuevo',
  pedidoCambio: 'pedido:cambio',
  mesaCambio: 'mesa:cambio',
  pagoResultado: 'pago:resultado',
  pagosCambio: 'pagos:cambio',
  alertaNueva: 'alerta:nueva',
  escaneoEnRevision: 'escaneo:revision',
  turnosPublicados: 'turnos:publicados',
  mapaEditado: 'salon:mapa',
} as const;

export interface CambioSalon {
  sucursalId: string;
  inicio: string;
  mesaId: string;
}

// El gerente editó el mapa del salón (alta, cambio o baja de una mesa).
export interface MapaEditado {
  sucursalId: string;
}

export interface CambioReserva {
  id: string;
  estado: EstadoReserva;
  inicio: string;
  sucursal: string; // nombre
  motivoCancelacion: string | null;
  // CANCELADA por el restaurante (staff, día de cierre o cambio de horario):
  // el comensal ve un aviso emergente. Si la canceló él, no.
  porRestaurante: boolean;
}

export const salaSucursal = (id: string) => `sucursal:${id}`;
export const salaComensal = (id: string) => `comensal:${id}`;
// Todo empleado entra a la suya, tenga o no sucursal de trabajo: avisos propios, como el escaneo.
export const salaEmpleado = (id: string) => `empleado:${id}`;
// Solo personal con pedido.ver o stock.registrar: cola de cocina y alertas.
export const salaPersonal = (id: string) => `personal:${id}`;

// CU-12: reservas de hoy en adelante de la sucursal de trabajo, en el panel.
export const consultaReservasPanelSchema = z.object({
  pagina: paginaSchema,
  desde: fechaSchema.optional(),
  hasta: fechaSchema.optional(),
  estado: z.enum(ESTADOS_RESERVA).optional(),
});

export type ConsultaReservasPanel = z.infer<typeof consultaReservasPanelSchema>;

export interface ReservaPanel {
  id: string;
  comensal: { nombre: string; telefono: string | null };
  mesa: { id: string; numero: number };
  inicio: string;
  cantidadPersonas: number;
  estado: EstadoReserva;
  limiteLlegada: string;
  activable: boolean;
  // ACTIVA: se puede cerrar la mesa (CU-18).
  cerrable: boolean;
  // ACTIVA con un pago esperando el resultado de Mercado Pago: no se cierra.
  pagoEnCurso: boolean;
  // PENDIENTE y todavía dentro de la tolerancia: el staff la puede cancelar.
  cancelable: boolean;
  motivoCancelacion: string | null;
  // ISO de la apertura de la cuenta de mesa; null si la reserva nunca se activó.
  llegadaEn: string | null;
}

// Cantidad de reservas por estado en el rango pedido, sin filtrar por estado.
export interface PaginaReservasPanel extends Pagina<ReservaPanel> {
  conteos: Record<EstadoReserva, number>;
}
