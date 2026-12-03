import { z } from 'zod';

// Piezas de validación que reutilizan los ABM.

export const idParamSchema = z.object({ id: z.uuid() });

export const nombreSchema = z.string().trim().min(1, 'Ingresá un nombre').max(100);

export interface Referencia {
  id: string;
  nombre: string;
}

// Horas "HH:mm". Un fin de 00:00 se lee como 24:00 (medianoche), así que
// "12:00 a 00:00" es válido y "inicio < fin" alcanza como regla.
const FORMATO_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// Un solo mensaje por hora: vacía o con un formato que no corresponde.
export const horaSchema = z.string().superRefine((hora, ctx) => {
  if (FORMATO_HORA.test(hora)) return;
  ctx.addIssue({
    code: 'custom',
    message: hora === '' ? 'Ingresá la hora' : 'Ingresá una hora válida, por ejemplo 21:30',
  });
});

export const esHoraValida = (hora: string) => horaSchema.safeParse(hora).success;

export function minutosInicio(hora: string): number {
  const [h, m] = hora.split(':').map(Number) as [number, number];
  return h * 60 + m;
}

export function minutosFin(hora: string): number {
  return hora === '00:00' ? 24 * 60 : minutosInicio(hora);
}

// Fechas "AAAA-MM-DD" (columnas date). El día se toma en hora de Argentina,
// como fija la convención del DER.
export const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida: usá el formato AAAA-MM-DD');

const formatoFecha = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Argentina/Buenos_Aires',
});

export function hoyArgentina(ahora: Date = new Date()): string {
  return formatoFecha.format(ahora);
}

// Listados paginados.
export const paginaSchema = z.coerce.number().int().min(1).default(1);

export interface Pagina<T> {
  filas: T[];
  total: number;
  pagina: number;
  porPagina: 25;
}
