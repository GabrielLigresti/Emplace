import { z } from 'zod';
import { barrioSchema, type Barrio } from './barrios';
import {
  esHoraValida,
  horaSchema,
  minutosFin,
  minutosInicio,
  nombreSchema,
  type Referencia,
} from './comun';

// Días de la semana; coinciden con el enum DiaSemana de Prisma.
export const DIAS_SEMANA = [
  'LUNES',
  'MARTES',
  'MIERCOLES',
  'JUEVES',
  'VIERNES',
  'SABADO',
  'DOMINGO',
] as const;
export type DiaSemana = (typeof DIAS_SEMANA)[number];

export const NOMBRE_DIA: Record<DiaSemana, string> = {
  LUNES: 'lunes',
  MARTES: 'martes',
  MIERCOLES: 'miércoles',
  JUEVES: 'jueves',
  VIERNES: 'viernes',
  SABADO: 'sábado',
  DOMINGO: 'domingo',
};

export const NOMBRE_DIA_PLURAL: Record<DiaSemana, string> = {
  LUNES: 'lunes',
  MARTES: 'martes',
  MIERCOLES: 'miércoles',
  JUEVES: 'jueves',
  VIERNES: 'viernes',
  SABADO: 'sábados',
  DOMINGO: 'domingos',
};

// Día de la semana de una fecha AAAA-MM-DD (fecha de servicio, sin hora).
export function diaSemanaDe(fecha: string): DiaSemana {
  const domingoCero = new Date(`${fecha}T00:00:00Z`).getUTCDay();
  return DIAS_SEMANA[(domingoCero + 6) % 7]!;
}

export function abreEl(diasCierre: readonly DiaSemana[], fecha: string): boolean {
  return !diasCierre.includes(diaSemanaDe(fecha));
}

// Servicio de una sucursal (desayuno, almuerzo, merienda, cena…). No cruza la
// medianoche: 00:00 como fin vale como el final del día.
export interface FranjaServicio {
  id: string;
  nombre: string;
  horaInicio: string; // HH:mm
  horaFin: string; // HH:mm
  orden: number;
}

// Lo que necesita quien solo muestra el servicio (apertura, turnos, métricas).
export type FranjaRef = Pick<FranjaServicio, 'id' | 'nombre' | 'orden'>;

export const MAX_FRANJAS = 6;

// Los turnos de reserva duran 1 h y empiezan en punto: el servicio necesita al
// menos uno (misma cuenta que iniciosDelDia en la API).
export function tieneTurnoDeReserva(horaInicio: string, horaFin: string): boolean {
  return Math.ceil(minutosInicio(horaInicio) / 60) * 60 + 60 <= minutosFin(horaFin);
}

// Sin id es un servicio nuevo. El orden es el del arreglo. Los que no vienen se
// dan de baja (si se vuelve a cargar uno con el mismo nombre, se reactiva).
export const franjaServicioInputSchema = z
  .object({
    id: z.uuid().optional(),
    nombre: z.string().trim().min(1, 'Ingresá el nombre del servicio').max(40),
    horaInicio: horaSchema,
    horaFin: horaSchema,
  })
  .check((ctx) => {
    const f = ctx.value;
    // Una hora vacía o inválida ya tiene su mensaje: no se suma otro por la misma causa.
    if (!esHoraValida(f.horaInicio) || !esHoraValida(f.horaFin)) return;
    const duracion = minutosFin(f.horaFin) - minutosInicio(f.horaInicio);
    if (duracion >= 24 * 60) {
      ctx.issues.push({
        code: 'custom',
        input: f,
        message: 'Un servicio no puede durar 24 horas',
        path: ['horaFin'],
      });
    } else if (duracion <= 0) {
      ctx.issues.push({
        code: 'custom',
        input: f,
        message: 'La hora de fin tiene que ser posterior a la de inicio',
        path: ['horaFin'],
      });
    } else if (!tieneTurnoDeReserva(f.horaInicio, f.horaFin)) {
      ctx.issues.push({
        code: 'custom',
        input: f,
        message:
          'Cada servicio tiene que cubrir al menos una hora completa, por ejemplo de 12:00 a 13:00',
        path: ['horaFin'],
      });
    }
  });

export type FranjaServicioInput = z.infer<typeof franjaServicioInputSchema>;

const aHora = (minutos: number) =>
  `${String(Math.floor(minutos / 60) % 24).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;

// Primer hueco de al menos una hora completa entre los servicios cargados, para
// proponer el de un servicio nuevo (hasta 4 h). Se busca desde las 6:00 y la
// madrugada queda como último recurso. Sin hueco devuelve horas vacías.
export function primerHuecoLibre(
  franjas: readonly Pick<FranjaServicio, 'horaInicio' | 'horaFin'>[],
): { horaInicio: string; horaFin: string } {
  const ocupados = franjas
    .filter((f) => esHoraValida(f.horaInicio) && esHoraValida(f.horaFin))
    .map((f) => [minutosInicio(f.horaInicio), minutosFin(f.horaFin)] as const)
    .sort((a, b) => a[0] - b[0]);
  for (const comienzo of [6 * 60, 0]) {
    let libreDesde = comienzo;
    for (const [inicio, fin] of [...ocupados, [24 * 60, 24 * 60] as const]) {
      if (fin <= libreDesde) continue;
      const desde = Math.ceil(libreDesde / 60) * 60;
      const hasta = inicio === 24 * 60 ? inicio : Math.floor(inicio / 60) * 60;
      if (hasta - desde >= 60) {
        return { horaInicio: aHora(desde), horaFin: aHora(Math.min(hasta, desde + 4 * 60)) };
      }
      libreDesde = Math.max(libreDesde, fin);
    }
  }
  return { horaInicio: '', horaFin: '' };
}

const claveNombre = (nombre: string) => nombre.trim().toLocaleLowerCase('es');

// Primera hora en que empieza un servicio y última en que termina; null sin servicios.
export function rangoDeServicio(
  franjas: readonly Pick<FranjaServicio, 'horaInicio' | 'horaFin'>[],
): { apertura: string; cierre: string } | null {
  if (franjas.length === 0) return null;
  const apertura = franjas.reduce((a, f) =>
    minutosInicio(f.horaInicio) < minutosInicio(a.horaInicio) ? f : a,
  ).horaInicio;
  const cierre = franjas.reduce((a, f) =>
    minutosFin(f.horaFin) > minutosFin(a.horaFin) ? f : a,
  ).horaFin;
  return { apertura, cierre };
}

const camposSucursal = {
  nombre: nombreSchema,
  direccion: z.string().trim().min(1, 'Ingresá la dirección').max(200),
  barrio: barrioSchema,
  toleranciaNoShowMin: z.number().int().min(0).max(240),
  franjas: z
    .array(franjaServicioInputSchema)
    .min(1, 'Cargá al menos un servicio')
    .max(MAX_FRANJAS, `Podés cargar hasta ${MAX_FRANJAS} servicios`),
  diasCierre: z
    .array(z.enum(DIAS_SEMANA))
    .max(6, 'La sucursal tiene que abrir al menos un día')
    .default([]),
};

type CamposServicio = Pick<z.infer<z.ZodObject<typeof camposSucursal>>, 'franjas' | 'diasCierre'>;

// Reglas cruzadas de los servicios; las comparten el ABM y el registro (CU-11).
function conReglasDeServicio<S extends z.ZodType<CamposServicio>>(esquema: S) {
  return esquema.superRefine((s, ctx) => {
    // Dos servicios con el mismo id pisarían uno al otro al guardar.
    const ids = s.franjas.map((f) => f.id);
    ids.forEach((id, i) => {
      if (id && ids.indexOf(id) !== i) {
        ctx.addIssue({
          code: 'custom',
          message: 'Hay un servicio repetido',
          path: ['franjas', i, 'id'],
        });
      }
    });
    const nombres = s.franjas.map((f) => claveNombre(f.nombre));
    nombres.forEach((n, i) => {
      if (nombres.indexOf(n) !== i) {
        ctx.addIssue({
          code: 'custom',
          message: 'Ya hay un servicio con ese nombre',
          path: ['franjas', i, 'nombre'],
        });
      }
    });
    s.franjas.forEach((f, i) => {
      const otra = s.franjas.findIndex(
        (g, j) =>
          j !== i &&
          minutosInicio(f.horaInicio) < minutosFin(g.horaFin) &&
          minutosInicio(g.horaInicio) < minutosFin(f.horaFin),
      );
      if (otra !== -1) {
        ctx.addIssue({
          code: 'custom',
          message: `Se superpone con ${s.franjas[otra]!.nombre.trim() || 'otro servicio'}`,
          path: ['franjas', i, 'horaInicio'],
        });
      }
    });
    if (new Set(s.diasCierre).size !== s.diasCierre.length) {
      ctx.addIssue({ code: 'custom', message: 'Hay un día repetido', path: ['diasCierre'] });
    }
  });
}

// CU-13.
export const sucursalInputSchema = conReglasDeServicio(
  z.object({
    ...camposSucursal,
    menuActivoId: z.uuid().nullish(),
    activa: z.boolean().optional(),
    // Confirma la cancelación de las reservas de los días que se cierran (o
    // que quedan fuera del horario nuevo); sin esto, la API responde 409.
    cancelarReservas: z.boolean().optional(),
  }),
);

// CU-11: la sucursal inicial no tiene menú activo todavía.
export const sucursalRegistroSchema = conReglasDeServicio(z.object(camposSucursal));

export type SucursalInput = z.infer<typeof sucursalInputSchema>;

export interface Sucursal {
  id: string;
  nombre: string;
  direccion: string;
  barrio: Barrio;
  toleranciaNoShowMin: number;
  activa: boolean;
  franjas: FranjaServicio[]; // activas, por orden
  diasCierre: DiaSemana[];
  // Derivados de las franjas (rangoDeServicio); solo lectura.
  horarioApertura: string | null;
  horarioCierre: string | null;
  menuActivo: Referencia | null;
}

// 409 del PUT de sucursal: reservas que se cancelarían al guardar.
export interface ReservaAfectada {
  id: string;
  inicio: string;
  comensal: string;
  cantidadPersonas: number;
}

export interface ConflictoReservas {
  error: string;
  reservasAfectadas: ReservaAfectada[];
}
