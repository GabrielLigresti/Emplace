import { minutosFin, minutosInicio, type EstadoServicio } from '@pgim/shared';
import type { HorarioServicioDatos } from '../pronostico/pronostico';

const MINUTO_MS = 60_000;
const DIA_MINUTOS = 24 * 60;

// Estado de un servicio en `ahora`. Las horas son de Argentina (UTC-3). Si el
// fin no es posterior al inicio, el servicio termina al día siguiente (00:00
// es el fin del día). Justo al inicio ya está en curso; justo al fin, terminó.
export function estadoServicio(
  fecha: string,
  horario: HorarioServicioDatos,
  ahora: Date,
): EstadoServicio {
  const inicioMin = minutosInicio(horario.horaInicio);
  let duracion = minutosFin(horario.horaFin) - inicioMin;
  if (duracion <= 0) duracion += DIA_MINUTOS;
  const inicio = new Date(`${fecha}T00:00:00-03:00`).getTime() + inicioMin * MINUTO_MS;
  const fin = inicio + duracion * MINUTO_MS;
  const t = ahora.getTime();
  if (t >= fin) return 'TERMINADO';
  return t >= inicio ? 'EN_CURSO' : 'POR_VENIR';
}
