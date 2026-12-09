import { z } from 'zod';
import { fechaSchema, type Referencia } from './comun';
import type { MotivoMerma } from './stock';
import type { DiaSemana, FranjaRef } from './sucursal';

// Consulta de métricas (CU-19). Las fechas son AAAA-MM-DD de Argentina.

export const DIAS_PERIODO_MAXIMO = 366;
export const DIAS_PERIODO_PREDETERMINADO = 30;

export const consultaMetricasSchema = z
  .object({
    desde: fechaSchema.optional(),
    hasta: fechaSchema.optional(),
    sucursalId: z.uuid().optional(),
  })
  .superRefine((consulta, ctx) => {
    if (consulta.desde && consulta.hasta) {
      const error = errorDePeriodo(consulta.desde, consulta.hasta);
      if (error) ctx.addIssue({ code: 'custom', message: error, path: ['hasta'] });
    }
  });

export type ConsultaMetricas = z.infer<typeof consultaMetricasSchema>;

const MS_DIA = 86_400_000;

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_DIA);
}

function sumarDiasFecha(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * MS_DIA).toISOString().slice(0, 10);
}

// Mensaje de error del período, o null si es válido.
export function errorDePeriodo(desde: string, hasta: string): string | null {
  if (desde > hasta) return 'La fecha de inicio no puede ser posterior a la de fin';
  if (diasEntre(desde, hasta) + 1 > DIAS_PERIODO_MAXIMO) {
    return `El período no puede superar los ${DIAS_PERIODO_MAXIMO} días`;
  }
  return null;
}

// Sin fechas: los últimos 30 días hasta ayer. `hoy` es la fecha de Argentina.
export function resolverPeriodo(
  consulta: Pick<ConsultaMetricas, 'desde' | 'hasta'>,
  hoy: string,
): { desde: string; hasta: string } {
  const hasta = consulta.hasta ?? sumarDiasFecha(hoy, -1);
  const desde = consulta.desde ?? sumarDiasFecha(hasta, -(DIAS_PERIODO_PREDETERMINADO - 1));
  return { desde, hasta };
}

// Período del mismo largo inmediatamente anterior: de `desde − N` a `desde − 1`.
export function periodoAnterior(desde: string, hasta: string): { desde: string; hasta: string } {
  const dias = diasEntre(desde, hasta) + 1;
  return { desde: sumarDiasFecha(desde, -dias), hasta: sumarDiasFecha(desde, -1) };
}

export interface VentaDia {
  fecha: string;
  monto: number;
}

export interface PlatoVendido {
  itemMenuId: string;
  nombre: string;
  // Categoría del plato en la carta; null si no tiene.
  categoria: Referencia | null;
  unidades: number;
  precioPromedio: number;
  costo: number | null;
  margenUnitario: number | null;
  margenTotal: number | null;
}

export interface ResumenPeriodo {
  ventas: number;
  // Margen de los platos con costo; null si ningún plato vendido tiene costo.
  margen: number | null;
  platosSinCosto: number;
  // Días distintos del período con pagos aprobados.
  diasConVentas: number;
  merma: number;
  ocupacion: {
    porcentaje: number | null;
    porFranja: { franja: FranjaRef; porcentaje: number | null }[];
  };
}

export interface Metricas {
  periodo: { desde: string; hasta: string };
  periodoAnterior: { desde: string; hasta: string };
  // Sucursales que el usuario puede elegir, y cómo se llama el total (null con una sola).
  alcance: {
    sucursales: Referencia[];
    etiquetaTotal: 'Todas las sucursales' | 'Mis sucursales' | null;
  };
  // `anterior` es null si el período anterior no tuvo pagos aprobados.
  resumen: { actual: ResumenPeriodo; anterior: ResumenPeriodo | null };
  ventas: { porDia: VentaDia[]; porDiaAnterior: VentaDia[] };
  // Días de la semana en que cierra la selección: los de la sucursal elegida, o
  // los que cierran todas las del alcance. El período anterior usa los mismos.
  diasCierre: DiaSemana[];
  // Solo sin sucursalId y con 2 o más sucursales en el alcance; si no, null.
  porSucursal:
    | {
        sucursal: Referencia;
        actual: ResumenPeriodo;
        anterior: ResumenPeriodo | null;
        porDia: VentaDia[];
        diasCierre: DiaSemana[];
      }[]
    | null;
  platos: PlatoVendido[];
  merma: { porMotivo: { motivo: MotivoMerma; valor: number }[] };
  proyeccion: {
    total: number;
    semanaDesde: string;
    excluidas: { sucursal: string; semanas: number; minimo: number }[];
    sinPronostico: string[];
  };
}
