import type { ConfiguracionApertura, FranjaRef } from '@pgim/shared';
import {
  conMayuscula,
  momentoLegible,
  type AlertaNueva,
  type PronosticoAVerificar,
} from '../verificadores/verificadores';

// Dotación requerida por fecha y franja, y asignación de turnos (Strategy).
// Dominio puro: no se guarda la dotación, se recalcula.

export type ArquetipoTurno = 'MOZO' | 'COCINERO';

export interface DotacionRequerida {
  fecha: string;
  franja: FranjaRef;
  arquetipo: ArquetipoTurno;
  cantidad: number;
}

export interface EmpleadoAsignable {
  id: string;
  nombre: string;
  arquetipo: ArquetipoTurno;
  horasSemanalesMax: number;
  horasYaAsignadas: number; // en otras sucursales, esa semana
  ocupado: Set<string>; // `${fecha}|${franja.id}` en otras sucursales
}

export interface TurnoAsignado {
  empleadoId: string;
  fecha: string;
  franja: FranjaRef;
}

export interface EstrategiaAsignacionTurnos {
  asignar(
    dotacion: DotacionRequerida[],
    empleados: EmpleadoAsignable[],
    horas: Map<string, number>, // horas de cada franja, por id
  ): TurnoAsignado[];
}

const EPSILON = 1e-9;
const porId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function calcularDotacion(
  pronosticos: PronosticoAVerificar[],
  config: ConfiguracionApertura,
  horas: Map<string, number>,
  conReceta: Set<string>,
): DotacionRequerida[] {
  const filas: DotacionRequerida[] = [];
  for (const p of pronosticos) {
    if (p.cubiertosEstimados <= 0) continue;
    const mozos = Math.ceil(p.cubiertosPersonal / config.cubiertosPorMozo - EPSILON);
    const escala = p.cubiertosPersonal / p.cubiertosEstimados;
    const platos =
      p.demanda
        .filter((d) => conReceta.has(d.itemMenuId))
        .reduce((suma, d) => suma + d.cantidad, 0) * escala;
    const capacidadCocinero = config.platosPorCocineroHora * (horas.get(p.franja.id) ?? 0);
    const cocineros = capacidadCocinero > 0 ? Math.ceil(platos / capacidadCocinero - EPSILON) : 0;
    if (mozos > 0)
      filas.push({ fecha: p.fecha, franja: p.franja, arquetipo: 'MOZO', cantidad: mozos });
    if (cocineros > 0) {
      filas.push({ fecha: p.fecha, franja: p.franja, arquetipo: 'COCINERO', cantidad: cocineros });
    }
  }
  return filas;
}

export const asignacionGolosaBalanceada: EstrategiaAsignacionTurnos = {
  asignar(dotacion, empleados, horas) {
    // Franjas de mayor a menor dotación total; desempate por fecha y orden de la franja.
    const franjas = new Map<string, { fecha: string; franja: FranjaRef; total: number }>();
    for (const d of dotacion) {
      const clave = `${d.fecha}|${d.franja.id}`;
      const f = franjas.get(clave) ?? { fecha: d.fecha, franja: d.franja, total: 0 };
      f.total += d.cantidad;
      franjas.set(clave, f);
    }
    const orden = [...franjas.values()].sort(
      (a, b) => b.total - a.total || porId(a.fecha, b.fecha) || a.franja.orden - b.franja.orden,
    );

    const acumuladas = new Map<string, number>(); // horas asignadas acá
    const tomados = new Set<string>(); // `${empleado}|${fecha}|${franja}`
    const turnos: TurnoAsignado[] = [];
    const candidatos = [...empleados].sort((a, b) => porId(a.id, b.id));

    for (const f of orden) {
      const duracion = horas.get(f.franja.id) ?? 0;
      for (const arquetipo of ['MOZO', 'COCINERO'] as const) {
        const pedida = dotacion
          .filter(
            (d) => d.fecha === f.fecha && d.franja.id === f.franja.id && d.arquetipo === arquetipo,
          )
          .reduce((suma, d) => suma + d.cantidad, 0);
        const carga = (e: EmpleadoAsignable) => e.horasYaAsignadas + (acumuladas.get(e.id) ?? 0);
        const disponibles = candidatos
          .filter(
            (e) =>
              e.arquetipo === arquetipo &&
              !e.ocupado.has(`${f.fecha}|${f.franja.id}`) &&
              !tomados.has(`${e.id}|${f.fecha}|${f.franja.id}`) &&
              carga(e) + duracion <= e.horasSemanalesMax + EPSILON,
          )
          .sort((a, b) => carga(a) - carga(b) || porId(a.id, b.id));
        for (const e of disponibles.slice(0, pedida)) {
          turnos.push({ empleadoId: e.id, fecha: f.fecha, franja: f.franja });
          tomados.add(`${e.id}|${f.fecha}|${f.franja.id}`);
          acumuladas.set(e.id, (acumuladas.get(e.id) ?? 0) + duracion);
        }
      }
    }
    return turnos;
  },
};

const NOMBRE_ARQUETIPO: Record<ArquetipoTurno, [string, string]> = {
  MOZO: ['mozo', 'mozos'],
  COCINERO: ['cocinero', 'cocineros'],
};

// El texto de la alerta de un puesto con `cubiertos` turnos de los que pide `d`.
export function descripcionFaltante(d: DotacionRequerida, cubiertos: number): string {
  const [singular, plural] = NOMBRE_ARQUETIPO[d.arquetipo];
  const diferencia = d.cantidad - cubiertos;
  return `${conMayuscula(momentoLegible(d.fecha, d.franja))} se necesitan ${d.cantidad} ${d.cantidad === 1 ? singular : plural} y solo se pudo cubrir ${cubiertos}: ${diferencia === 1 ? 'falta 1' : `faltan ${diferencia}`}.`;
}

export function faltantes(
  dotacion: DotacionRequerida[],
  turnos: TurnoAsignado[],
  empleados: EmpleadoAsignable[],
): AlertaNueva[] {
  const arquetipoDe = new Map(empleados.map((e) => [e.id, e.arquetipo]));
  const alertas: AlertaNueva[] = [];
  for (const d of dotacion) {
    const cubiertos = turnos.filter(
      (t) =>
        t.fecha === d.fecha &&
        t.franja.id === d.franja.id &&
        arquetipoDe.get(t.empleadoId) === d.arquetipo,
    ).length;
    const diferencia = d.cantidad - cubiertos;
    if (diferencia <= 0) continue;
    alertas.push({
      tipo: 'FALTANTE_PERSONAL',
      severidad: 'CRITICA',
      descripcion: descripcionFaltante(d, cubiertos),
      pronosticoId: null,
      existenciaId: null,
      fecha: d.fecha,
      franja: d.franja,
      arquetipo: d.arquetipo,
      cantidad: diferencia,
    });
  }
  return alertas;
}
