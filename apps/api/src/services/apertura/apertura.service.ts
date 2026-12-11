import {
  abreEl,
  type AlertaSimulador,
  type AsignarTurno,
  type AsistenteApertura,
  type CandidatosTurno,
  type ConfiguracionApertura,
  type ConsultaLibres,
  type DemandaPlato,
  type FranjaRef,
  type PersonalServicio,
  type PlanificacionSemana,
  type PronosticoFranja,
  type SemanaEnCurso,
  type ServicioEnCurso,
} from '@pgim/shared';
import { busEventos, type BusEventos } from '../../domain/eventos/eventos';
import { horasDeFranja } from '../../domain/capacidad/capacidad';
import { errorSemanal } from '../../domain/pronostico/error-semanal';
import {
  pronosticarPorReservas,
  semanasHistorial,
  type ContextoPronostico,
  type FilaPronosticada,
} from '../../domain/pronostico/por-reservas';
import {
  lunesDeSemana,
  semanaSiguiente,
  type ItemPronostico,
  servicioDeReserva,
} from '../../domain/pronostico/pronostico';
import { fechaDe, sumarDias } from '../../domain/franjas/franjas';
import { estadoServicio } from '../../domain/semana-en-curso/semana-en-curso';
import { estadoDePlanificacion } from '../../domain/planificacion/planificacion';
import { empleadosLibres } from '../../domain/turnos/libres';
import {
  asignacionGolosaBalanceada,
  calcularDotacion,
  faltantes,
  type DotacionRequerida,
} from '../../domain/turnos/turnos';
import {
  crearVerificadorMesas,
  crearVerificadorStock,
  type AlertaNueva,
  type PronosticoAVerificar,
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
  type ContextoPlanificacion,
  type FasesPlanificacion,
  type PlanificacionRepository,
} from '../../repositories/planificacion.repository';

// Dotación de las filas pronosticadas, con las horas de cada servicio y los
// platos de cocina de la planificación.
function dotacionDe(
  filas: Omit<PronosticoAVerificar, 'id'>[],
  config: ConfiguracionApertura,
  ctx: ContextoPlanificacion,
): DotacionRequerida[] {
  const horasPorFranja = new Map<string, number>(ctx.horarios.map((h) => [h.id, horasDeFranja(h)]));
  const aVerificar = filas.map((f) => ({ ...f, id: `${f.fecha}|${f.franja.id}` }));
  return calcularDotacion(aVerificar, config, horasPorFranja, ctx.conReceta);
}

// Faltantes de stock y de mesas de la semana con las existencias, las mesas y las
// reservas del contexto. Los usan la planificación y cada consulta del asistente.
function alertasDeStockYMesas(
  pronosticos: PronosticoAVerificar[],
  ctx: ContextoPlanificacion,
  semanaDesde: string,
): AlertaNueva[] {
  const reservados = new Map<string, number>();
  for (const r of ctx.reservas) {
    const servicio = servicioDeReserva(r.inicio, ctx.horarios);
    if (!servicio) continue;
    const clave = `${servicio.fecha}|${servicio.franja.id}`;
    reservados.set(clave, (reservados.get(clave) ?? 0) + r.cantidadPersonas);
  }
  const verificadores: Verificador[] = [
    crearVerificadorStock({ semanaDesde, recetas: ctx.recetas, existencias: ctx.existencias }),
    crearVerificadorMesas({
      capacidadMesas: ctx.capacidadMesas,
      horasPorFranja: new Map(ctx.horarios.map((h) => [h.id, horasDeFranja(h)])),
      reservados,
    }),
  ];
  return verificadores.flatMap((v) => v.verificar(pronosticos));
}

// Pronósticos guardados que siguen valiendo: un servicio que la sucursal ya no
// atiende o un día en que ya no abre no se verifica ni pide personal.
function vigentes(
  pronosticos: PronosticoAVerificar[],
  ctx: ContextoPlanificacion,
): PronosticoAVerificar[] {
  const activas = new Set(ctx.horarios.map((h) => h.id));
  return pronosticos.filter((p) => activas.has(p.franja.id) && abreEl(ctx.diasCierre, p.fecha));
}

// Pronóstico, estados y dotación de una semana recalculados con las reservas de
// hoy, sin guardar nada. Es la única fuente del personal necesario: el pronóstico
// reparte los platos entre todas las fechas que recibe, así que la pantalla y la
// asignación de un turno tienen que pasarle siempre las mismas. La semana siguiente
// va entera; en la semana en curso solo cuentan los servicios por venir.
function pronosticarSemana(
  contexto: ContextoPronostico,
  ctx: ContextoPlanificacion,
  config: ConfiguracionApertura,
  semanaDesde: string,
  ahora: Date,
) {
  const enCurso = semanaDesde === lunesDeSemana(ahora);
  if (!enCurso) {
    const { fechas } = semanaSiguiente(ahora, contexto.diasCierre);
    const filas = pronosticarPorReservas(contexto, fechas, ahora);
    return {
      filas,
      dotacion: dotacionDe(filas, config, ctx),
      fechasAbiertas: fechas,
      estados: null,
    };
  }
  const horarios = [...contexto.horarios].sort((a, b) => a.orden - b.orden);
  const fechasAbiertas = Array.from({ length: 7 }, (_, i) => sumarDias(semanaDesde, i)).filter(
    (f) => abreEl(contexto.diasCierre, f),
  );
  const estados = new Map<string, ReturnType<typeof estadoServicio>>();
  for (const fecha of fechasAbiertas)
    for (const h of horarios) estados.set(`${fecha}|${h.id}`, estadoServicio(fecha, h, ahora));
  // Solo los servicios por venir piden stock y personal.
  const fechasPorVenir = fechasAbiertas.filter((f) =>
    horarios.some((h) => estados.get(`${f}|${h.id}`) === 'POR_VENIR'),
  );
  const filas = pronosticarPorReservas(contexto, fechasPorVenir, ahora).filter(
    (f) => estados.get(`${f.fecha}|${f.franja.id}`) === 'POR_VENIR',
  );
  return { filas, dotacion: dotacionDe(filas, config, ctx), fechasAbiertas, estados };
}

// Los platos de una fila pronosticada, con nombre y si los hace la cocina.
function platosDe(demanda: FilaPronosticada['demanda'], items: ItemPronostico[]): DemandaPlato[] {
  const porId = new Map(items.map((i) => [i.id, i]));
  return demanda
    .flatMap((d) => {
      const item = porId.get(d.itemMenuId);
      return item
        ? [
            {
              itemMenuId: d.itemMenuId,
              nombre: item.nombre,
              cantidad: d.cantidad,
              deCocina: item.deCocina,
            },
          ]
        : [];
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre) || (a.itemMenuId < b.itemMenuId ? -1 : 1));
}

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
  // lock). Deja el contexto fresco en `ultimo` para armar la respuesta.
  function fasesDe(t: TenantSucursal, semanaDesde: string, ahora: Date) {
    const ultimo: { contexto?: ContextoPronostico } = {};
    const fases: FasesPlanificacion = {
      async pronosticar(tx) {
        const contexto = await repo.contextoPronostico(t.restauranteId, t.sucursalId, ahora, tx);
        ultimo.contexto = contexto;
        const { fechas } = semanaSiguiente(ahora, contexto.diasCierre);
        return {
          filas: pronosticarPorReservas(contexto, fechas, ahora),
          errorSemanal: errorSemanal(contexto, ahora),
        };
      },

      async planificar(tx, todos) {
        const config = await configuracionDe(t, tx);
        const ctx = await plan.contexto(t, semanaDesde, tx);
        const pronosticos = vigentes(todos, ctx);
        const horasPorFranja = new Map<string, number>(
          ctx.horarios.map((h) => [h.id, horasDeFranja(h)]),
        );

        const alertas = alertasDeStockYMesas(pronosticos, ctx, semanaDesde);

        const dotacion = calcularDotacion(pronosticos, config, horasPorFranja, ctx.conReceta);
        const turnos = asignacionGolosaBalanceada.asignar(dotacion, ctx.empleados, horasPorFranja);
        alertas.push(...faltantes(dotacion, turnos, ctx.empleados));
        return { alertas, turnos };
      },
    };
    return { fases, ultimo };
  }

  // Arma la respuesta con la planificación ya guardada. El contexto que se
  // recalculó dentro del lock, si lo hubo, manda sobre el de afuera.
  async function responder(
    t: TenantSucursal,
    semanaDesde: string,
    ahora: Date,
    contextoAfuera: ContextoPronostico,
    fresco?: ContextoPronostico,
    existente?: PlanificacionSemana | null,
  ): Promise<AsistenteApertura> {
    const contexto = fresco ?? contextoAfuera;
    const franjas = [...contexto.horarios]
      .sort((a, b) => a.orden - b.orden)
      .map(({ id, nombre, orden }) => ({ id, nombre, orden }));
    const diasCierre = contexto.diasCierre;
    // Si se cerró un día o se dio de baja un servicio después de generar la semana,
    // lo guardado de ese día o servicio no cuenta. Lo sin fecha o sin franja se conserva.
    const franjasActivas = new Set(contexto.horarios.map((h) => h.id));
    const abre = <X extends { fecha: string | null; franja?: { id: string } | null }>(x: X) =>
      (!x.fecha || abreEl(diasCierre, x.fecha)) && (!x.franja || franjasActivas.has(x.franja.id));
    const guardada = existente ?? (await plan.deSemana(t, semanaDesde));
    if (!guardada) throw new AppError(500, 'No se pudo generar la planificación de la semana');
    const planificacion = {
      ...guardada,
      turnos: guardada.turnos.filter(abre),
      dotacion: guardada.dotacion.filter(abre),
    };
    const asignadosDe = (fecha: string, franjaId: string, arquetipo: string) =>
      planificacion.turnos.filter(
        (x) => x.fecha === fecha && x.franja.id === franjaId && x.arquetipo === arquetipo,
      ).length;

    let pronosticos: PronosticoFranja[];
    let dotacion: DotacionRequerida[];
    let aVerificar: PronosticoAVerificar[];
    const config = await configuracionDe(t);
    const ctx = await plan.contexto(t, semanaDesde);
    if (guardada.estado === 'CONFIRMADA') {
      // La semana ya está confirmada: nada se guarda, pero el personal y los
      // cubiertos se recalculan con las reservas de hoy.
      const recalculado = pronosticarSemana(contexto, ctx, config, semanaDesde, ahora);
      const filas = recalculado.filas;
      dotacion = recalculado.dotacion;
      aVerificar = filas.map((f) => ({ ...f, id: `${f.fecha}|${f.franja.id}` }));
      const error = errorSemanal(contexto, ahora);
      pronosticos = filas.map((f) => ({
        fecha: f.fecha,
        franja: f.franja,
        cubiertosReservados: f.cubiertosReservados,
        cubiertosEstimados: f.cubiertosEstimados,
        limiteInferior: f.limiteInferior,
        limiteSuperior: f.limiteSuperior,
        ingresoEstimado: f.ingresoEstimado,
        metodo: f.metodo,
        errorSemanal: error,
        demanda: platosDe(f.demanda, contexto.items),
      }));
    } else {
      // En borrador el pronóstico es el guardado (se actualiza al regenerar), pero lo
      // que falta se calcula con la configuración, el stock y las mesas de hoy.
      aVerificar = vigentes(await plan.pronosticosGuardados(t, semanaDesde), ctx);
      dotacion = dotacionDe(aVerificar, config, ctx);
      pronosticos = (
        await repo.pronosticosDeSemana(t.restauranteId, t.sucursalId, semanaDesde)
      ).filter(abre);
    }

    // El stock y las mesas se verifican en cada consulta; de las alertas guardadas
    // solo quedan las de personal.
    const alertas: AlertaSimulador[] = [
      ...guardada.alertas.filter((a) => a.tipo === 'FALTANTE_PERSONAL' && abre(a)),
      ...alertasDeStockYMesas(aVerificar, ctx, semanaDesde).map(
        ({ tipo, severidad, descripcion, fecha, franja, arquetipo, cantidad }) => ({
          tipo,
          severidad,
          descripcion,
          fecha,
          franja,
          arquetipo,
          cantidad,
        }),
      ),
    ];

    // Un puesto por servicio, con lo que hace falta o lo ya asignado.
    const puestos = new Map<string, PersonalServicio>();
    const puesto = (fecha: string, franja: FranjaRef, arquetipo: 'MOZO' | 'COCINERO') => {
      const k = `${fecha}|${franja.id}|${arquetipo}`;
      let p = puestos.get(k);
      if (!p) {
        p = {
          fecha,
          franja,
          arquetipo,
          necesarios: 0,
          asignados: asignadosDe(fecha, franja.id, arquetipo),
        };
        puestos.set(k, p);
      }
      return p;
    };
    for (const d of dotacion) puesto(d.fecha, d.franja, d.arquetipo).necesarios = d.cantidad;
    for (const x of planificacion.turnos)
      if (x.arquetipo === 'MOZO' || x.arquetipo === 'COCINERO')
        puesto(x.fecha, x.franja, x.arquetipo);
    const personal = [...puestos.values()]
      .filter((p) => p.necesarios > 0 || p.asignados > 0)
      .sort(
        (a, b) =>
          a.fecha.localeCompare(b.fecha) ||
          a.franja.orden - b.franja.orden ||
          a.arquetipo.localeCompare(b.arquetipo),
      );
    const reservasNuevas = await repo.contarReservasNuevas(
      t,
      semanaDesde,
      new Date(guardada.generadaEn),
    );
    return {
      semanaDesde,
      semanasHistorial: semanasHistorial(contexto, ahora),
      reservasNuevas,
      pronosticos,
      planificacion: { ...planificacion, alertas },
      personal,
      franjas,
      diasCierre,
    };
  }

  // Semana de lunes a domingo en la que cae `ahora`, calculada al pedirla. No
  // guarda nada: ni pronósticos, ni planificación, ni alertas.
  async function semanaEnCurso(t: TenantSucursal, ahora: Date): Promise<SemanaEnCurso> {
    const config = await configuracionDe(t);
    const semanaDesde = lunesDeSemana(ahora);
    const contexto = await repo.contextoPronostico(t.restauranteId, t.sucursalId, ahora);
    const ctx = await plan.contexto(t, semanaDesde);
    const guardada = await plan.deSemana(t, semanaDesde);
    const previstos = await repo.pronosticosDeSemana(t.restauranteId, t.sucursalId, semanaDesde);

    const franjas = [...contexto.horarios]
      .sort((a, b) => a.orden - b.orden)
      .map(({ id, nombre, orden }) => ({ id, nombre, orden }));
    const horarios = [...contexto.horarios].sort((a, b) => a.orden - b.orden);
    const clave = (fecha: string, franjaId: string) => `${fecha}|${franjaId}`;

    // Cubiertos por servicio. Una reserva de un servicio dado de baja o de un
    // día cerrado no tiene servicio en la grilla y no suma.
    const atendidos = new Map<string, number>();
    const reservados = new Map<string, number>();
    for (const r of contexto.reservas) {
      const destino =
        r.estado === 'FINALIZADA'
          ? atendidos
          : r.estado === 'PENDIENTE' || r.estado === 'ACTIVA'
            ? reservados
            : null;
      const servicio = destino && servicioDeReserva(r.inicio, horarios);
      if (!destino || !servicio) continue;
      const k = clave(servicio.fecha, servicio.franja.id);
      destino.set(k, (destino.get(k) ?? 0) + r.cantidadPersonas);
    }

    const { filas, dotacion, fechasAbiertas, estados } = pronosticarSemana(
      contexto,
      ctx,
      config,
      semanaDesde,
      ahora,
    );
    if (!estados) throw new Error('La semana en curso siempre tiene estados');

    const aVerificar = filas.map((f) => ({ ...f, id: clave(f.fecha, f.franja.id) }));
    // `semanaDesde` es hoy: con eso el verificador decide la severidad.
    const faltantesStock = crearVerificadorStock({
      semanaDesde: fechaDe(ahora),
      recetas: ctx.recetas,
      existencias: ctx.existencias,
    })
      .verificar(aVerificar)
      .map(({ descripcion, severidad, fecha, franja }) => ({
        descripcion,
        severidad,
        fecha,
        franja,
      }));
    // Los turnos en borrador no le llegan al personal: solo cuenta lo confirmado.
    const turnos = guardada?.estado === 'CONFIRMADA' ? guardada.turnos : [];
    const asignadosDe = (fecha: string, franjaId: string, arquetipo: string) =>
      turnos.filter(
        (x) => x.fecha === fecha && x.franja.id === franjaId && x.arquetipo === arquetipo,
      ).length;
    const filaDe = new Map(filas.map((f) => [clave(f.fecha, f.franja.id), f]));
    const previstoDe = new Map(previstos.map((p) => [clave(p.fecha, p.franja.id), p]));

    const servicios = fechasAbiertas.flatMap((fecha) =>
      horarios.map<ServicioEnCurso>((h) => {
        const k = clave(fecha, h.id);
        const estado = estados.get(k)!;
        const fila = estado === 'POR_VENIR' ? filaDe.get(k) : undefined;
        return {
          fecha,
          franja: { id: h.id, nombre: h.nombre, orden: h.orden },
          estado,
          atendidos: atendidos.get(k) ?? 0,
          reservados: reservados.get(k) ?? 0,
          estimado: fila?.cubiertosEstimados ?? null,
          limiteInferior: fila?.limiteInferior ?? null,
          limiteSuperior: fila?.limiteSuperior ?? null,
          previsto: previstoDe.get(k)?.cubiertosEstimados ?? null,
          ingresoEstimado: fila?.ingresoEstimado ?? null,
          demanda: fila ? platosDe(fila.demanda, contexto.items) : [],
          turnos: turnos
            .filter((x) => x.fecha === fecha && x.franja.id === h.id)
            .flatMap((x) =>
              x.arquetipo === 'MOZO' || x.arquetipo === 'COCINERO'
                ? [{ empleadoId: x.empleadoId, nombre: x.nombre, arquetipo: x.arquetipo }]
                : [],
            ),
          personal:
            estado === 'POR_VENIR'
              ? (['MOZO', 'COCINERO'] as const).map((arquetipo) => ({
                  arquetipo,
                  necesarios:
                    dotacion.find(
                      (d) => d.fecha === fecha && d.franja.id === h.id && d.arquetipo === arquetipo,
                    )?.cantidad ?? 0,
                  asignados: asignadosDe(fecha, h.id, arquetipo),
                }))
              : [],
        };
      }),
    );
    return {
      semanaDesde,
      franjas,
      diasCierre: contexto.diasCierre,
      servicios,
      planificacion: guardada ? { id: guardada.id, estado: guardada.estado } : null,
      faltantesStock,
    };
  }

  // Quién puede tomar un puesto de un servicio de esa semana. Solo lee: el
  // dominio recibe los turnos propios (de la planificación guardada, en
  // borrador o confirmada, con el horario de su franja aunque esté dada de baja)
  // porque el contexto solo trae los de otras sucursales.
  async function empleadosLibresDe(
    t: TenantSucursal,
    consulta: ConsultaLibres,
  ): Promise<CandidatosTurno> {
    // Mediodía de Argentina: cae en la fecha pedida sea cual sea el huso del servidor.
    const semanaDesde = lunesDeSemana(new Date(`${consulta.fecha}T12:00:00-03:00`));
    const ctx = await plan.contexto(t, semanaDesde);
    if (
      !ctx.horarios.some((h) => h.id === consulta.franjaId) ||
      !abreEl(ctx.diasCierre, consulta.fecha)
    )
      throw new AppError(404, 'El servicio no existe en esa fecha');
    return empleadosLibres({
      empleados: ctx.empleados,
      turnos: await plan.turnosPropios(t, semanaDesde),
      servicio: { fecha: consulta.fecha, franjaId: consulta.franjaId },
      arquetipo: consulta.arquetipo,
      horarios: ctx.horarios,
    });
  }

  // Suma un turno a mano en un servicio por venir de la semana en curso o de la
  // siguiente. El evento sale después del commit y solo si los turnos ya están
  // publicados (planificación confirmada).
  async function asignarTurnoDe(t: TenantSucursal, pedido: AsignarTurno, ahora: Date) {
    // Mediodía de Argentina: cae en la fecha pedida sea cual sea el huso del servidor.
    const semanaDesde = lunesDeSemana(new Date(`${pedido.fecha}T12:00:00-03:00`));
    const enCurso = semanaDesde === lunesDeSemana(ahora);
    if (!enCurso && semanaDesde !== semanaSiguiente(ahora).desde) {
      throw new AppError(404, 'El servicio no existe en esa fecha');
    }
    const ctx = await plan.contexto(t, semanaDesde);
    const horario = ctx.horarios.find((h) => h.id === pedido.franjaId);
    if (!horario || !abreEl(ctx.diasCierre, pedido.fecha)) {
      throw new AppError(404, 'El servicio no existe en esa fecha');
    }
    if (estadoServicio(pedido.fecha, horario, ahora) !== 'POR_VENIR') {
      throw new AppError(409, 'El servicio ya empezó.');
    }
    const guardada = await plan.deSemana(t, semanaDesde);
    if (enCurso) {
      if (!guardada) throw new AppError(404, 'La semana no tiene planificación');
      if (guardada.estado !== 'CONFIRMADA') {
        throw new AppError(409, 'Los turnos de esta semana no están confirmados.');
      }
    }
    // El mismo personal que muestra el asistente: confirmada, con las reservas de
    // hoy; en borrador, con el pronóstico guardado.
    let necesarios: number | null = null;
    if (guardada) {
      const config = await configuracionDe(t);
      let dotacion: DotacionRequerida[];
      if (guardada.estado === 'CONFIRMADA') {
        const contexto = await repo.contextoPronostico(t.restauranteId, t.sucursalId, ahora);
        dotacion = pronosticarSemana(contexto, ctx, config, semanaDesde, ahora).dotacion;
      } else {
        const guardados = await plan.pronosticosGuardados(t, semanaDesde);
        dotacion = dotacionDe(vigentes(guardados, ctx), config, ctx);
      }
      necesarios =
        dotacion.find(
          (d) =>
            d.fecha === pedido.fecha &&
            d.franja.id === pedido.franjaId &&
            d.arquetipo === pedido.arquetipo,
        )?.cantidad ?? 0;
    }
    const { planificacionId, publica } = await plan.asignarTurno(t, {
      semanaDesde,
      empleadoId: pedido.empleadoId,
      fecha: pedido.fecha,
      franjaId: pedido.franjaId,
      arquetipo: pedido.arquetipo,
      necesarios,
    });
    if (publica)
      bus.publicar({ tipo: 'TURNO_ASIGNADO', sucursalId: t.sucursalId, planificacionId });
  }

  return {
    semanaEnCurso,
    asignarTurno: asignarTurnoDe,
    empleadosLibres: (t: TenantSucursal, consulta: ConsultaLibres, _ahora: Date) =>
      empleadosLibresDe(t, consulta),

    // Si la semana ya tiene planificación conserva sus turnos y recalcula lo que
    // falta con los datos de hoy; si no, la crea. Una sucursal sin servicios o sin reservas también responde.
    async obtenerAsistente(t: TenantSucursal, ahora: Date): Promise<AsistenteApertura> {
      await configuracionDe(t);
      const { desde: semanaDesde } = semanaSiguiente(ahora);
      const contexto = await repo.contextoPronostico(t.restauranteId, t.sucursalId, ahora);
      const existente = await plan.deSemana(t, semanaDesde);
      if (existente) return responder(t, semanaDesde, ahora, contexto, undefined, existente);

      const { fases, ultimo } = fasesDe(t, semanaDesde, ahora);
      await plan.planificar(t, semanaDesde, fases);
      return responder(t, semanaDesde, ahora, contexto, ultimo.contexto);
    },

    // Una semana confirmada se rechaza con 409 (y de nuevo dentro del lock).
    async regenerar(t: TenantSucursal, ahora: Date): Promise<AsistenteApertura> {
      await configuracionDe(t);
      const { desde: semanaDesde } = semanaSiguiente(ahora);
      const contexto = await repo.contextoPronostico(t.restauranteId, t.sucursalId, ahora);
      const existente = await plan.deSemana(t, semanaDesde);
      if (existente) estadoDePlanificacion(existente.estado).regenerar();

      const { fases, ultimo } = fasesDe(t, semanaDesde, ahora);
      await plan.reemplazarYPlanificar(t, semanaDesde, fases);
      return responder(t, semanaDesde, ahora, contexto, ultimo.contexto);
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
