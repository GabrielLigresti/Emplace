import { abreEl, type DiaSemana, type VentaDia } from '@pgim/shared';
import { sumarDias } from '../../../lib/formato';

// Un día del período: `monto` es null si no hubo pagos ("sin ventas registradas", no un cero).
// `cerrado` es que la sucursal no abre ese día de la semana y no hubo pagos: no es "sin ventas".
export interface DiaConVenta {
  fecha: string;
  monto: number | null;
  cerrado: boolean;
}

// La API omite los días sin ventas: se completan con null, uno por día del período. Un día con
// pagos nunca es cerrado, aunque su día de la semana figure como de cierre (historial reclasificado).
export function completarDias(
  desde: string,
  hasta: string,
  porDia: VentaDia[],
  diasCierre: readonly DiaSemana[] = [],
): DiaConVenta[] {
  const montos = new Map(porDia.map((d) => [d.fecha, d.monto]));
  const dias: DiaConVenta[] = [];
  for (let fecha = desde; fecha <= hasta; fecha = sumarDias(fecha, 1)) {
    const monto = montos.get(fecha);
    const conVentas = monto !== undefined && monto > 0;
    dias.push({
      fecha,
      monto: conVentas ? monto : null,
      cerrado: !conVentas && !abreEl(diasCierre, fecha),
    });
  }
  return dias;
}

// Cantidad de días de un período, con los dos extremos incluidos.
export function cantidadDias(desde: string, hasta: string): number {
  return (
    Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000) +
    1
  );
}

// Lunes a domingo, como el promedio por día de la semana.
export const DIAS_SEMANA_CORTO = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
export const DIAS_SEMANA = [
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
  'domingo',
];

// Índice 0 = lunes.
export const indiceDiaSemana = (fecha: string) =>
  (new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7;

// "vie 14/11"
export const fechaConDia = (fecha: string) =>
  `${DIAS_SEMANA_CORTO[indiceDiaSemana(fecha)]} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
