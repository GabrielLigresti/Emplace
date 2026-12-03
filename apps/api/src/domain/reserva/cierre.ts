import { abreEl, diaSemanaDe, type DiaSemana } from '@pgim/shared';
import { fechaDe, iniciosDelServicio } from '../franjas/franjas';
import { MOTIVO_CAMBIO_DE_HORARIO, MOTIVO_DIA_DE_CIERRE } from './reserva';

interface HorarioDeLaSucursal {
  franjas: readonly { horaInicio: string; horaFin: string }[];
  diasCierre: readonly DiaSemana[];
}

// Motivo con el que se cancela una reserva pendiente al editar la sucursal, o
// null si el cambio no la afecta: cae en un día que se agrega a los de cierre
// (decisión 3) o su inicio dejó de ser uno de los del día con los servicios
// nuevos (P1). Una reserva que ya estaba fuera del horario vigente no se toca.
export function motivoDeCancelacion(
  inicio: Date,
  actual: HorarioDeLaSucursal,
  nuevo: HorarioDeLaSucursal,
): string | null {
  const fecha = fechaDe(inicio);
  const dia = diaSemanaDe(fecha);
  if (nuevo.diasCierre.includes(dia) && !actual.diasCierre.includes(dia)) {
    return MOTIVO_DIA_DE_CIERRE;
  }
  if (!abreEl(nuevo.diasCierre, fecha)) return null;
  const esInicio = (franjas: HorarioDeLaSucursal['franjas'], cierre: readonly DiaSemana[]) =>
    iniciosDelServicio(fecha, franjas, cierre).some((i) => i.getTime() === inicio.getTime());
  const estabaEnHorario = esInicio(actual.franjas, actual.diasCierre);
  return estabaEnHorario && !esInicio(nuevo.franjas, nuevo.diasCierre)
    ? MOTIVO_CAMBIO_DE_HORARIO
    : null;
}
