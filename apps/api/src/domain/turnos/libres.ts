import type { CandidatosTurno, EmpleadoLibre, FranjaRef } from '@pgim/shared';
import type { ArquetipoTurno, EmpleadoAsignable } from './turnos';

const EPSILON = 1e-9;

// Quién puede tomar un puesto de un servicio. Dominio puro: sirve igual para
// listar y para revalidar dentro de una transacción. `horasYaAsignadas` y
// `ocupado` del empleado cubren solo otras sucursales; los turnos de esta
// sucursal llegan aparte, en `turnos`.
export function empleadosLibres(e: {
  empleados: EmpleadoAsignable[];
  turnos: { empleadoId: string; fecha: string; franja: FranjaRef }[]; // de esta sucursal, esa semana
  servicio: { fecha: string; franjaId: string };
  arquetipo: ArquetipoTurno;
  horas: Map<string, number>; // por franja
}): CandidatosTurno {
  const duracion = e.horas.get(e.servicio.franjaId) ?? 0;
  const libres: EmpleadoLibre[] = [];
  let ocupados = 0;
  let sinHoras = 0;

  for (const emp of e.empleados) {
    if (emp.arquetipo !== e.arquetipo) continue;
    const suyos = e.turnos.filter((t) => t.empleadoId === emp.id);
    const yaEnServicio = suyos.some(
      (t) => t.fecha === e.servicio.fecha && t.franja.id === e.servicio.franjaId,
    );
    if (yaEnServicio || emp.ocupado.has(`${e.servicio.fecha}|${e.servicio.franjaId}`)) {
      ocupados += 1;
      continue;
    }
    const horas =
      emp.horasYaAsignadas + suyos.reduce((suma, t) => suma + (e.horas.get(t.franja.id) ?? 0), 0);
    if (horas + duracion > emp.horasSemanalesMax + EPSILON) {
      sinHoras += 1;
      continue;
    }
    libres.push({
      empleadoId: emp.id,
      nombre: emp.nombre,
      horas,
      horasMax: emp.horasSemanalesMax,
      otrosServiciosDelDia: suyos
        .filter((t) => t.fecha === e.servicio.fecha)
        .sort((a, b) => a.franja.orden - b.franja.orden)
        .map((t) => t.franja.nombre),
    });
  }

  libres.sort((a, b) => a.horas - b.horas || a.nombre.localeCompare(b.nombre));
  return { libres, ocupados, sinHoras };
}
