import {
  abreEl,
  type AsistenteApertura,
  type ConfiguracionApertura,
  type PlanificacionSemana,
  type ProgresoDatos,
} from '@pgim/shared';
import { busEventos, type BusEventos } from '../../domain/eventos/eventos';
import { horasDeFranja } from '../../domain/capacidad/capacidad';
import {
  pronosticarSemana,
  servicioDeReserva,
  type HistorialVentas,
} from '../../domain/pronostico/pronostico';
import { estadoDePlanificacion } from '../../domain/planificacion/planificacion';
import {
  asignacionGolosaBalanceada,
  calcularDotacion,
  faltantes,
} from '../../domain/turnos/turnos';
import {
  crearVerificadorMesas,
  crearVerificadorStock,
  type Verificador,
} from '../../domain/verificadores/verificadores';
import type { Prisma } from '../../generated/prisma/client';
import { AppError } from '../../lib/errors';
import {
  aperturaRepository,
  type AperturaRepository,
  type TenantSucursal,
} from '../../repositories/apertura.repository';
import {
  planificacionRepository,
  type FasesPlanificacion,
  type PlanificacionRepository,
} from '../../repositories/planificacion.repository';

// Asistente de apertura (CU-09), fachada AsistenteApertura: pronostica la semana
// siguiente de la sucursal de trabajo, corre los verificadores, calcula la
// dotación, asigna los turnos y deja la planificación en borrador hasta que el
// gerente la confirma. `ahora` se inyecta para poder fijar el reloj en los tests.
export function createAperturaService(
  repo: AperturaRepository,
  plan: PlanificacionRepository,
  bus: BusEventos = busEventos,
) {
  async function configuracionDe(
    t: TenantSucursal,
    db?: Prisma.TransactionClient,
  ): Promise<ConfiguracionApertura> {
    const config = await repo.obtenerConfiguracion(t.restauranteId, t.sucursalId, db);
    if (!config) throw new AppError(404, 'La sucursal no tiene configuración de apertura');
    return config;
  }

  // Las dos fases corren dentro del lock del repositorio y con su transacción:
  // no reutilizan la lectura de afuera (pudo cambiar mientras se esperaba el
  // lock). Deja el progreso fresco en `ultimo` para armar la respuesta.
  function fasesDe(t: TenantSucursal, semanaDesde: string, ahora: Date) {
    const ultimo: { progreso?: ProgresoDatos } = {};
    const fases: FasesPlanificacion = {
      async pronosticar(tx) {
        const config = await configuracionDe(t, tx);
        const historial = await repo.historial(t.restauranteId, t.sucursalId, tx);
        const { filas, progreso } = pronosticarSemana(historial, config, ahora);
        ultimo.progreso = progreso;
        return { suficiente: progreso.suficiente, filas };
      },

      async planificar(tx, todos) {
        const config = await configuracionDe(t, tx);
        const ctx = await plan.contexto(t, semanaDesde, tx);
        // Un servicio que la sucursal ya no atiende (se dio de baja) o un día en
        // que ya no abre no se verifica ni pide personal, aunque haya quedado un
        // pronóstico viejo.
        const franjasActivas = new Set(ctx.horarios.map((h) => h.id));
        const pronosticos = todos.filter(
          (p) => franjasActivas.has(p.franja.id) && abreEl(ctx.diasCierre, p.fecha),
        );
        const horasPorFranja = new Map<string, number>(
          ctx.horarios.map((h) => [h.id, horasDeFranja(h)]),
        );

        const reservados = new Map<string, number>();
        for (const r of ctx.reservas) {
          const servicio = servicioDeReserva(r.inicio, ctx.horarios);
          if (!servicio) continue;
          const clave = `${servicio.fecha}|${servicio.franja.id}`;
          reservados.set(clave, (reservados.get(clave) ?? 0) + r.cantidadPersonas);
        }

        const verificadores: Verificador[] = [
          crearVerificadorStock({
            semanaDesde,
            recetas: ctx.recetas,
            existencias: ctx.existencias,
          }),
          crearVerificadorMesas({
            capacidadMesas: ctx.capacidadMesas,
            horasPorFranja,
            reservados,
          }),
        ];
        const alertas = verificadores.flatMap((v) => v.verificar(pronosticos));

        const dotacion = calcularDotacion(pronosticos, config, horasPorFranja, ctx.conReceta);
        const turnos = asignacionGolosaBalanceada.asignar(dotacion, ctx.empleados, horasPorFranja);
        alertas.push(...faltantes(dotacion, turnos, ctx.empleados));
        return { alertas, turnos };
      },
    };
    return { fases, ultimo };
  }

  // Responde con el progreso recalculado dentro del lock, si se llegó a calcular.
  async function responder(
    t: TenantSucursal,
    semanaDesde: string,
    progresoAfuera: ProgresoDatos,
    historial: Pick<HistorialVentas, 'horarios' | 'diasCierre'>,
    fresco?: ProgresoDatos,
    existente?: PlanificacionSemana | null,
  ): Promise<AsistenteApertura> {
    const progreso = fresco ?? progresoAfuera;
    const franjas = [...historial.horarios]
      .sort((a, b) => a.orden - b.orden)
      .map(({ id, nombre, orden }) => ({ id, nombre, orden }));
    const diasCierre = historial.diasCierre;
    if (!progreso.suficiente && !existente)
      return { semanaDesde, progreso, pronosticos: [], planificacion: null, franjas, diasCierre };
    // Si se cerró un día después de generar la semana, lo guardado de ese día no cuenta.
    const abre = <X extends { fecha: string | null }>(x: X) =>
      !x.fecha || abreEl(diasCierre, x.fecha);
    const pronosticos = (
      await repo.pronosticosDeSemana(t.restauranteId, t.sucursalId, semanaDesde)
    ).filter(abre);
    const guardada = existente ?? (await plan.deSemana(t, semanaDesde));
    const planificacion = guardada && {
      ...guardada,
      alertas: guardada.alertas.filter(abre),
      turnos: guardada.turnos.filter(abre),
      dotacion: guardada.dotacion.filter(abre),
    };
    return { semanaDesde, progreso, pronosticos, planificacion, franjas, diasCierre };
  }

  return {
    // Si el historial no alcanza devuelve el progreso sin escribir (E1). Si la
    // semana ya tiene planificación la devuelve sin recalcular; si no, la crea.
    async obtenerAsistente(t: TenantSucursal, ahora: Date): Promise<AsistenteApertura> {
      const config = await configuracionDe(t);
      const historial = await repo.historial(t.restauranteId, t.sucursalId);
      const { semanaDesde, progreso } = pronosticarSemana(historial, config, ahora);

      // Una semana ya planificada se devuelve aunque el historial ya no alcance
      // (los datos de la semana quedaron guardados).
      const existente = await plan.deSemana(t, semanaDesde);
      if (existente) return responder(t, semanaDesde, progreso, historial, undefined, existente);
      if (!progreso.suficiente) return responder(t, semanaDesde, progreso, historial);

      const { fases, ultimo } = fasesDe(t, semanaDesde, ahora);
      await plan.planificar(t, semanaDesde, fases);
      return responder(t, semanaDesde, progreso, historial, ultimo.progreso);
    },

    // Una semana confirmada se rechaza con 409 aunque el historial ya no alcance
    // (y de nuevo dentro del lock). Con historial insuficiente no escribe y
    // responde como el GET: el progreso, o la planificación en borrador si la hay.
    async regenerar(t: TenantSucursal, ahora: Date): Promise<AsistenteApertura> {
      const config = await configuracionDe(t);
      const historial = await repo.historial(t.restauranteId, t.sucursalId);
      const { semanaDesde, progreso } = pronosticarSemana(historial, config, ahora);
      const existente = await plan.deSemana(t, semanaDesde);
      if (existente) estadoDePlanificacion(existente.estado).regenerar();
      if (!progreso.suficiente) {
        return responder(t, semanaDesde, progreso, historial, undefined, existente);
      }

      const { fases, ultimo } = fasesDe(t, semanaDesde, ahora);
      await plan.reemplazarYPlanificar(t, semanaDesde, fases);
      return responder(t, semanaDesde, progreso, historial, ultimo.progreso);
    },

    // El aviso a la sucursal sale apenas se hace el commit, antes de releer la
    // planificación: si el commit falla no se publica, y si falla la relectura
    // el aviso ya salió (la semana quedó confirmada igual).
    async confirmar(t: TenantSucursal, id: string, ahora: Date): Promise<PlanificacionSemana> {
      const semanaDesde = await plan.confirmarSemana(t, id, ahora);
      bus.publicar({
        tipo: 'PLANIFICACION_CONFIRMADA',
        sucursalId: t.sucursalId,
        planificacionId: id,
      });
      return (await plan.deSemana(t, semanaDesde))!;
    },

    obtenerConfiguracion: (t: TenantSucursal) => configuracionDe(t),

    async actualizarConfiguracion(
      t: TenantSucursal,
      config: ConfiguracionApertura,
    ): Promise<ConfiguracionApertura> {
      const guardada = await repo.actualizarConfiguracion(t.restauranteId, t.sucursalId, config);
      if (!guardada) throw new AppError(404, 'La sucursal no tiene configuración de apertura');
      return guardada;
    },
  };
}

export const aperturaService = createAperturaService(aperturaRepository, planificacionRepository);
