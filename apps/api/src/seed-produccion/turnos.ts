// Turnos de personal, planificaciones semanales y alertas de planificación de la seed de
// producción. Reutiliza la asignación y el texto de los faltantes del dominio, así que el
// resultado es el que armaría la app.
import type { FranjaRef } from '@pgim/shared';
import { CONFIGURACION_APERTURA_POR_DEFECTO, minutosInicio } from '@pgim/shared';
import { horasDeFranja } from '../domain/capacidad/capacidad';
import type { HorarioServicioDatos } from '../domain/pronostico/pronostico';
import { servicioDeReserva } from '../domain/pronostico/pronostico';
import {
  asignacionGolosaBalanceada,
  faltantes,
  type DotacionRequerida,
  type EmpleadoAsignable,
  type TurnoAsignado,
} from '../domain/turnos/turnos';
import { momentoLegible } from '../domain/verificadores/verificadores';
import type { Prisma } from '../generated/prisma/client';
import { uuidDesde, type Azar } from './azar';
import type { EmpleadoGenerado } from './personas';
import { fechaAMs, instanteBA, sumarDias } from './reloj';

export const HORAS_SEMANALES_MAX = 48;
// Platos que pide en promedio cada cubierto, para dimensionar la cocina.
const PLATOS_POR_CUBIERTO = 2.5;
const MAX_ALERTAS_POR_MES = 3;
const FRACCION_RESUELTA = 0.9;

// Estado compartido entre las sucursales de un mismo restaurante: un empleado en dos sucursales
// no puede estar en dos turnos a la vez ni pasarse de sus horas de la semana.
export interface UsoEmpleados {
  // empleadoId → intervalos ya tomados, en minutos absolutos. Las franjas son de cada sucursal,
  // así que se compara por horario y no por id de franja.
  ocupado: Map<string, IntervaloOcupado[]>;
  // `${empleadoId}|${lunes}` → horas asignadas esa semana.
  horas: Map<string, number>;
}

export interface IntervaloOcupado {
  inicio: number;
  fin: number;
}

// Minutos absolutos de un servicio; si termina a la medianoche o después, pasa al día siguiente.
function intervaloDe(
  fecha: string,
  h: { horaInicio: string; horaFin: string },
): IntervaloOcupado {
  const inicio = fechaAMs(fecha) / 60_000 + minutosInicio(h.horaInicio);
  const duracion = horasDeFranja(h) * 60;
  return { inicio, fin: inicio + duracion };
}

export function crearUsoEmpleados(): UsoEmpleados {
  return { ocupado: new Map(), horas: new Map() };
}

export interface EntradaTurnos {
  sucursalId: string;
  // Fecha de hoy (AAAA-MM-DD): un faltante de un servicio de hoy en adelante no puede estar resuelto.
  hoy: string;
  // Lunes (AAAA-MM-DD) de cada semana a planificar.
  semanas: string[];
  // Los de esta sucursal; solo se usan los mozos y los cocineros.
  empleados: EmpleadoGenerado[];
  // Clave `AAAA-MM-DD|id de la franja` (ver `cubiertosPorDiaFranja`).
  cubiertosPorDiaFranja: Map<string, number>;
  horarios: HorarioServicioDatos[];
  uso?: UsoEmpleados;
}

export interface SalidaTurnos {
  planificaciones: Prisma.PlanificacionTurnosCreateManyInput[];
  turnos: Prisma.TurnoCreateManyInput[];
  alertas: Prisma.AlertaCreateManyInput[];
}

export function claveDiaFranja(fecha: string, franjaId: string): string {
  return `${fecha}|${franjaId}`;
}

// Cubiertos de cada día y franja de una sucursal, a partir de las filas de reserva de la
// operativa. Las canceladas no cuentan: no ocupan personal.
export function cubiertosPorDiaFranja(
  reservas: readonly {
    sucursalId: string;
    inicio: Date | string;
    cantidadPersonas: number;
    estado?: string;
  }[],
  sucursal: { id: string; horarios: HorarioServicioDatos[] },
): Map<string, number> {
  const mapa = new Map<string, number>();
  for (const r of reservas) {
    if (r.sucursalId !== sucursal.id || r.estado === 'CANCELADA') continue;
    const servicio = servicioDeReserva(new Date(r.inicio), sucursal.horarios);
    if (!servicio) continue;
    const clave = claveDiaFranja(servicio.fecha, servicio.franja.id);
    mapa.set(clave, (mapa.get(clave) ?? 0) + r.cantidadPersonas);
  }
  return mapa;
}

const porId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Redondeo hacia arriba tolerante al punto flotante, como el dominio.
const techo = (n: number): number => Math.ceil(n - 1e-9);

export function generarTurnos(azar: Azar, entrada: EntradaTurnos): SalidaTurnos {
  const { sucursalId, hoy, semanas, cubiertosPorDiaFranja: cubiertos, horarios } = entrada;
  const uso = entrada.uso ?? crearUsoEmpleados();
  const config = CONFIGURACION_APERTURA_POR_DEFECTO;
  const horas = new Map<string, number>(horarios.map((h) => [h.id, horasDeFranja(h)]));

  const asignables = entrada.empleados
    .filter((e) => e.arquetipo === 'MOZO' || e.arquetipo === 'COCINERO')
    .sort((a, b) => porId(a.id, b.id));

  // Cuántas alertas de personal faltante se quieren por mes y en qué semana (la del lunes) cae
  // cada una. No hay alertas de capacidad de mesas: con el volumen de la seed, la demanda nunca
  // supera el salón, así que la app no las generaría.
  const meses = new Map<string, string[]>();
  for (const lunes of semanas) {
    const mes = lunes.slice(0, 7);
    meses.set(mes, [...(meses.get(mes) ?? []), lunes]);
  }
  const inyecciones = new Map<string, number>();
  for (const [, lunes] of meses) {
    const cuantas = azar.ponderado<number>([
      [0, 20],
      [1, 35],
      [2, 30],
      [3, 15],
    ]);
    for (let i = 0; i < cuantas; i++) {
      const semana = azar.elegir(lunes);
      inyecciones.set(semana, (inyecciones.get(semana) ?? 0) + 1);
    }
  }

  const salida: SalidaTurnos = { planificaciones: [], turnos: [], alertas: [] };
  const alertasDelMes = new Map<string, number>();

  for (const lunes of semanas) {
    const planificacionId = uuidDesde(azar);
    // Generada unos días antes y confirmada antes de que empiece la semana (siempre antes del
    // domingo a las 18 h, así queda anterior a `semanaDesde` en cualquier zona).
    const generadaEn = instanteBA(
      sumarDias(lunes, -azar.entero(3, 5)),
      `${String(azar.entero(9, 17)).padStart(2, '0')}:${String(azar.entero(0, 59)).padStart(2, '0')}`,
    );
    const confirmadaEn = instanteBA(
      sumarDias(lunes, -azar.entero(1, 2)),
      `${String(azar.entero(9, 17)).padStart(2, '0')}:${String(azar.entero(0, 59)).padStart(2, '0')}`,
    );
    salida.planificaciones.push({
      id: planificacionId,
      sucursalId,
      semanaDesde: new Date(`${lunes}T00:00:00Z`),
      estado: 'CONFIRMADA',
      generadaEn,
      confirmadaEn,
    });

    // Dotación de la semana, por día y franja con servicio.
    const slots: { fecha: string; franja: FranjaRef; cubiertos: number }[] = [];
    for (let d = 0; d < 7; d++) {
      const fecha = sumarDias(lunes, d);
      for (const h of [...horarios].sort((a, b) => a.orden - b.orden)) {
        const c = cubiertos.get(claveDiaFranja(fecha, h.id));
        if (c && c > 0) {
          slots.push({
            fecha,
            franja: { id: h.id, nombre: h.nombre, orden: h.orden },
            cubiertos: c,
          });
        }
      }
    }
    const dotacion: DotacionRequerida[] = [];
    for (const s of slots) {
      const mozos = techo(s.cubiertos / config.cubiertosPorMozo);
      const capacidadCocinero = config.platosPorCocineroHora * (horas.get(s.franja.id) ?? 0);
      const cocineros =
        capacidadCocinero > 0 ? techo((s.cubiertos * PLATOS_POR_CUBIERTO) / capacidadCocinero) : 0;
      if (mozos > 0)
        dotacion.push({ fecha: s.fecha, franja: s.franja, arquetipo: 'MOZO', cantidad: mozos });
      if (cocineros > 0)
        dotacion.push({
          fecha: s.fecha,
          franja: s.franja,
          arquetipo: 'COCINERO',
          cantidad: cocineros,
        });
    }

    // Franjas propias que se superponen con un turno que el empleado ya tiene en otra sucursal.
    const ocupadasDe = (empleadoId: string): Set<string> => {
      const ocupado = new Set<string>();
      const tomados = uso.ocupado.get(empleadoId) ?? [];
      if (tomados.length === 0) return ocupado;
      for (let d = 0; d < 7; d++) {
        const fecha = sumarDias(lunes, d);
        for (const h of horarios) {
          const propio = intervaloDe(fecha, h);
          if (tomados.some((t) => t.inicio < propio.fin && propio.inicio < t.fin)) {
            ocupado.add(claveDiaFranja(fecha, h.id));
          }
        }
      }
      return ocupado;
    };
    const empleados = asignables.map<EmpleadoAsignable>((e) => ({
      id: e.id,
      nombre: e.nombreCompleto,
      arquetipo: e.arquetipo as 'MOZO' | 'COCINERO',
      horasSemanalesMax: HORAS_SEMANALES_MAX,
      horasYaAsignadas: uso.horas.get(`${e.id}|${lunes}`) ?? 0,
      ocupado: ocupadasDe(e.id),
    }));
    let turnos: TurnoAsignado[] = asignacionGolosaBalanceada.asignar(dotacion, empleados, horas);

    // Alertas de la semana: las inyecciones llevan los picos (las franjas con más cubiertos).
    const picos = [...slots].sort(
      (a, b) =>
        b.cubiertos - a.cubiertos || porId(a.fecha, b.fecha) || a.franja.orden - b.franja.orden,
    );
    const mozoDe = new Set(asignables.filter((e) => e.arquetipo === 'MOZO').map((e) => e.id));
    let siguientePico = 0;
    const mes = lunes.slice(0, 7);
    for (let k = 0; k < (inyecciones.get(lunes) ?? 0); k++) {
      const slot = picos[siguientePico++];
      if (!slot) break;
      // Un mozo que no se pudo cubrir en el pico: se lo saca del turno y `faltantes` lo detecta.
      const idx = turnos.findIndex(
        (t) => t.fecha === slot.fecha && t.franja.id === slot.franja.id && mozoDe.has(t.empleadoId),
      );
      if (idx >= 0) turnos = turnos.filter((_, i) => i !== idx);
    }
    const delaSemana = [
      ...faltantes(dotacion, turnos, empleados).map<Prisma.AlertaCreateManyInput>((a) => ({
        id: uuidDesde(azar),
        sucursalId,
        planificacionId,
        tipo: a.tipo,
        severidad: a.severidad,
        descripcion: a.descripcion,
        fechaServicio: new Date(`${a.fecha}T00:00:00Z`),
        franjaId: a.franja?.id ?? null,
        arquetipo: a.arquetipo,
        cantidad: a.cantidad,
        creadaEn: generadaEn,
        resuelta: false,
      })),
    ];
    for (const a of delaSemana) {
      const usadas = alertasDelMes.get(mes) ?? 0;
      if (usadas >= MAX_ALERTAS_POR_MES) break;
      alertasDelMes.set(mes, usadas + 1);
      const resuelta = azar() < FRACCION_RESUELTA;
      salida.alertas.push({
        ...a,
        creadaEn: new Date(generadaEn.getTime() + azar.entero(1, 30) * 60_000),
        // Un servicio que todavía no ocurrió no puede tener su faltante resuelto.
        resuelta: (a.fechaServicio as Date).toISOString().slice(0, 10) >= hoy ? false : resuelta,
      });
    }

    for (const t of turnos) {
      salida.turnos.push({
        id: uuidDesde(azar),
        planificacionId,
        empleadoId: t.empleadoId,
        sucursalId,
        fecha: new Date(`${t.fecha}T00:00:00Z`),
        franjaId: t.franja.id,
      });
      const franja = horarios.find((h) => h.id === t.franja.id)!;
      const ocupado = uso.ocupado.get(t.empleadoId) ?? [];
      ocupado.push(intervaloDe(t.fecha, franja));
      uso.ocupado.set(t.empleadoId, ocupado);
      const clave = `${t.empleadoId}|${lunes}`;
      uso.horas.set(clave, (uso.horas.get(clave) ?? 0) + (horas.get(t.franja.id) ?? 0));
    }
  }
  return salida;
}
