// Turnos de personal, planificaciones semanales y alertas de planificación de la seed de
// producción. Reutiliza la asignación y el texto de los faltantes del dominio, así que el
// resultado es el que armaría la app.
import type { Franja } from '@pgim/shared';
import { CONFIGURACION_APERTURA_POR_DEFECTO } from '@pgim/shared';
import { capacidadDeFranja, horasDeFranja } from '../domain/capacidad/capacidad';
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
import { instanteBA, sumarDias } from './reloj';

export const HORAS_SEMANALES_MAX = 48;
// Platos que pide en promedio cada cubierto, para dimensionar la cocina.
const PLATOS_POR_CUBIERTO = 2.5;
const MAX_ALERTAS_POR_MES = 3;
const FRACCION_RESUELTA = 0.9;

// Estado compartido entre las sucursales de un mismo restaurante: un empleado en dos sucursales
// no puede estar en dos turnos a la vez ni pasarse de sus horas de la semana.
export interface UsoEmpleados {
  // empleadoId → `${fecha}|${franja}` ya tomados.
  ocupado: Map<string, Set<string>>;
  // `${empleadoId}|${lunes}` → horas asignadas esa semana.
  horas: Map<string, number>;
}

export function crearUsoEmpleados(): UsoEmpleados {
  return { ocupado: new Map(), horas: new Map() };
}

export interface EntradaTurnos {
  sucursalId: string;
  // Lunes (AAAA-MM-DD) de cada semana a planificar.
  semanas: string[];
  // Los de esta sucursal; solo se usan los mozos y los cocineros.
  empleados: EmpleadoGenerado[];
  // Clave `AAAA-MM-DD|FRANJA` (ver `cubiertosPorDiaFranja`).
  cubiertosPorDiaFranja: Map<string, number>;
  horarios: HorarioServicioDatos[];
  capacidadMesas: number[];
  uso?: UsoEmpleados;
}

export interface SalidaTurnos {
  planificaciones: Prisma.PlanificacionTurnosCreateManyInput[];
  turnos: Prisma.TurnoCreateManyInput[];
  alertas: Prisma.AlertaCreateManyInput[];
}

export function claveDiaFranja(fecha: string, franja: Franja): string {
  return `${fecha}|${franja}`;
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
    const clave = claveDiaFranja(servicio.fecha, servicio.franja);
    mapa.set(clave, (mapa.get(clave) ?? 0) + r.cantidadPersonas);
  }
  return mapa;
}

const porId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Redondeo hacia arriba tolerante al punto flotante, como el dominio.
const techo = (n: number): number => Math.ceil(n - 1e-9);

export function generarTurnos(azar: Azar, entrada: EntradaTurnos): SalidaTurnos {
  const {
    sucursalId,
    semanas,
    cubiertosPorDiaFranja: cubiertos,
    horarios,
    capacidadMesas,
  } = entrada;
  const uso = entrada.uso ?? crearUsoEmpleados();
  const config = CONFIGURACION_APERTURA_POR_DEFECTO;
  const horas = new Map<Franja, number>(horarios.map((h) => [h.franja, horasDeFranja(h)]));

  const asignables = entrada.empleados
    .filter((e) => e.arquetipo === 'MOZO' || e.arquetipo === 'COCINERO')
    .sort((a, b) => porId(a.id, b.id));

  // Cuántas alertas se quieren por mes y en qué semana (la del lunes) cae cada una.
  const meses = new Map<string, string[]>();
  for (const lunes of semanas) {
    const mes = lunes.slice(0, 7);
    meses.set(mes, [...(meses.get(mes) ?? []), lunes]);
  }
  const inyecciones = new Map<string, ('FALTANTE' | 'CAPACIDAD')[]>();
  for (const [, lunes] of meses) {
    const cuantas = azar.ponderado<number>([
      [0, 20],
      [1, 35],
      [2, 30],
      [3, 15],
    ]);
    for (let i = 0; i < cuantas; i++) {
      const semana = azar.elegir(lunes);
      const tipo = azar.ponderado<'FALTANTE' | 'CAPACIDAD'>([
        ['FALTANTE', 65],
        ['CAPACIDAD', 35],
      ]);
      inyecciones.set(semana, [...(inyecciones.get(semana) ?? []), tipo]);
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
    const slots: { fecha: string; franja: Franja; cubiertos: number }[] = [];
    for (let d = 0; d < 7; d++) {
      const fecha = sumarDias(lunes, d);
      for (const franja of ['ALMUERZO', 'CENA'] as const) {
        const c = cubiertos.get(claveDiaFranja(fecha, franja));
        if (c && c > 0) slots.push({ fecha, franja, cubiertos: c });
      }
    }
    const dotacion: DotacionRequerida[] = [];
    for (const s of slots) {
      const mozos = techo(s.cubiertos / config.cubiertosPorMozo);
      const capacidadCocinero = config.platosPorCocineroHora * (horas.get(s.franja) ?? 0);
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

    const empleados = asignables.map<EmpleadoAsignable>((e) => ({
      id: e.id,
      nombre: e.nombreCompleto,
      arquetipo: e.arquetipo as 'MOZO' | 'COCINERO',
      horasSemanalesMax: HORAS_SEMANALES_MAX,
      horasYaAsignadas: uso.horas.get(`${e.id}|${lunes}`) ?? 0,
      ocupado: uso.ocupado.get(e.id) ?? new Set(),
    }));
    let turnos: TurnoAsignado[] = asignacionGolosaBalanceada.asignar(dotacion, empleados, horas);

    // Alertas de la semana: las inyecciones llevan los picos (las franjas con más cubiertos).
    const picos = [...slots].sort(
      (a, b) => b.cubiertos - a.cubiertos || porId(a.fecha, b.fecha) || porId(a.franja, b.franja),
    );
    const mozoDe = new Set(asignables.filter((e) => e.arquetipo === 'MOZO').map((e) => e.id));
    const extras: Prisma.AlertaCreateManyInput[] = [];
    let siguientePico = 0;
    const mes = lunes.slice(0, 7);
    for (const tipo of inyecciones.get(lunes) ?? []) {
      const slot = picos[siguientePico++];
      if (!slot) break;
      if (tipo === 'FALTANTE') {
        // Un mozo que no se pudo cubrir en el pico: se lo saca del turno y `faltantes` lo detecta.
        const idx = turnos.findIndex(
          (t) => t.fecha === slot.fecha && t.franja === slot.franja && mozoDe.has(t.empleadoId),
        );
        if (idx >= 0) turnos = turnos.filter((_, i) => i !== idx);
      } else {
        const capacidad = capacidadDeFranja(capacidadMesas, horas.get(slot.franja) ?? 0);
        const exceso = azar.entero(1, 6);
        extras.push({
          id: uuidDesde(azar),
          sucursalId,
          planificacionId,
          tipo: 'CAPACIDAD_MESAS',
          severidad: 'ADVERTENCIA',
          descripcion: `El ${momentoLegible(slot.fecha, slot.franja)} se esperan ${capacidad + exceso} cubiertos y las mesas activas alcanzan para ${capacidad}: ${exceso} quedarían sin lugar.`,
          fechaServicio: new Date(`${slot.fecha}T00:00:00Z`),
          franja: slot.franja,
          cantidad: exceso,
          creadaEn: generadaEn,
          resuelta: false,
        });
      }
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
        franja: a.franja,
        arquetipo: a.arquetipo,
        cantidad: a.cantidad,
        creadaEn: generadaEn,
        resuelta: false,
      })),
      ...extras,
    ];
    for (const a of delaSemana) {
      const usadas = alertasDelMes.get(mes) ?? 0;
      if (usadas >= MAX_ALERTAS_POR_MES) break;
      alertasDelMes.set(mes, usadas + 1);
      salida.alertas.push({
        ...a,
        creadaEn: new Date(generadaEn.getTime() + azar.entero(1, 30) * 60_000),
        resuelta: azar() < FRACCION_RESUELTA,
      });
    }

    for (const t of turnos) {
      salida.turnos.push({
        id: uuidDesde(azar),
        planificacionId,
        empleadoId: t.empleadoId,
        sucursalId,
        fecha: new Date(`${t.fecha}T00:00:00Z`),
        franja: t.franja,
      });
      const ocupado = uso.ocupado.get(t.empleadoId) ?? new Set<string>();
      ocupado.add(claveDiaFranja(t.fecha, t.franja));
      uso.ocupado.set(t.empleadoId, ocupado);
      const clave = `${t.empleadoId}|${lunes}`;
      uso.horas.set(clave, (uso.horas.get(clave) ?? 0) + (horas.get(t.franja) ?? 0));
    }
  }
  return salida;
}
