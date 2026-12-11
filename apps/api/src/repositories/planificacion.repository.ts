import { randomUUID } from 'node:crypto';
import {
  abreEl,
  ETIQUETA_UNIDAD,
  minutosFin,
  minutosInicio,
  type AlertaSimulador,
  type Arquetipo,
  type DiaSemana,
  type DotacionFranja,
  type EstadoPlanificacion,
  type FranjaRef,
  type MiTurno,
  type PlanificacionSemana,
  type TurnoPlanificado,
  type UnidadMedida,
} from '@pgim/shared';
import { franjasQueOcupa, horasDeFranja } from '../domain/capacidad/capacidad';
import { sumarDias } from '../domain/franjas/franjas';
import { estadoDePlanificacion } from '../domain/planificacion/planificacion';
import type { FilaPronosticada } from '../domain/pronostico/por-reservas';
import type { HorarioServicioDatos } from '../domain/pronostico/pronostico';
import type { Receta } from '../domain/receta/receta';
import { empleadosLibres, type TurnoPropio } from '../domain/turnos/libres';
import {
  descripcionFaltante,
  type ArquetipoTurno,
  type EmpleadoAsignable,
  type TurnoAsignado,
} from '../domain/turnos/turnos';
import type {
  AlertaNueva,
  ContextoStock,
  PronosticoAVerificar,
} from '../domain/verificadores/verificadores';
import type { Prisma } from '../generated/prisma/client';
import { AppError, esClaveDuplicada } from '../lib/errors';
import { aHora } from '../lib/hora';
import { prisma } from '../lib/prisma';
import { aFecha, deFecha, rangoSemana, type TenantSucursal } from './apertura.repository';
import { bloquearSucursal } from './bloqueo-stock';
import { armarReceta, aRecetaFila, recetaRepository, seleccionReceta } from './receta.repository';

export interface ResultadoPlanificacion {
  alertas: AlertaNueva[];
  turnos: TurnoAsignado[];
}

// La planificación corre en dos fases, las dos con la transacción del lock
// (una sola conexión del pool): `pronosticar` genera las filas nuevas y
// `planificar` verifica y asigna sobre los pronósticos ya guardados, que son los
// que referencian las alertas. El error semanal se calcula una vez y se guarda
// igual en todas las filas.
export interface FasesPlanificacion {
  pronosticar(
    tx: Prisma.TransactionClient,
  ): Promise<{ filas: FilaPronosticada[]; errorSemanal: number | null }>;
  planificar(
    tx: Prisma.TransactionClient,
    pronosticos: PronosticoAVerificar[],
  ): Promise<ResultadoPlanificacion>;
}

// Todo lo que leen los verificadores y la asignación, en pocas consultas.
export interface ContextoPlanificacion {
  horarios: HorarioServicioDatos[];
  diasCierre: DiaSemana[]; // días en que la sucursal no abre
  recetas: Map<string, Receta>; // por itemMenuId, solo platos activos con receta
  existencias: ContextoStock['existencias'];
  conReceta: Set<string>; // ítems cuya categoría exige receta (cuentan para los cocineros)
  capacidadMesas: number[]; // mesas activas
  reservas: { inicio: Date; cantidadPersonas: number }[]; // PENDIENTE y ACTIVA, con margen de un día
  empleados: EmpleadoAsignable[];
}

export interface PlanificacionRepository {
  // Si la semana no tiene planificación (comprobado dentro del lock) guarda los
  // pronósticos que falten, verifica, asigna y crea la planificación en
  // BORRADOR. Devuelve false si ya había planificación.
  planificar(
    tenant: TenantSucursal,
    semanaDesde: string,
    fases: FasesPlanificacion,
  ): Promise<boolean>;
  // Rechaza con 409 si está confirmada. Si no, borra alertas con pronóstico,
  // planificación y pronósticos de la semana, y vuelve a planificar.
  reemplazarYPlanificar(
    tenant: TenantSucursal,
    semanaDesde: string,
    fases: FasesPlanificacion,
  ): Promise<boolean>;
  // 404 si no existe en la sucursal, 409 si ya estaba confirmada.
  confirmar(tenant: TenantSucursal, id: string, ahora: Date): Promise<PlanificacionSemana>;
  // Solo el commit de la confirmación: devuelve la semana confirmada, sin releerla.
  // Permite avisar apenas se confirma, aunque después falle la lectura.
  confirmarSemana(tenant: TenantSucursal, id: string, ahora: Date): Promise<string>;
  deSemana(
    tenant: TenantSucursal,
    semanaDesde: string,
    db?: Prisma.TransactionClient,
  ): Promise<PlanificacionSemana | null>;
  // Los pronósticos guardados de la semana, como los leen los verificadores.
  pronosticosGuardados(
    tenant: TenantSucursal,
    semanaDesde: string,
  ): Promise<PronosticoAVerificar[]>;
  // Suma un turno a la planificación de la semana, en borrador o confirmada, con
  // el lock de la sucursal: 404 si no hay planificación o el servicio no existe,
  // 409 si el puesto ya está cubierto o el empleado ya no está libre. Baja en 1
  // la alerta de faltante de ese puesto (o la borra al llegar a 0); si no hay,
  // no toca alertas. `necesarios` null usa la dotación guardada.
  asignarTurno(
    tenant: TenantSucursal,
    entrada: {
      semanaDesde: string;
      empleadoId: string;
      fecha: string;
      franjaId: string;
      arquetipo: ArquetipoTurno;
      necesarios: number | null;
      // La planificación con la que se calcularon los necesarios: si dentro del lock
      // ya es otra (se regeneró o se confirmó), responde 409.
      esperada?: { id: string; estado: EstadoPlanificacion } | null;
    },
  ): Promise<{ planificacionId: string; publica: boolean }>;
  contexto(
    tenant: TenantSucursal,
    semanaDesde: string,
    db?: Prisma.TransactionClient,
  ): Promise<ContextoPlanificacion>;
  // Turnos de esta sucursal en esa semana con el horario de su franja, activa o
  // no: un servicio dado de baja sigue ocupando las horas de quien lo tenía.
  turnosPropios(
    tenant: TenantSucursal,
    semanaDesde: string,
    db?: Prisma.TransactionClient,
  ): Promise<TurnoPropio[]>;
  // Turnos del empleado de hoy en adelante (`desde`, AAAA-MM-DD), solo de
  // planificaciones confirmadas, con el horario de su franja.
  turnosDe(restauranteId: string, empleadoId: string, desde: string): Promise<MiTurno[]>;
}

const FRANJA_REF = { id: true, nombre: true, orden: true } as const;
const TIMEOUT_TX_MS = 15_000;
const ARQUETIPOS_TURNO: ArquetipoTurno[] = ['MOZO', 'COCINERO'];

async function asegurarSucursal(tx: Prisma.TransactionClient, t: TenantSucursal) {
  const sucursal = await tx.sucursal.findFirst({
    where: { id: t.sucursalId, restauranteId: t.restauranteId },
    select: { id: true },
  });
  if (!sucursal) throw new Error('Sucursal fuera del restaurante');
}

export async function guardarPronosticos(
  tx: Prisma.TransactionClient,
  sucursalId: string,
  filas: FilaPronosticada[],
  errorSemanal: number | null,
) {
  const ids = filas.map(() => randomUUID());
  await tx.pronostico.createMany({
    data: filas.map((f, i) => ({
      id: ids[i]!,
      sucursalId,
      fechaServicio: aFecha(f.fecha),
      franjaId: f.franja.id,
      cubiertosReservados: f.cubiertosReservados,
      cubiertosEstimados: f.cubiertosEstimados,
      cubiertosPersonal: f.cubiertosPersonal,
      desvio: f.desvio.toFixed(4),
      limiteInferior: f.limiteInferior,
      limiteSuperior: f.limiteSuperior,
      ingresoEstimado: f.ingresoEstimado.toFixed(2),
      errorSemanal: errorSemanal === null ? null : errorSemanal.toFixed(2),
      metodo: f.metodo,
    })),
  });
  await tx.demandaItem.createMany({
    data: filas.flatMap((f, i) =>
      f.demanda.map((d) => ({
        pronosticoId: ids[i]!,
        itemMenuId: d.itemMenuId,
        cantidadEstimada: d.cantidad,
      })),
    ),
  });
}

async function leerPronosticos(
  tx: Prisma.TransactionClient,
  { restauranteId, sucursalId }: TenantSucursal,
  semanaDesde: string,
): Promise<PronosticoAVerificar[]> {
  const filas = await tx.pronostico.findMany({
    where: {
      sucursalId,
      sucursal: { restauranteId },
      fechaServicio: rangoSemana(semanaDesde),
    },
    select: {
      id: true,
      fechaServicio: true,
      franja: { select: { id: true, nombre: true, orden: true } },
      cubiertosEstimados: true,
      cubiertosPersonal: true,
      desvio: true,
      demandasItem: { select: { itemMenuId: true, cantidadEstimada: true } },
    },
  });
  return filas
    .map((p) => ({
      id: p.id,
      fecha: deFecha(p.fechaServicio),
      franja: p.franja,
      cubiertosEstimados: p.cubiertosEstimados,
      cubiertosPersonal: p.cubiertosPersonal,
      desvio: Number(p.desvio),
      demanda: p.demandasItem
        .map((d) => ({ itemMenuId: d.itemMenuId, cantidad: d.cantidadEstimada }))
        .sort((a, b) => (a.itemMenuId < b.itemMenuId ? -1 : 1)),
    }))
    .sort(
      (a, b) =>
        (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) || a.franja.orden - b.franja.orden,
    );
}

type Modo = 'planificar' | 'reemplazar';

function ejecutar(
  tenant: TenantSucursal,
  semanaDesde: string,
  fases: FasesPlanificacion,
  modo: Modo,
): Promise<boolean> {
  const { sucursalId } = tenant;
  return prisma.$transaction(
    async (tx) => {
      await bloquearSucursal(tx, 'apertura', sucursalId);
      await asegurarSucursal(tx, tenant);

      // El estado se lee con el lock tomado: otra transacción pudo cambiarlo mientras se esperaba.
      const existente = await tx.planificacionTurnos.findFirst({
        where: { sucursalId, semanaDesde: aFecha(semanaDesde) },
        select: { id: true, estado: true },
      });
      if (modo === 'planificar' && existente) return false;
      if (modo === 'reemplazar' && existente) {
        estadoDePlanificacion(existente.estado).regenerar();
      }

      if (
        modo === 'planificar' &&
        (await tx.pronostico.count({
          where: { sucursalId, fechaServicio: rangoSemana(semanaDesde) },
        })) > 0
      ) {
        // Pronósticos del 6B sin planificación: se conservan.
      } else {
        const { filas, errorSemanal } = await fases.pronosticar(tx);
        if (modo === 'reemplazar') {
          // alerta.pronostico_id no tiene cascada: primero las alertas, después la
          // planificación (cascada de turnos y alertas) y al final los pronósticos.
          await tx.alerta.deleteMany({
            where: {
              sucursalId,
              pronostico: { sucursalId, fechaServicio: rangoSemana(semanaDesde) },
            },
          });
          await tx.planificacionTurnos.deleteMany({
            where: { sucursalId, semanaDesde: aFecha(semanaDesde) },
          });
          await tx.pronostico.deleteMany({
            where: { sucursalId, fechaServicio: rangoSemana(semanaDesde) },
          });
        }
        await guardarPronosticos(tx, sucursalId, filas, errorSemanal);
      }

      const pronosticos = await leerPronosticos(tx, tenant, semanaDesde);
      const { alertas, turnos } = await fases.planificar(tx, pronosticos);

      const planificacion = await tx.planificacionTurnos.create({
        data: { sucursalId, semanaDesde: aFecha(semanaDesde) },
        select: { id: true },
      });
      await tx.turno.createMany({
        data: turnos.map((t) => ({
          planificacionId: planificacion.id,
          empleadoId: t.empleadoId,
          sucursalId,
          fecha: aFecha(t.fecha),
          franjaId: t.franja.id,
        })),
      });
      await tx.alerta.createMany({
        data: alertas.map((a) => ({
          sucursalId,
          planificacionId: planificacion.id,
          pronosticoId: a.pronosticoId,
          existenciaId: a.existenciaId,
          tipo: a.tipo,
          severidad: a.severidad,
          descripcion: a.descripcion,
          fechaServicio: aFecha(a.fecha),
          franjaId: a.franja?.id ?? null,
          arquetipo: a.arquetipo,
          cantidad: a.cantidad,
        })),
      });
      return true;
    },
    { timeout: TIMEOUT_TX_MS },
  );
}

export const planificacionRepository: PlanificacionRepository = {
  planificar: (tenant, semanaDesde, fases) => ejecutar(tenant, semanaDesde, fases, 'planificar'),

  reemplazarYPlanificar: (tenant, semanaDesde, fases) =>
    ejecutar(tenant, semanaDesde, fases, 'reemplazar'),

  pronosticosGuardados: (tenant, semanaDesde) => leerPronosticos(prisma, tenant, semanaDesde),

  async confirmar(tenant, id, ahora) {
    const semanaDesde = await planificacionRepository.confirmarSemana(tenant, id, ahora);
    return (await planificacionRepository.deSemana(tenant, semanaDesde))!;
  },

  async confirmarSemana(tenant, id, ahora) {
    return prisma.$transaction(
      async (tx) => {
        await bloquearSucursal(tx, 'apertura', tenant.sucursalId);
        const plan = await tx.planificacionTurnos.findFirst({
          where: {
            id,
            sucursalId: tenant.sucursalId,
            sucursal: { restauranteId: tenant.restauranteId },
          },
          select: { estado: true, semanaDesde: true },
        });
        if (!plan) throw new AppError(404, 'La planificación no existe');
        const nuevo = estadoDePlanificacion(plan.estado).confirmar();
        const { count } = await tx.planificacionTurnos.updateMany({
          where: { id, sucursalId: tenant.sucursalId, estado: plan.estado },
          data: { estado: nuevo, confirmadaEn: ahora },
        });
        if (count === 0) throw new AppError(409, 'La planificación ya está confirmada');
        return deFecha(plan.semanaDesde);
      },
      { timeout: TIMEOUT_TX_MS },
    );
  },

  async asignarTurno(tenant, e) {
    const { sucursalId } = tenant;
    return prisma.$transaction(
      async (tx) => {
        await bloquearSucursal(tx, 'apertura', sucursalId);
        // Todo se lee con el lock tomado y con la transacción, salvo `necesarios`.
        const guardada = await planificacionRepository.deSemana(tenant, e.semanaDesde, tx);
        if (!guardada) throw new AppError(404, 'La planificación no existe');
        if (
          e.esperada &&
          (e.esperada.id !== guardada.id || e.esperada.estado !== guardada.estado)
        ) {
          throw new AppError(409, 'La semana cambió. Revisala y volvé a intentar.');
        }
        const { publica } = estadoDePlanificacion(guardada.estado).asignarTurno();

        const ctx = await planificacionRepository.contexto(tenant, e.semanaDesde, tx);
        const franja = ctx.horarios.find((h) => h.id === e.franjaId);
        if (!franja || !abreEl(ctx.diasCierre, e.fecha)) {
          throw new AppError(404, 'El servicio no existe en esa fecha');
        }

        const delPuesto =
          (fecha: string, franjaId: string, arquetipo: string) =>
          (t: { fecha: string; franja: FranjaRef; arquetipo: string }) =>
            t.fecha === fecha && t.franja.id === franjaId && t.arquetipo === arquetipo;
        const asignados = guardada.turnos.filter(
          delPuesto(e.fecha, e.franjaId, e.arquetipo),
        ).length;
        const necesarios =
          e.necesarios ??
          guardada.dotacion.find(delPuesto(e.fecha, e.franjaId, e.arquetipo))?.cantidad ??
          0;
        if (asignados >= necesarios) throw new AppError(409, 'Ese puesto ya está cubierto.');

        const { libres } = empleadosLibres({
          empleados: ctx.empleados,
          turnos: await planificacionRepository.turnosPropios(tenant, e.semanaDesde, tx),
          servicio: { fecha: e.fecha, franjaId: e.franjaId },
          arquetipo: e.arquetipo,
          horarios: ctx.horarios,
        });
        if (!libres.some((l) => l.empleadoId === e.empleadoId)) {
          throw new AppError(409, 'Ese empleado ya no está libre.');
        }

        try {
          await tx.turno.create({
            data: {
              planificacionId: guardada.id,
              empleadoId: e.empleadoId,
              sucursalId,
              fecha: aFecha(e.fecha),
              franjaId: e.franjaId,
            },
          });
        } catch (err) {
          // El mismo empleado, fecha y franja ya existe (el lock es por sucursal).
          if (esClaveDuplicada(err)) {
            throw new AppError(409, 'Ese empleado ya no está libre.');
          }
          throw err;
        }

        // `deSemana` calcula la dotación como turnos más faltantes: la alerta baja
        // lo mismo que sube el turno, y sin alerta guardada no hay nada que tocar.
        const alerta = await tx.alerta.findFirst({
          where: {
            sucursalId,
            planificacionId: guardada.id,
            tipo: 'FALTANTE_PERSONAL',
            fechaServicio: aFecha(e.fecha),
            franjaId: e.franjaId,
            arquetipo: e.arquetipo,
          },
          select: { id: true, cantidad: true },
        });
        if (alerta) {
          const faltan = (alerta.cantidad ?? 0) - 1;
          if (faltan <= 0) {
            await tx.alerta.deleteMany({ where: { id: alerta.id, sucursalId } });
          } else {
            await tx.alerta.updateMany({
              where: { id: alerta.id, sucursalId },
              data: {
                cantidad: faltan,
                descripcion: descripcionFaltante(
                  {
                    fecha: e.fecha,
                    franja: { id: franja.id, nombre: franja.nombre, orden: franja.orden },
                    arquetipo: e.arquetipo,
                    cantidad: asignados + (alerta.cantidad ?? 0),
                  },
                  asignados + 1,
                ),
              },
            });
          }
        }
        return { planificacionId: guardada.id, publica };
      },
      { timeout: TIMEOUT_TX_MS },
    );
  },

  async deSemana({ restauranteId, sucursalId }, semanaDesde, db = prisma) {
    const p = await db.planificacionTurnos.findFirst({
      where: { sucursalId, sucursal: { restauranteId }, semanaDesde: aFecha(semanaDesde) },
      include: {
        turnos: {
          orderBy: [{ fecha: 'asc' }, { franja: { orden: 'asc' } }, { empleadoId: 'asc' }],
          include: {
            franja: { select: FRANJA_REF },
            empleado: { select: { nombreCompleto: true, rol: { select: { arquetipo: true } } } },
          },
        },
        alertas: {
          where: { sucursalId },
          include: { franja: { select: FRANJA_REF } },
          orderBy: [
            { fechaServicio: 'asc' },
            { franja: { orden: 'asc' } },
            { tipo: 'asc' },
            { id: 'asc' },
          ],
        },
      },
    });
    if (!p) return null;

    const turnos: TurnoPlanificado[] = p.turnos.map((t) => ({
      fecha: deFecha(t.fecha),
      franja: t.franja,
      empleadoId: t.empleadoId,
      nombre: t.empleado.nombreCompleto,
      arquetipo: t.empleado.rol.arquetipo as Arquetipo,
    }));
    const alertas: AlertaSimulador[] = p.alertas.map((a) => ({
      tipo: a.tipo as AlertaSimulador['tipo'],
      severidad: a.severidad,
      descripcion: a.descripcion,
      fecha: a.fechaServicio ? deFecha(a.fechaServicio) : null,
      franja: a.franja,
      arquetipo: a.arquetipo as Arquetipo | null,
      cantidad: a.cantidad,
    }));

    // La dotación no se guarda: es lo asignado más lo que faltó, así una
    // semana confirmada no cambia si después se toca la configuración.
    const dotacion = new Map<string, DotacionFranja>();
    const sumar = (
      fecha: string,
      franja: FranjaRef,
      arquetipo: Arquetipo | null,
      cantidad: number,
    ) => {
      if (arquetipo !== 'MOZO' && arquetipo !== 'COCINERO') return;
      const clave = `${fecha}|${franja.id}|${arquetipo}`;
      const fila = dotacion.get(clave) ?? { fecha, franja, arquetipo, cantidad: 0 };
      fila.cantidad += cantidad;
      dotacion.set(clave, fila);
    };
    for (const t of turnos) sumar(t.fecha, t.franja, t.arquetipo, 1);
    for (const a of alertas) {
      if (a.tipo === 'FALTANTE_PERSONAL' && a.fecha && a.franja) {
        sumar(a.fecha, a.franja, a.arquetipo, a.cantidad ?? 0);
      }
    }
    const orden = (d: DotacionFranja) =>
      `${d.fecha}|${d.franja.orden}|${d.arquetipo === 'MOZO' ? 0 : 1}`;

    return {
      id: p.id,
      estado: p.estado as EstadoPlanificacion,
      semanaDesde: deFecha(p.semanaDesde),
      generadaEn: p.generadaEn.toISOString(),
      confirmadaEn: p.confirmadaEn?.toISOString() ?? null,
      turnos,
      alertas,
      dotacion: [...dotacion.values()].sort((a, b) => (orden(a) < orden(b) ? -1 : 1)),
    };
  },

  async turnosPropios({ restauranteId, sucursalId }, semanaDesde, db = prisma) {
    const turnos = await db.turno.findMany({
      where: {
        sucursalId,
        sucursal: { restauranteId },
        planificacion: { sucursalId, semanaDesde: aFecha(semanaDesde) },
      },
      select: {
        empleadoId: true,
        fecha: true,
        franja: { select: { ...FRANJA_REF, horaInicio: true, horaFin: true } },
      },
    });
    return turnos.map((t) => ({
      empleadoId: t.empleadoId,
      fecha: deFecha(t.fecha),
      franja: { id: t.franja.id, nombre: t.franja.nombre, orden: t.franja.orden },
      horaInicio: aHora(t.franja.horaInicio),
      horaFin: aHora(t.franja.horaFin),
    }));
  },

  async turnosDe(restauranteId, empleadoId, desde) {
    const turnos = await prisma.turno.findMany({
      where: {
        empleadoId,
        fecha: { gte: aFecha(desde) },
        sucursal: { restauranteId },
        planificacion: { estado: 'CONFIRMADA', sucursal: { restauranteId } },
        empleado: { restauranteId },
      },
      orderBy: [{ fecha: 'asc' }, { franja: { orden: 'asc' } }],
      select: {
        fecha: true,
        franja: { select: { ...FRANJA_REF, horaInicio: true, horaFin: true } },
        sucursal: { select: { nombre: true } },
      },
    });
    return turnos.map((t) => ({
      fecha: deFecha(t.fecha),
      franja: { id: t.franja.id, nombre: t.franja.nombre, orden: t.franja.orden },
      sucursal: t.sucursal.nombre,
      horaInicio: aHora(t.franja.horaInicio),
      horaFin: aHora(t.franja.horaFin),
    }));
  },

  async contexto({ restauranteId, sucursalId }, semanaDesde, db = prisma) {
    // En serie y con la transacción del llamador: una sola conexión.
    const horariosFilas = await db.franjaServicio.findMany({
      where: { sucursalId, activa: true, sucursal: { restauranteId } },
      orderBy: { orden: 'asc' },
    });
    const horarios = horariosFilas.map<HorarioServicioDatos>((h) => ({
      id: h.id,
      nombre: h.nombre,
      orden: h.orden,
      horaInicio: aHora(h.horaInicio),
      horaFin: aHora(h.horaFin),
    }));

    const sucursal = await db.sucursal.findFirst({
      where: { id: sucursalId, restauranteId },
      select: { diasCierre: true },
    });

    const catalogo = await recetaRepository.cargarCatalogo(restauranteId, db);
    const platos = await db.itemMenu.findMany({
      where: { restauranteId, activo: true, receta: { isNot: null } },
      select: { id: true, receta: { select: seleccionReceta } },
    });
    const recetas = new Map<string, Receta>();
    for (const p of platos) {
      if (p.receta) recetas.set(p.id, armarReceta(aRecetaFila(p.receta), catalogo));
    }
    // Reventa: sin receta, consume 1 unidad del insumo por porción (como el menú del comensal).
    const reventa = await db.itemMenu.findMany({
      where: { restauranteId, activo: true, receta: null, insumoId: { not: null } },
      select: { id: true, insumoId: true },
    });
    for (const r of reventa) {
      const componente = catalogo.get(r.insumoId!);
      if (!componente) continue;
      recetas.set(r.id, {
        rendimiento: 1,
        instrucciones: null,
        lineas: [{ componente, cantidad: 1, unidad: componente.unidadBase, porcentajeMerma: 0 }],
      });
    }
    const exigen = await db.itemMenu.findMany({
      where: { restauranteId, categoria: { requiereReceta: true } },
      select: { id: true },
    });

    const existenciasFilas = await db.existencia.findMany({
      where: { sucursalId, sucursal: { restauranteId } },
      select: {
        id: true,
        componenteId: true,
        cantidadActual: true,
        componente: { select: { nombre: true, unidadBase: true } },
      },
    });
    const existencias: ContextoStock['existencias'] = new Map(
      existenciasFilas.map((x) => [
        x.componenteId,
        {
          existenciaId: x.id,
          nombre: x.componente.nombre,
          unidad: ETIQUETA_UNIDAD[x.componente.unidadBase as UnidadMedida],
          cantidad: Number(x.cantidadActual),
        },
      ]),
    );

    const mesas = await db.mesa.findMany({
      where: { sucursalId, sucursal: { restauranteId }, activa: true },
      select: { capacidad: true },
    });

    // Un día de margen a cada lado: las cenas que cruzan la medianoche son del servicio anterior.
    const reservas = await db.reserva.findMany({
      where: {
        sucursalId,
        sucursal: { restauranteId },
        estado: { in: ['PENDIENTE', 'ACTIVA'] },
        inicio: { gte: aFecha(sumarDias(semanaDesde, -1)), lt: aFecha(sumarDias(semanaDesde, 8)) },
      },
      select: { inicio: true, cantidadPersonas: true },
    });

    const empleadosFilas = await db.empleado.findMany({
      where: {
        restauranteId,
        usuario: { activo: true },
        sucursales: { some: { sucursalId } },
        rol: { arquetipo: { in: ARQUETIPOS_TURNO } },
      },
      select: {
        usuarioId: true,
        nombreCompleto: true,
        horasSemanalesMax: true,
        rol: { select: { arquetipo: true } },
      },
      orderBy: { usuarioId: 'asc' },
    });

    // Turnos de la semana en las otras sucursales: ocupan las franjas de esta que se
    // superponen con la suya (las franjas son de cada sucursal) y suman horas.
    // Los de esta sucursal son los de la planificación que se está reemplazando.
    const otros = await db.turno.findMany({
      where: {
        sucursalId: { not: sucursalId },
        sucursal: { restauranteId },
        empleadoId: { in: empleadosFilas.map((e) => e.usuarioId) },
        fecha: rangoSemana(semanaDesde),
      },
      select: {
        empleadoId: true,
        fecha: true,
        franja: { select: { horaInicio: true, horaFin: true } },
      },
    });

    const empleados = empleadosFilas.map<EmpleadoAsignable>((e) => {
      const suyos = otros.filter((t) => t.empleadoId === e.usuarioId);
      const ocupado = new Set<string>();
      let horasYaAsignadas = 0;
      for (const t of suyos) {
        const franja = { horaInicio: aHora(t.franja.horaInicio), horaFin: aHora(t.franja.horaFin) };
        horasYaAsignadas += horasDeFranja(franja);
        for (const id of franjasQueOcupa(franja, horarios))
          ocupado.add(`${deFecha(t.fecha)}|${id}`);
      }
      return {
        id: e.usuarioId,
        nombre: e.nombreCompleto,
        arquetipo: e.rol.arquetipo as ArquetipoTurno,
        horasSemanalesMax: e.horasSemanalesMax,
        horasYaAsignadas,
        ocupado,
      };
    });

    return {
      horarios,
      diasCierre: sucursal?.diasCierre ?? [],
      recetas,
      existencias,
      conReceta: new Set(exigen.map((i) => i.id)),
      capacidadMesas: mesas.map((m) => m.capacidad),
      reservas,
      empleados,
    };
  },
};
