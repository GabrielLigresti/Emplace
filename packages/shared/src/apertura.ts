import { z } from 'zod';
import { emailSchema, passwordSchema } from './auth';
import { fechaSchema, nombreSchema } from './comun';
import type { Severidad } from './alerta';
import type { Arquetipo } from './permisos';
import { sucursalRegistroSchema, type DiaSemana, type FranjaRef } from './sucursal';

// Debe coincidir con el enum MetodoPronostico de Prisma.
export const METODOS_PRONOSTICO = [
  'PROMEDIO_MOVIL_PONDERADO',
  'NAIVE_ESTACIONAL',
  'REGRESION_ESTACIONAL',
  'RESERVAS_Y_PATRON',
] as const;
export type MetodoPronostico = (typeof METODOS_PRONOSTICO)[number];

export const ETIQUETA_METODO_PRONOSTICO: Record<MetodoPronostico, string> = {
  PROMEDIO_MOVIL_PONDERADO: 'Promedio de semanas recientes',
  NAIVE_ESTACIONAL: 'Repetición de la misma semana anterior',
  REGRESION_ESTACIONAL: 'Tendencia con patrón semanal',
  RESERVAS_Y_PATRON: 'Reservas e historial',
};

export const CONFIGURACION_APERTURA_POR_DEFECTO = {
  cubiertosPorMozo: 20,
  platosPorCocineroHora: 12,
} as const;

const coeficienteSchema = z.number().gt(0, 'Tiene que ser mayor que 0').max(999);

export const configuracionAperturaSchema = z.object({
  cubiertosPorMozo: coeficienteSchema,
  platosPorCocineroHora: coeficienteSchema,
});

export type ConfiguracionApertura = z.infer<typeof configuracionAperturaSchema>;

// CU-11. El CUIT se guarda sin guiones.
export const cuitSchema = z
  .string()
  .trim()
  .transform((c) => c.replace(/-/g, ''))
  .pipe(z.string().regex(/^\d{11}$/, 'El CUIT tiene que tener 11 dígitos'));

export const registroRestauranteSchema = z.object({
  restaurante: z.object({ nombre: nombreSchema, cuit: cuitSchema }),
  sucursal: sucursalRegistroSchema,
  administrador: z.object({
    nombreCompleto: z.string().trim().min(1, 'Ingresá el nombre').max(120),
    email: emailSchema,
    password: passwordSchema,
  }),
});

export type RegistroRestaurante = z.infer<typeof registroRestauranteSchema>;

export interface DemandaPlato {
  itemMenuId: string;
  nombre: string;
  cantidad: number;
  // Categoría con receta: lo prepara la cocina.
  deCocina: boolean;
}

export interface PronosticoFranja {
  fecha: string; // AAAA-MM-DD
  franja: FranjaRef;
  cubiertosReservados: number;
  cubiertosEstimados: number;
  limiteInferior: number;
  limiteSuperior: number;
  ingresoEstimado: number;
  metodo: MetodoPronostico;
  // Error del total semanal en %; null si todavía no hay historial para medirlo.
  errorSemanal: number | null;
  demanda: DemandaPlato[];
}

// Tipos de alerta que genera el simulador de apertura; coinciden con los
// valores de TipoAlerta de Prisma.
export type TipoAlertaSimulador =
  'FALTANTE_STOCK_PREVISTO' | 'CAPACIDAD_MESAS' | 'FALTANTE_PERSONAL';

// Debe coincidir con el enum EstadoPlanificacion de Prisma.
export type EstadoPlanificacion = 'BORRADOR' | 'CONFIRMADA';

export interface AlertaSimulador {
  tipo: TipoAlertaSimulador;
  severidad: Severidad;
  descripcion: string;
  fecha: string | null; // AAAA-MM-DD
  franja: FranjaRef | null;
  arquetipo: Arquetipo | null;
  cantidad: number | null;
}

export interface TurnoPlanificado {
  fecha: string; // AAAA-MM-DD
  franja: FranjaRef;
  empleadoId: string;
  nombre: string;
  arquetipo: Arquetipo;
}

export interface DotacionFranja {
  fecha: string; // AAAA-MM-DD
  franja: FranjaRef;
  arquetipo: 'MOZO' | 'COCINERO';
  cantidad: number;
}

export interface PlanificacionSemana {
  id: string;
  estado: EstadoPlanificacion;
  semanaDesde: string; // AAAA-MM-DD
  generadaEn: string;
  confirmadaEn: string | null;
  turnos: TurnoPlanificado[];
  alertas: AlertaSimulador[];
  dotacion: DotacionFranja[];
}

// Personal de un puesto en un servicio: los que hacen falta y los ya asignados.
export interface PersonalServicio {
  fecha: string; // AAAA-MM-DD
  franja: FranjaRef;
  arquetipo: 'MOZO' | 'COCINERO';
  necesarios: number;
  asignados: number;
}

export interface AsistenteApertura {
  semanaDesde: string; // AAAA-MM-DD
  // Semanas completas de historial propio de la sucursal.
  semanasHistorial: number;
  // Reservas vigentes de la semana tomadas después de generar la planificación.
  reservasNuevas: number;
  pronosticos: PronosticoFranja[];
  // Servicios activos por orden, y días sin servicio: la grilla los muestra como "Cerrado".
  franjas: FranjaRef[];
  diasCierre: DiaSemana[];
  // Las alertas son las de stock y mesas de hoy, no las guardadas al planificar; lo
  // que falta de personal va en `personal`.
  planificacion: Omit<PlanificacionSemana, 'dotacion'>;
  // Un puesto por servicio con necesarios o asignados mayores que 0. Los
  // necesarios se recalculan en cada consulta: en borrador, con el pronóstico
  // guardado y la configuración de hoy; confirmada, también con las reservas de hoy.
  personal: PersonalServicio[];
}

// Estado de un servicio de la semana en curso respecto de la hora de la consulta.
export type EstadoServicio = 'TERMINADO' | 'EN_CURSO' | 'POR_VENIR';

export interface ServicioEnCurso {
  fecha: string; // AAAA-MM-DD
  franja: FranjaRef;
  estado: EstadoServicio;
  // Cubiertos de reservas FINALIZADA y de reservas vigentes (PENDIENTE o ACTIVA).
  atendidos: number;
  reservados: number;
  // Solo en los servicios por venir.
  estimado: number | null;
  limiteInferior: number | null;
  limiteSuperior: number | null;
  // Lo que se guardó al planificar la semana; null si no hay.
  previsto: number | null;
  // Solo por venir.
  ingresoEstimado: number | null;
  // Solo por venir; [] en los demás.
  demanda: DemandaPlato[];
  // Turnos de la planificación confirmada, en cualquier estado del servicio.
  turnos: { empleadoId: string; nombre: string; arquetipo: 'MOZO' | 'COCINERO' }[];
  // Solo por venir: personal necesario y turnos asignados de la planificación confirmada.
  personal: { arquetipo: 'MOZO' | 'COCINERO'; necesarios: number; asignados: number }[];
}

export interface SemanaEnCurso {
  semanaDesde: string; // AAAA-MM-DD
  franjas: FranjaRef[];
  diasCierre: DiaSemana[];
  servicios: ServicioEnCurso[];
  // La planificación guardada de la semana; null si todavía no hay.
  planificacion: { id: string; estado: EstadoPlanificacion } | null;
  // Avisos de la consulta para los servicios por venir: no se guardan como alertas.
  faltantesStock: { descripcion: string; severidad: Severidad; fecha: string; franja: FranjaRef }[];
}

// Un turno confirmado del empleado, con el horario de su franja en la sucursal.
export interface MiTurno {
  fecha: string; // AAAA-MM-DD
  franja: FranjaRef;
  sucursal: string;
  horaInicio: string; // HH:mm
  horaFin: string; // HH:mm
}

// Quién puede cubrir un puesto de un servicio.
export interface EmpleadoLibre {
  empleadoId: string;
  nombre: string;
  horas: number; // ya asignadas esa semana, en todas las sucursales
  horasMax: number;
  otrosServiciosDelDia: string[]; // nombres de los otros servicios que ya tiene ese día acá
}

export interface CandidatosTurno {
  libres: EmpleadoLibre[];
  ocupados: number; // ya están en ese servicio, o en otra sucursal a esa hora
  sinHoras: number; // no entran en su tope semanal
}

// AAAA-MM-DD que además existe en el calendario: «2026-13-45» no pasa.
const fechaRealSchema = fechaSchema.refine((f) => {
  const d = new Date(`${f}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f;
}, 'Esa fecha no existe');

export const consultaLibresSchema = z.object({
  fecha: fechaRealSchema,
  franjaId: z.uuid(),
  arquetipo: z.enum(['MOZO', 'COCINERO']),
});
export type ConsultaLibres = z.infer<typeof consultaLibresSchema>;

export const asignarTurnoSchema = z.object({
  empleadoId: z.uuid(),
  fecha: fechaRealSchema,
  franjaId: z.uuid(),
  arquetipo: z.enum(['MOZO', 'COCINERO']),
});
export type AsignarTurno = z.infer<typeof asignarTurnoSchema>;
