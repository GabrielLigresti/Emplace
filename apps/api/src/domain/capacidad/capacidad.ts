import { minutosFin, minutosInicio } from '@pgim/shared';

// Duración de una franja en horas. Si cruza la medianoche (fin <= inicio,
// salvo 00:00, que es 24:00), el fin cae al día siguiente.
export function horasDeFranja(horario: { horaInicio: string; horaFin: string }): number {
  const inicio = minutosInicio(horario.horaInicio);
  let fin = minutosFin(horario.horaFin);
  if (fin <= inicio) fin += 24 * 60;
  return (fin - inicio) / 60;
}

// Ids de los servicios (activos) que se superponen con un turno por horario. Un
// turno ocupa por sus horas, no por el id de su franja: la franja pudo darse de
// baja y reemplazarse por otra en el mismo horario. La usan el contexto de
// planificación (turnos de otras sucursales) y `empleadosLibres` (los propios).
export function franjasQueOcupa(
  turno: { horaInicio: string; horaFin: string },
  horarios: { id: string; horaInicio: string; horaFin: string }[],
): string[] {
  return horarios
    .filter(
      (h) =>
        minutosInicio(h.horaInicio) < minutosFin(turno.horaFin) &&
        minutosInicio(turno.horaInicio) < minutosFin(h.horaFin),
    )
    .map((h) => h.id);
}

// Cubiertos que entran en una franja: suma de capacidades de las mesas activas
// por los bloques de 1 h enteros. La comparten el verificador y CU-19.
export function capacidadDeFranja(capacidadMesas: number[], horas: number): number {
  const total = capacidadMesas.reduce((suma, c) => suma + c, 0);
  return total * Math.floor(horas);
}
