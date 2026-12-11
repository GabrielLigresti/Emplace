import type {
  AsistenteApertura,
  ConfiguracionApertura,
  PlanificacionSemana,
  SemanaEnCurso,
} from '@pgim/shared';
import type { ContextoPronostico } from '../../domain/pronostico/por-reservas';
import type { BusEventos } from '../../domain/eventos/eventos';
import type { AperturaRepository } from '../../repositories/apertura.repository';
import type {
  FasesPlanificacion,
  PlanificacionRepository,
} from '../../repositories/planificacion.repository';
import { createAperturaService } from './apertura.service';

const T = { restauranteId: 'r1', sucursalId: 's1' };
// Miércoles: la semana siguiente arranca el lunes 2026-11-09.
const AHORA = new Date('2026-11-04T15:00:00Z');
const SEMANA = '2026-11-09';
const CONFIG: ConfiguracionApertura = {
  cubiertosPorMozo: 20,
  platosPorCocineroHora: 12,
};

const ALMUERZO = { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0 };
const CENA = { id: 'f-cena', nombre: 'Cena', orden: 1 };
const horarios = [{ ...ALMUERZO, horaInicio: '12:00', horaFin: '16:00' }];
const contextoCon = (extra: Partial<ContextoPronostico> = {}): ContextoPronostico => ({
  reservas: [],
  reservasRestaurante: [],
  horarios,
  diasCierre: [],
  items: [],
  capacidadMesas: [4],
  hermana: null,
  ...extra,
});
const finalizada = (inicio: string) => ({
  inicio: new Date(inicio),
  cantidadPersonas: 4,
  estado: 'FINALIZADA' as const,
  creadaEn: null,
  canceladaEn: null,
  lineas: [],
});
// ~9 semanas de datos, y sin ninguno.
const CON_HISTORIAL = contextoCon({ reservas: [finalizada('2026-09-01T16:00:00Z')] });
const SIN_NADA = contextoCon();

const PLAN: PlanificacionSemana = {
  id: 'pl1',
  estado: 'BORRADOR',
  semanaDesde: SEMANA,
  generadaEn: '2026-11-04T15:00:00.000Z',
  confirmadaEn: null,
  turnos: [],
  alertas: [],
  dotacion: [],
};

function repoFalso(contexto: ContextoPronostico, config: ConfiguracionApertura | null = CONFIG) {
  return {
    obtenerConfiguracion: jest.fn().mockResolvedValue(config),
    actualizarConfiguracion: jest.fn(),
    contextoPronostico: jest.fn().mockResolvedValue(contexto),
    contarReservasNuevas: jest.fn().mockResolvedValue(0),
    pronosticosDeSemana: jest.fn().mockResolvedValue([]),
  } satisfies Record<keyof AperturaRepository, jest.Mock>;
}

function planFalso() {
  return {
    planificar: jest.fn().mockResolvedValue(true),
    reemplazarYPlanificar: jest.fn().mockResolvedValue(true),
    confirmar: jest.fn().mockResolvedValue({ ...PLAN, estado: 'CONFIRMADA' }),
    confirmarSemana: jest.fn().mockResolvedValue(SEMANA),
    deSemana: jest.fn().mockResolvedValue(null),
    turnosDe: jest.fn(),
    turnosPropios: jest.fn().mockResolvedValue([]),
    contexto: jest.fn().mockResolvedValue({
      horarios,
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set<string>(),
      capacidadMesas: [4],
      reservas: [],
      empleados: [],
    }),
    pronosticosGuardados: jest.fn().mockResolvedValue([]),
    asignarTurno: jest.fn().mockResolvedValue({ planificacionId: 'pl1', publica: true }),
  } satisfies Record<keyof PlanificacionRepository, jest.Mock>;
}

function busFalso() {
  return { publicar: jest.fn(), suscribir: jest.fn() } satisfies BusEventos as BusEventos & {
    publicar: jest.Mock;
  };
}

function armar(
  repo: ReturnType<typeof repoFalso>,
  plan = planFalso(),
  bus: ReturnType<typeof busFalso> = busFalso(),
) {
  const servicio = createAperturaService(
    repo as unknown as AperturaRepository,
    plan as unknown as PlanificacionRepository,
    bus,
  );
  return { servicio, plan, bus };
}

describe('aperturaService', () => {
  it('sin configuración responde 404', async () => {
    const { servicio } = armar(repoFalso(CON_HISTORIAL, null));
    await expect(servicio.obtenerAsistente(T, AHORA)).rejects.toMatchObject({ status: 404 });
    await expect(servicio.regenerar(T, AHORA)).rejects.toMatchObject({ status: 404 });
    await expect(servicio.obtenerConfiguracion(T)).rejects.toMatchObject({ status: 404 });
  });

  it('una sucursal sin historial obtiene su planificación desde el primer día', async () => {
    const repo = repoFalso(SIN_NADA);
    const { servicio, plan } = armar(repo);
    repo.pronosticosDeSemana.mockResolvedValue([{ fecha: SEMANA }]);
    plan.deSemana.mockResolvedValueOnce(null).mockResolvedValueOnce(PLAN);
    const res = await servicio.obtenerAsistente(T, AHORA);
    expect(plan.planificar).toHaveBeenCalledWith(T, SEMANA, expect.any(Object));
    expect(res).toMatchObject({
      semanaDesde: SEMANA,
      semanasHistorial: 0,
      pronosticos: [{ fecha: SEMANA }],
      planificacion: PLAN,
    });
  });

  it('informa las semanas de historial y las reservas nuevas desde que se generó la semana', async () => {
    const repo = repoFalso(CON_HISTORIAL);
    repo.contarReservasNuevas.mockResolvedValue(5);
    const { servicio, plan } = armar(repo);
    plan.deSemana.mockResolvedValue(PLAN);
    const res = await servicio.obtenerAsistente(T, AHORA);
    expect(res.semanasHistorial).toBe(9);
    expect(res.reservasNuevas).toBe(5);
    expect(repo.contarReservasNuevas).toHaveBeenCalledWith(T, SEMANA, new Date(PLAN.generadaEn));
  });

  it('el asistente informa los servicios (en orden) y los días de cierre de la sucursal', async () => {
    const repo = repoFalso(
      contextoCon({
        horarios: [{ ...CENA, horaInicio: '20:00', horaFin: '00:00' }, ...horarios],
        diasCierre: ['LUNES'],
      }),
    );
    const { servicio, plan } = armar(repo);
    plan.deSemana.mockResolvedValue(PLAN);
    const r = await servicio.obtenerAsistente(T, AHORA);
    expect(r.franjas).toEqual([ALMUERZO, CENA]);
    expect(r.diasCierre).toEqual(['LUNES']);
  });

  it('al planificar ignora los pronósticos de un día que la sucursal ya no abre', async () => {
    const repo = repoFalso(CON_HISTORIAL);
    const plan = planFalso();
    plan.deSemana.mockResolvedValueOnce(null).mockResolvedValueOnce(PLAN);
    await armar(repo, plan).servicio.obtenerAsistente(T, AHORA);
    const fases = plan.planificar.mock.calls[0]![2] as FasesPlanificacion;
    plan.contexto.mockResolvedValue({
      horarios,
      diasCierre: ['LUNES'],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set<string>(),
      capacidadMesas: [4],
      reservas: [],
      empleados: [],
    });
    const lunes = SEMANA; // 2026-11-09
    const resultado = await fases.planificar({} as never, [
      {
        id: 'l',
        fecha: lunes,
        franja: ALMUERZO,
        cubiertosEstimados: 80,
        cubiertosPersonal: 80,
        desvio: 0,
        demanda: [],
      },
      {
        id: 'm',
        fecha: '2026-11-10',
        franja: ALMUERZO,
        cubiertosEstimados: 80,
        cubiertosPersonal: 80,
        desvio: 0,
        demanda: [],
      },
    ]);
    expect(resultado.alertas.some((a) => a.fecha === lunes)).toBe(false);
    expect(resultado.alertas.some((a) => a.fecha === '2026-11-10')).toBe(true);
  });

  it('no devuelve pronósticos, alertas, turnos ni dotación de un día que se cerró después de planificar', async () => {
    const repo = repoFalso(contextoCon({ diasCierre: ['MARTES'] }));
    const martes = '2026-11-10';
    repo.pronosticosDeSemana.mockResolvedValue([{ fecha: SEMANA }, { fecha: martes }]);
    const { servicio, plan } = armar(repo);
    const alerta = (fecha: string | null) => ({ tipo: 'FALTANTE_PERSONAL' as const, fecha });
    const turno = (fecha: string) => ({
      fecha,
      franja: ALMUERZO,
      empleadoId: 'e1',
      nombre: 'Ana',
      arquetipo: 'MOZO' as const,
    });
    const dotacion = (fecha: string) => ({
      fecha,
      franja: ALMUERZO,
      arquetipo: 'MOZO' as const,
      cantidad: 1,
    });
    plan.deSemana.mockResolvedValue({
      ...PLAN,
      alertas: [alerta(SEMANA), alerta(martes), alerta(null)],
      turnos: [turno(SEMANA), turno(martes)],
      dotacion: [dotacion(SEMANA), dotacion(martes)],
    });
    const res = await servicio.obtenerAsistente(T, AHORA);
    expect(res.pronosticos).toEqual([{ fecha: SEMANA }]);
    expect(res.planificacion.alertas).toEqual([alerta(SEMANA), alerta(null)]);
    expect(res.planificacion.turnos).toEqual([turno(SEMANA)]);
    expect(res.planificacion.dotacion).toEqual([dotacion(SEMANA)]);
    expect(res.personal.map((p) => p.fecha)).toEqual([SEMANA]);
  });

  it('con una planificación existente conserva los turnos y no vuelve a planificar', async () => {
    const repo = repoFalso(CON_HISTORIAL);
    repo.pronosticosDeSemana.mockResolvedValue([{ fecha: SEMANA }]);
    const { servicio, plan } = armar(repo);
    plan.deSemana.mockResolvedValue(PLAN);
    const res = await servicio.obtenerAsistente(T, AHORA);
    expect(plan.planificar).not.toHaveBeenCalled();
    expect(plan.reemplazarYPlanificar).not.toHaveBeenCalled();
    expect(res.pronosticos).toEqual([{ fecha: SEMANA }]);
    expect(res.planificacion).toEqual(PLAN);
  });

  it('si la planificación no aparece después de generarla, responde 500', async () => {
    const { servicio } = armar(repoFalso(CON_HISTORIAL));
    await expect(servicio.obtenerAsistente(T, AHORA)).rejects.toMatchObject({ status: 500 });
  });

  describe('fases de la planificación', () => {
    const fasesDe = async (
      repo: ReturnType<typeof repoFalso>,
      plan: ReturnType<typeof planFalso>,
    ) => {
      plan.deSemana.mockResolvedValue(null);
      await armar(repo, plan)
        .servicio.obtenerAsistente(T, AHORA)
        .catch(() => undefined);
      return plan.planificar.mock.calls[0]![2] as FasesPlanificacion;
    };

    it('pronosticar relee el contexto dentro del lock, con la transacción', async () => {
      const repo = repoFalso(CON_HISTORIAL);
      const fases = await fasesDe(repo, planFalso());
      expect(repo.contextoPronostico).toHaveBeenCalledTimes(1);
      const tx = { tx: true };
      const { filas, errorSemanal } = await fases.pronosticar(tx as never);
      expect(repo.contextoPronostico).toHaveBeenCalledTimes(2);
      expect(repo.contextoPronostico).toHaveBeenLastCalledWith('r1', 's1', AHORA, tx);
      expect(filas).toHaveLength(7); // una franja, siete días
      expect(filas.every((f) => f.metodo === 'RESERVAS_Y_PATRON')).toBe(true);
      expect(errorSemanal).toBeNull(); // una sola reserva: no hay semanas para medirlo
    });

    it('responde con el contexto recalculado dentro del lock, no con el de afuera', async () => {
      const repo = repoFalso(CON_HISTORIAL);
      const plan = planFalso();
      plan.planificar.mockImplementation(async (_t, _s, fases: FasesPlanificacion) => {
        repo.contextoPronostico.mockResolvedValue(contextoCon({ horarios: [] }));
        await fases.pronosticar({} as never);
        return true;
      });
      plan.deSemana.mockResolvedValueOnce(null).mockResolvedValueOnce(PLAN);
      const res = await armar(repo, plan).servicio.obtenerAsistente(T, AHORA);
      expect(res).toMatchObject({ semanasHistorial: 0, franjas: [] });
    });

    // Foco 1: sin mesas, sin carta, sin reservas o sin servicios no hay NaN ni error.
    it.each([
      ['sin mesas', { capacidadMesas: [] }],
      ['sin carta', { items: [] }],
      ['sin reservas', { reservas: [], reservasRestaurante: [] }],
      ['sin servicios', { horarios: [] }],
      ['sin nada', { capacidadMesas: [], items: [], reservas: [], horarios: [] }],
    ] as [string, Partial<ContextoPronostico>][])(
      'pronosticar una sucursal %s da números finitos',
      async (_nombre, extra) => {
        const items = [{ id: 'pizza', nombre: 'Pizza', precio: 1000, deCocina: true }];
        const repo = repoFalso(contextoCon({ items, ...extra }));
        const plan = planFalso();
        const fases = await fasesDe(repo, plan);
        const { filas, errorSemanal } = await fases.pronosticar({} as never);
        expect(errorSemanal).toBeNull();
        expect(filas).toHaveLength(extra.horarios ? 0 : 7);
        for (const f of filas) {
          for (const n of [
            f.cubiertosReservados,
            f.cubiertosEstimados,
            f.limiteInferior,
            f.limiteSuperior,
            f.cubiertosPersonal,
            f.desvio,
            f.ingresoEstimado,
            ...f.demanda.map((d) => d.cantidad),
          ])
            expect(Number.isFinite(n)).toBe(true);
          expect(f.limiteInferior).toBeLessThanOrEqual(f.cubiertosEstimados);
          expect(f.limiteSuperior).toBeGreaterThanOrEqual(f.cubiertosEstimados);
        }
        if (extra.horarios) expect(filas).toEqual([]);
        if (extra.items) expect(filas.every((f) => f.demanda.length === 0)).toBe(true);
        if (extra.capacidadMesas && !extra.horarios)
          expect(filas.every((f) => f.cubiertosEstimados === 0)).toBe(true);
      },
    );

    it('planificar verifica stock, mesas y personal con el contexto leído', async () => {
      const repo = repoFalso(CON_HISTORIAL);
      const plan = planFalso();
      // Una pizza que consume 100 g de queso; hay 50 g. Una mesa de 4 y 40 cubiertos. Un solo mozo.
      const queso = {
        id: 'queso',
        nombre: 'Queso',
        tipo: 'INSUMO' as const,
        unidadBase: 'GRAMO' as const,
        activo: true,
        costoCompraVigente: 1,
        llevaStock: false,
        receta: null,
      };
      plan.contexto.mockResolvedValue({
        horarios,
        diasCierre: [],
        recetas: new Map([
          [
            'pizza',
            {
              rendimiento: 1,
              instrucciones: null,
              lineas: [{ componente: queso, cantidad: 100, unidad: 'GRAMO', porcentajeMerma: 0 }],
            },
          ],
        ]),
        existencias: new Map([
          ['queso', { existenciaId: 'ex1', nombre: 'Queso', unidad: 'g', cantidad: 50 }],
        ]),
        conReceta: new Set(['pizza']),
        capacidadMesas: [4],
        reservas: [],
        empleados: [
          {
            id: 'ana',
            nombre: 'Ana',
            arquetipo: 'MOZO',
            horasSemanalesMax: 40,
            horasYaAsignadas: 0,
            ocupado: new Set<string>(),
          },
        ],
      });
      const fases = await fasesDe(repo, plan);
      const resultado = await fases.planificar({} as never, [
        {
          id: 'p1',
          fecha: SEMANA,
          franja: ALMUERZO,
          cubiertosEstimados: 40,
          cubiertosPersonal: 40,
          desvio: 0,
          demanda: [{ itemMenuId: 'pizza', cantidad: 1 }],
        },
      ]);
      expect(plan.contexto).toHaveBeenCalledWith(T, SEMANA, expect.anything());
      expect(resultado.turnos).toEqual([{ empleadoId: 'ana', fecha: SEMANA, franja: ALMUERZO }]);
      const porTipo = Object.fromEntries(resultado.alertas.map((a) => [a.tipo, a]));
      expect(porTipo.FALTANTE_STOCK_PREVISTO).toMatchObject({
        pronosticoId: 'p1',
        existenciaId: 'ex1',
      });
      expect(porTipo.FALTANTE_STOCK_PREVISTO!.descripcion).toContain('Queso');
      expect(porTipo.FALTANTE_STOCK_PREVISTO!.descripcion).toContain('g');
      expect(porTipo.CAPACIDAD_MESAS).toMatchObject({ pronosticoId: 'p1' });
      // 40 cubiertos piden 2 mozos y hay 1; el plato pide 1 cocinero y no hay ninguno.
      const faltantes = resultado.alertas.filter((a) => a.tipo === 'FALTANTE_PERSONAL');
      expect(faltantes).toEqual([
        expect.objectContaining({ pronosticoId: null, arquetipo: 'MOZO', cantidad: 1 }),
        expect.objectContaining({ pronosticoId: null, arquetipo: 'COCINERO', cantidad: 1 }),
      ]);
    });
  });

  it('al planificar ignora los pronósticos de una franja que ya no tiene horario', async () => {
    const repo = repoFalso(CON_HISTORIAL);
    const plan = planFalso();
    plan.deSemana.mockResolvedValueOnce(null).mockResolvedValueOnce(PLAN);
    await armar(repo, plan).servicio.obtenerAsistente(T, AHORA);
    const fases = plan.planificar.mock.calls[0]![2] as FasesPlanificacion;
    plan.contexto.mockResolvedValue({
      horarios, // solo ALMUERZO
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set<string>(),
      capacidadMesas: [4],
      reservas: [],
      empleados: [],
    });
    const resultado = await fases.planificar({} as never, [
      {
        id: 'a',
        fecha: SEMANA,
        franja: ALMUERZO,
        cubiertosEstimados: 10,
        cubiertosPersonal: 10,
        desvio: 0,
        demanda: [],
      },
      {
        id: 'c',
        fecha: SEMANA,
        franja: CENA,
        cubiertosEstimados: 80,
        cubiertosPersonal: 80,
        desvio: 0,
        demanda: [],
      },
    ]);
    // La cena (80 cubiertos) ni alerta capacidad ni pide mozos.
    expect(resultado.alertas.filter((a) => a.franja?.id === CENA.id)).toEqual([]);
    expect(resultado.alertas.some((a) => a.franja?.id === ALMUERZO.id)).toBe(true);
  });

  it('regenerar reemplaza y planifica', async () => {
    const repo = repoFalso(CON_HISTORIAL);
    const { servicio, plan } = armar(repo);
    plan.deSemana.mockResolvedValue(PLAN);
    const res = await servicio.regenerar(T, AHORA);
    expect(plan.reemplazarYPlanificar).toHaveBeenCalledWith(T, SEMANA, expect.any(Object));
    expect(res.semanaDesde).toBe(SEMANA);
    expect(res.planificacion).toEqual(PLAN);
  });

  it('regenerar sobre una semana confirmada responde 409 y no escribe', async () => {
    const { servicio, plan } = armar(repoFalso(SIN_NADA));
    plan.deSemana.mockResolvedValue({ ...PLAN, estado: 'CONFIRMADA' });
    await expect(servicio.regenerar(T, AHORA)).rejects.toMatchObject({ status: 409 });
    expect(plan.reemplazarYPlanificar).not.toHaveBeenCalled();
  });

  it('regenerar de una sucursal sin servicios ni reservas también responde', async () => {
    const { servicio, plan } = armar(repoFalso(contextoCon({ horarios: [] })));
    plan.deSemana.mockResolvedValue(PLAN);
    const res = await servicio.regenerar(T, AHORA);
    expect(plan.reemplazarYPlanificar).toHaveBeenCalledWith(T, SEMANA, expect.any(Object));
    expect(res.franjas).toEqual([]);
    expect(res.pronosticos).toEqual([]);
  });

  it('regenerar propaga el 409 de una planificación confirmada', async () => {
    const { servicio, plan } = armar(repoFalso(CON_HISTORIAL));
    plan.reemplazarYPlanificar.mockRejectedValue(Object.assign(new Error('x'), { status: 409 }));
    await expect(servicio.regenerar(T, AHORA)).rejects.toMatchObject({ status: 409 });
  });

  describe('confirmar', () => {
    it('publica PLANIFICACION_CONFIRMADA apenas se hace el commit, antes de releer', async () => {
      const { servicio, plan, bus } = armar(repoFalso(CON_HISTORIAL));
      let resolver!: (semana: string) => void;
      plan.confirmarSemana.mockReturnValue(new Promise((r) => (resolver = r)));
      plan.deSemana.mockResolvedValue({ ...PLAN, estado: 'CONFIRMADA' });
      const promesa = servicio.confirmar(T, 'pl1', AHORA);
      await Promise.resolve();
      expect(bus.publicar).not.toHaveBeenCalled();
      resolver(SEMANA);
      const res = await promesa;
      expect(plan.confirmarSemana).toHaveBeenCalledWith(T, 'pl1', AHORA);
      expect(bus.publicar).toHaveBeenCalledWith({
        tipo: 'PLANIFICACION_CONFIRMADA',
        sucursalId: 's1',
        planificacionId: 'pl1',
      });
      expect(res.estado).toBe('CONFIRMADA');
    });

    it('si falla la relectura, el aviso ya salió', async () => {
      const { servicio, plan, bus } = armar(repoFalso(CON_HISTORIAL));
      plan.deSemana.mockRejectedValue(new Error('base caída'));
      await expect(servicio.confirmar(T, 'pl1', AHORA)).rejects.toThrow('base caída');
      expect(bus.publicar).toHaveBeenCalledTimes(1);
    });

    it('si el commit falla, no publica', async () => {
      const { servicio, plan, bus } = armar(repoFalso(CON_HISTORIAL));
      plan.confirmarSemana.mockRejectedValue(Object.assign(new Error('x'), { status: 409 }));
      await expect(servicio.confirmar(T, 'pl1', AHORA)).rejects.toMatchObject({ status: 409 });
      expect(bus.publicar).not.toHaveBeenCalled();
    });
  });

  it('actualizarConfiguracion responde 404 si la sucursal no tiene configuración', async () => {
    const repo = repoFalso(CON_HISTORIAL);
    const { servicio } = armar(repo);
    repo.actualizarConfiguracion.mockResolvedValue(null);
    await expect(servicio.actualizarConfiguracion(T, CONFIG)).rejects.toMatchObject({
      status: 404,
    });
    repo.actualizarConfiguracion.mockResolvedValue(CONFIG);
    await expect(servicio.actualizarConfiguracion(T, CONFIG)).resolves.toEqual(CONFIG);
  });
});

describe('aperturaService.semanaEnCurso', () => {
  // Miércoles 4/11 a las 21:00 (Argentina): el almuerzo ya terminó y la cena está en curso.
  const MIERCOLES = new Date('2026-11-05T00:00:00Z');
  const LUNES = '2026-11-02';
  const horariosDos = [
    { ...ALMUERZO, horaInicio: '12:00', horaFin: '16:00' },
    { ...CENA, horaInicio: '20:00', horaFin: '00:00' },
  ];
  const vigente = (inicio: string, personas = 4, estado: 'PENDIENTE' | 'ACTIVA' = 'PENDIENTE') => ({
    ...finalizada(inicio),
    estado,
    cantidadPersonas: personas,
  });
  // 10 reservas de 4 en la cena del jueves 5/11 (20:30 en Argentina): piden 2 mozos o más.
  const cenaLlenaJueves = Array.from({ length: 10 }, () => vigente('2026-11-05T23:30:00Z'));

  const ctxCurso = (extra: Partial<ContextoPronostico> = {}) =>
    contextoCon({ horarios: horariosDos, ...extra });
  const contextoPlan = (extra: Record<string, unknown> = {}) => ({
    horarios: horariosDos,
    diasCierre: [],
    recetas: new Map(),
    existencias: new Map(),
    conReceta: new Set<string>(),
    capacidadMesas: [4],
    reservas: [],
    empleados: [],
    ...extra,
  });
  function armarCurso(contexto: ContextoPronostico, extra: Record<string, unknown> = {}) {
    const repo = repoFalso(contexto);
    const plan = planFalso();
    plan.contexto.mockResolvedValue(contextoPlan(extra));
    return { repo, plan, servicio: armar(repo, plan).servicio };
  }
  const de = (r: SemanaEnCurso, f: string, id: string) =>
    r.servicios.find((s) => s.fecha === f && s.franja.id === id)!;

  it('un domingo la semana es la del lunes anterior', async () => {
    const { servicio, repo, plan } = armarCurso(ctxCurso());
    const r = await servicio.semanaEnCurso(T, new Date('2026-11-08T15:00:00Z'));
    expect(r.semanaDesde).toBe(LUNES);
    expect(plan.deSemana).toHaveBeenCalledWith(T, LUNES);
    expect(repo.pronosticosDeSemana).toHaveBeenCalledWith('r1', 's1', LUNES);
    expect(r.servicios).toHaveLength(14);
  });

  it('un domingo a las 23:30 sigue siendo de la semana que termina', async () => {
    const { servicio } = armarCurso(ctxCurso());
    const r = await servicio.semanaEnCurso(T, new Date('2026-11-09T02:30:00Z'));
    expect(r.semanaDesde).toBe(LUNES);
    expect(de(r, '2026-11-08', CENA.id).estado).toBe('EN_CURSO');
  });

  it('sin planificación el previsto es nulo y los asignados 0', async () => {
    const { servicio } = armarCurso(ctxCurso({ reservas: cenaLlenaJueves }));
    const r = await servicio.semanaEnCurso(T, MIERCOLES);
    const jueves = de(r, '2026-11-05', CENA.id);
    expect(jueves.previsto).toBeNull();
    expect(jueves.personal.map((p) => p.arquetipo)).toEqual(['MOZO', 'COCINERO']);
    expect(jueves.personal[0]!.necesarios).toBeGreaterThanOrEqual(2);
    expect(jueves.personal.every((p) => p.asignados === 0)).toBe(true);
  });

  it('el previsto sale de lo guardado al planificar', async () => {
    const { servicio, repo } = armarCurso(ctxCurso());
    repo.pronosticosDeSemana.mockResolvedValue([
      { fecha: '2026-11-04', franja: ALMUERZO, cubiertosEstimados: 33 },
    ]);
    const r = await servicio.semanaEnCurso(T, MIERCOLES);
    expect(de(r, '2026-11-04', ALMUERZO.id).previsto).toBe(33);
    expect(de(r, '2026-11-04', CENA.id).previsto).toBeNull();
  });

  // Los turnos en borrador no le llegan al personal: solo cuenta lo confirmado.
  it('los turnos de una planificación en borrador no cuentan como asignados; los confirmados sí', async () => {
    const turno = (empleadoId: string, arquetipo: 'MOZO' | 'COCINERO') => ({
      fecha: '2026-11-05',
      franja: CENA,
      empleadoId,
      nombre: empleadoId,
      arquetipo,
    });
    const turnos = [turno('e1', 'MOZO'), turno('e2', 'MOZO'), turno('e3', 'COCINERO')];
    const { servicio, plan } = armarCurso(ctxCurso({ reservas: cenaLlenaJueves }));

    plan.deSemana.mockResolvedValue({ ...PLAN, estado: 'BORRADOR', turnos });
    const borrador = de(await servicio.semanaEnCurso(T, MIERCOLES), '2026-11-05', CENA.id);
    expect(borrador.personal.map((p) => p.asignados)).toEqual([0, 0]);

    plan.deSemana.mockResolvedValue({ ...PLAN, estado: 'CONFIRMADA', turnos });
    const confirmada = de(await servicio.semanaEnCurso(T, MIERCOLES), '2026-11-05', CENA.id);
    expect(confirmada.personal.map((p) => p.asignados)).toEqual([2, 1]);
  });

  it('los servicios terminados y en curso no piden stock ni personal', async () => {
    const harina = {
      id: 'h',
      nombre: 'Harina',
      tipo: 'INSUMO' as const,
      unidadBase: 'GRAMO',
      activo: true,
      costoCompraVigente: null,
      llevaStock: false,
      receta: null,
    };
    const recetas = new Map([
      [
        'pizza',
        {
          rendimiento: 1,
          instrucciones: null,
          lineas: [{ componente: harina, cantidad: 100, unidad: 'GRAMO', porcentajeMerma: 0 }],
        },
      ],
    ]);
    const existencias = new Map([
      ['h', { existenciaId: 'e-h', nombre: 'Harina', unidad: 'g', cantidad: 0 }],
    ]);
    const { servicio } = armarCurso(
      ctxCurso({
        items: [{ id: 'pizza', nombre: 'Pizza', precio: 10, deCocina: true }],
        reservas: [vigente('2026-11-04T23:30:00Z', 4, 'ACTIVA'), vigente('2026-11-05T23:30:00Z')],
      }),
      { recetas: recetas as never, existencias, conReceta: new Set(['pizza']) },
    );
    const r = await servicio.semanaEnCurso(T, MIERCOLES);
    for (const s of r.servicios.filter((x) => x.estado !== 'POR_VENIR')) {
      expect(s.personal).toEqual([]);
      expect(s.estimado).toBeNull();
      expect(s.limiteInferior).toBeNull();
      expect(s.limiteSuperior).toBeNull();
    }
    const porVenir = r.servicios.filter((x) => x.estado === 'POR_VENIR').map((x) => x.fecha);
    expect(r.faltantesStock.length).toBeGreaterThan(0);
    for (const f of r.faltantesStock) expect(f.fecha >= '2026-11-05').toBe(true);
    expect(porVenir).toContain('2026-11-05');
    // La cena de hoy (en curso) sigue sin alertas y la de mañana, por venir, sí es la primera.
    expect(r.faltantesStock.some((f) => f.fecha === '2026-11-04')).toBe(false);
  });

  it('cuenta atendidos y reservados por servicio', async () => {
    const { servicio } = armarCurso(
      ctxCurso({
        reservas: [
          finalizada('2026-11-04T15:30:00Z'), // almuerzo del miércoles, 4 personas
          finalizada('2026-11-04T16:00:00Z'),
          vigente('2026-11-04T23:30:00Z', 6, 'ACTIVA'), // cena en curso
          vigente('2026-11-05T23:30:00Z', 3), // cena del jueves
        ],
      }),
    );
    const r = await servicio.semanaEnCurso(T, MIERCOLES);
    expect(de(r, '2026-11-04', ALMUERZO.id)).toMatchObject({
      estado: 'TERMINADO',
      atendidos: 8,
      reservados: 0,
    });
    expect(de(r, '2026-11-04', CENA.id)).toMatchObject({
      estado: 'EN_CURSO',
      atendidos: 0,
      reservados: 6,
    });
    expect(de(r, '2026-11-05', CENA.id)).toMatchObject({ estado: 'POR_VENIR', reservados: 3 });
  });

  it('un día cerrado no trae servicios', async () => {
    const { servicio } = armarCurso(ctxCurso({ diasCierre: ['MARTES'] }));
    const r = await servicio.semanaEnCurso(T, MIERCOLES);
    expect(r.diasCierre).toEqual(['MARTES']);
    expect(r.servicios.some((s) => s.fecha === '2026-11-03')).toBe(false);
    expect(r.servicios).toHaveLength(12);
  });

  it('las reservas de un servicio dado de baja o de un día cerrado no suman ni rompen', async () => {
    const { servicio } = armarCurso(
      ctxCurso({
        horarios: [horariosDos[0]!], // la cena se dio de baja
        diasCierre: ['JUEVES'],
        reservas: [vigente('2026-11-05T23:30:00Z', 4), vigente('2026-11-05T16:00:00Z', 4)],
      }),
      { horarios: [horariosDos[0]!], diasCierre: ['JUEVES'] },
    );
    const r = await servicio.semanaEnCurso(T, MIERCOLES);
    expect(r.servicios.every((s) => s.franja.id === ALMUERZO.id)).toBe(true);
    expect(r.servicios.every((s) => s.reservados === 0)).toBe(true);
  });

  it('solo lee: no planifica ni escribe nada', async () => {
    const { servicio, plan, repo } = armarCurso(ctxCurso());
    await servicio.semanaEnCurso(T, MIERCOLES);
    expect(plan.planificar).not.toHaveBeenCalled();
    expect(plan.reemplazarYPlanificar).not.toHaveBeenCalled();
    expect(plan.confirmarSemana).not.toHaveBeenCalled();
    expect(repo.actualizarConfiguracion).not.toHaveBeenCalled();
  });

  it('sin configuración responde 404', async () => {
    const { servicio } = armar(repoFalso(ctxCurso(), null));
    await expect(servicio.semanaEnCurso(T, MIERCOLES)).rejects.toMatchObject({ status: 404 });
  });

  describe('platos, ingreso y turnos', () => {
    const pizza = { id: 'pizza', nombre: 'Pizza', precio: 10, deCocina: true };
    const turno = (fecha: string, franja: typeof CENA, empleadoId: string) => ({
      fecha,
      franja,
      empleadoId,
      nombre: `Nombre ${empleadoId}`,
      arquetipo: 'MOZO' as const,
    });

    it('un servicio por venir trae ingreso estimado y los platos que se van a pedir', async () => {
      const { servicio } = armarCurso(ctxCurso({ items: [pizza], reservas: cenaLlenaJueves }));
      const r = await servicio.semanaEnCurso(T, MIERCOLES);
      const jueves = de(r, '2026-11-05', CENA.id);
      expect(jueves.ingresoEstimado).toBeGreaterThan(0);
      expect(jueves.demanda[0]).toEqual({
        itemMenuId: 'pizza',
        nombre: 'Pizza',
        cantidad: expect.any(Number),
        deCocina: true,
      });
    });

    it('un servicio terminado no trae ingreso ni platos, pero sí sus turnos confirmados', async () => {
      const { servicio, plan } = armarCurso(ctxCurso({ items: [pizza] }));
      plan.deSemana.mockResolvedValue({
        ...PLAN,
        estado: 'CONFIRMADA',
        turnos: [turno('2026-11-04', ALMUERZO, 'e1'), turno('2026-11-04', CENA, 'e2')],
      });
      const r = await servicio.semanaEnCurso(T, MIERCOLES);
      const almuerzo = de(r, '2026-11-04', ALMUERZO.id);
      expect(almuerzo.estado).toBe('TERMINADO');
      expect(almuerzo.ingresoEstimado).toBeNull();
      expect(almuerzo.demanda).toEqual([]);
      expect(almuerzo.turnos).toEqual([
        { empleadoId: 'e1', nombre: 'Nombre e1', arquetipo: 'MOZO' },
      ]);
    });

    it('con la planificación en borrador no hay turnos, y sin planificación no hay planificación', async () => {
      const { servicio, plan } = armarCurso(ctxCurso());
      plan.deSemana.mockResolvedValue({
        ...PLAN,
        estado: 'BORRADOR',
        turnos: [turno('2026-11-04', ALMUERZO, 'e1')],
      });
      const borrador = await servicio.semanaEnCurso(T, MIERCOLES);
      expect(borrador.planificacion).toEqual({ id: 'pl1', estado: 'BORRADOR' });
      expect(borrador.servicios.every((s) => s.turnos.length === 0)).toBe(true);

      plan.deSemana.mockResolvedValue(null);
      expect((await servicio.semanaEnCurso(T, MIERCOLES)).planificacion).toBeNull();
    });
  });
});

describe('aperturaService.obtenerAsistente: personal y pronósticos de la semana siguiente', () => {
  const horariosDos = [
    { ...ALMUERZO, horaInicio: '12:00', horaFin: '16:00' },
    { ...CENA, horaInicio: '20:00', horaFin: '00:00' },
  ];
  const pizza = { id: 'pizza', nombre: 'Pizza', precio: 10, deCocina: true };
  // Lunes 9/11, cena (20:30 en Argentina).
  const reservaLunes = () => ({
    ...finalizada('2026-11-09T23:30:00Z'),
    estado: 'PENDIENTE' as const,
  });
  const diezReservas = Array.from({ length: 10 }, reservaLunes);
  const turnoMozo = (empleadoId: string) => ({
    fecha: SEMANA,
    franja: CENA,
    empleadoId,
    nombre: empleadoId,
    arquetipo: 'MOZO' as const,
  });
  const puesto = (r: AsistenteApertura) =>
    r.personal.find((p) => p.fecha === SEMANA && p.franja.id === CENA.id && p.arquetipo === 'MOZO');

  const previsto = (franja: typeof CENA, cubiertos: number, demanda = 0) => ({
    id: `pr-${franja.id}`,
    fecha: SEMANA,
    franja,
    cubiertosEstimados: cubiertos,
    cubiertosPersonal: cubiertos,
    desvio: 0,
    demanda: demanda > 0 ? [{ itemMenuId: 'pizza', cantidad: demanda }] : [],
  });

  function armarSemana(reservas: ReturnType<typeof reservaLunes>[], plan: PlanificacionSemana) {
    const repo = repoFalso(contextoCon({ horarios: horariosDos, items: [pizza], reservas }));
    const planes = planFalso();
    planes.deSemana.mockResolvedValue(plan);
    planes.contexto.mockResolvedValue({
      horarios: horariosDos,
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set<string>(['pizza']),
      capacidadMesas: [4],
      reservas: [],
      empleados: [],
    });
    return { repo, plan: planes, servicio: armar(repo, planes).servicio };
  }

  it('confirmada: recalcula el personal y los cubiertos con las reservas de hoy, sin planificar', async () => {
    const { servicio, plan, repo } = armarSemana(diezReservas, {
      ...PLAN,
      estado: 'CONFIRMADA',
      turnos: [turnoMozo('e1')],
    });
    repo.pronosticosDeSemana.mockResolvedValue([{ fecha: SEMANA, cubiertosEstimados: 1 }]);
    const r = await servicio.obtenerAsistente(T, AHORA);
    expect(puesto(r)!.asignados).toBe(1);
    expect(puesto(r)!.necesarios).toBeGreaterThanOrEqual(2);
    const cena = r.pronosticos.find((p) => p.fecha === SEMANA && p.franja.id === CENA.id)!;
    expect(cena.cubiertosReservados).toBe(40);
    expect(cena.demanda[0]).toMatchObject({ itemMenuId: 'pizza', nombre: 'Pizza', deCocina: true });
    expect(plan.planificar).not.toHaveBeenCalled();
    expect(plan.reemplazarYPlanificar).not.toHaveBeenCalled();
  });

  it('confirmada con menos reservas que antes: los necesarios pueden quedar bajo los asignados', async () => {
    const { servicio } = armarSemana([], {
      ...PLAN,
      estado: 'CONFIRMADA',
      turnos: [turnoMozo('e1'), turnoMozo('e2'), turnoMozo('e3')],
    });
    const r = await servicio.obtenerAsistente(T, AHORA);
    expect(puesto(r)!.asignados).toBe(3);
    expect(puesto(r)!.necesarios).toBeLessThan(3);
  });

  it('borrador: el personal sale del pronóstico guardado y la configuración de hoy, no de la dotación guardada', async () => {
    const { servicio, plan } = armarSemana([], {
      ...PLAN,
      dotacion: [{ fecha: SEMANA, franja: CENA, arquetipo: 'MOZO', cantidad: 5 }],
      turnos: [turnoMozo('e1')],
    });
    plan.pronosticosGuardados.mockResolvedValue([previsto(CENA, 60)]);
    const r = await servicio.obtenerAsistente(T, AHORA);
    expect(r.personal).toEqual([
      { fecha: SEMANA, franja: CENA, arquetipo: 'MOZO', necesarios: 3, asignados: 1 },
    ]);
  });

  describe('lo que falta se actualiza sin regenerar', () => {
    const queso = {
      id: 'queso',
      nombre: 'Queso',
      tipo: 'INSUMO' as const,
      unidadBase: 'GRAMO' as const,
      activo: true,
      costoCompraVigente: 1,
      llevaStock: false,
      receta: null,
    };
    const contextoDeHoy = (gramos: number, mesas: number[] = Array(40).fill(4)) => ({
      horarios: horariosDos,
      diasCierre: [],
      recetas: new Map([
        [
          'pizza',
          {
            rendimiento: 1,
            instrucciones: null,
            lineas: [{ componente: queso, cantidad: 100, unidad: 'GRAMO', porcentajeMerma: 0 }],
          },
        ],
      ]),
      existencias: new Map([
        ['queso', { existenciaId: 'ex1', nombre: 'Queso', unidad: 'g', cantidad: gramos }],
      ]),
      conReceta: new Set<string>(['pizza']),
      capacidadMesas: mesas,
      reservas: [],
      empleados: [],
    });
    // Alertas viejas, guardadas al planificar.
    const guardadas = (['FALTANTE_STOCK_PREVISTO', 'CAPACIDAD_MESAS'] as const).map((tipo) => ({
      tipo,
      severidad: 'CRITICA' as const,
      descripcion: 'vieja',
      fecha: SEMANA,
      franja: CENA,
      arquetipo: null,
      cantidad: 1,
    }));

    it.each(['BORRADOR', 'CONFIRMADA'] as const)('%s: stock y mesas', async (estado) => {
      const { servicio, plan } = armarSemana(diezReservas, {
        ...PLAN,
        estado,
        alertas: guardadas,
      });
      plan.pronosticosGuardados.mockResolvedValue([previsto(CENA, 40, 10)]);
      const tipos = async () =>
        (await servicio.obtenerAsistente(T, AHORA)).planificacion.alertas.map((a) => a.tipo);

      plan.contexto.mockResolvedValue(contextoDeHoy(0, [1]));
      expect([...new Set(await tipos())]).toEqual(['FALTANTE_STOCK_PREVISTO', 'CAPACIDAD_MESAS']);
      plan.contexto.mockResolvedValue(contextoDeHoy(10_000_000));
      expect(await tipos()).toEqual([]);
      expect(plan.reemplazarYPlanificar).not.toHaveBeenCalled();
    });

    it('borrador: el personal necesario sigue a la configuración', async () => {
      const { servicio, plan, repo } = armarSemana([], { ...PLAN, turnos: [turnoMozo('e1')] });
      plan.pronosticosGuardados.mockResolvedValue([previsto(CENA, 60)]);
      expect(puesto(await servicio.obtenerAsistente(T, AHORA))!.necesarios).toBe(3);
      repo.obtenerConfiguracion.mockResolvedValue({ ...CONFIG, cubiertosPorMozo: 60 });
      expect(puesto(await servicio.obtenerAsistente(T, AHORA))!.necesarios).toBe(1);
    });
  });

  it('borrador: un servicio dado de baja no figura en el personal, los turnos, las alertas ni los pronósticos', async () => {
    const BAJA = { id: 'f-baja', nombre: 'Noche', orden: 2 };
    const { servicio, repo, plan } = armarSemana([], {
      ...PLAN,
      dotacion: [
        { fecha: SEMANA, franja: CENA, arquetipo: 'MOZO', cantidad: 3 },
        { fecha: SEMANA, franja: BAJA, arquetipo: 'MOZO', cantidad: 2 },
      ],
      turnos: [turnoMozo('e1'), { ...turnoMozo('e2'), franja: BAJA }],
      alertas: [
        {
          tipo: 'FALTANTE_PERSONAL',
          severidad: 'CRITICA',
          descripcion: 'Faltan mozos',
          fecha: SEMANA,
          franja: BAJA,
          arquetipo: 'MOZO',
          cantidad: 2,
        },
        {
          tipo: 'FALTANTE_PERSONAL',
          severidad: 'ADVERTENCIA',
          descripcion: 'Sin fecha',
          fecha: null,
          franja: null,
          arquetipo: null,
          cantidad: null,
        },
      ],
    });
    repo.pronosticosDeSemana.mockResolvedValue([
      { fecha: SEMANA, franja: CENA, cubiertosEstimados: 1 },
      { fecha: SEMANA, franja: BAJA, cubiertosEstimados: 1 },
    ]);
    plan.pronosticosGuardados.mockResolvedValue([previsto(CENA, 10), previsto(BAJA, 500)]);
    const r = await servicio.obtenerAsistente(T, AHORA);
    expect(r.personal.map((p) => p.franja.id)).toEqual([CENA.id]);
    expect(r.planificacion.turnos.map((t) => t.franja.id)).toEqual([CENA.id]);
    expect(r.planificacion.dotacion.map((d) => d.franja.id)).toEqual([CENA.id]);
    expect(r.planificacion.alertas.map((a) => a.descripcion)).toEqual(['Sin fecha']);
    expect(r.pronosticos.map((p) => p.franja.id)).toEqual([CENA.id]);
  });
});

describe('aperturaService.empleadosLibres', () => {
  const JUEVES = '2026-11-05';
  const LUNES = '2026-11-02';
  const horariosDos = [
    { ...ALMUERZO, horaInicio: '12:00', horaFin: '16:00' },
    { ...CENA, horaInicio: '20:00', horaFin: '00:00' },
  ];
  const empleado = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    nombre: `Mozo ${id}`,
    arquetipo: 'MOZO' as const,
    horasSemanalesMax: 48,
    horasYaAsignadas: 0,
    ocupado: new Set<string>(),
    ...extra,
  });
  function armarLibres(
    ctx: Record<string, unknown> = {},
    guardada: Partial<PlanificacionSemana> | null = null,
  ) {
    const repo = repoFalso(contextoCon());
    const plan = planFalso();
    plan.contexto.mockResolvedValue({
      horarios: horariosDos,
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set<string>(),
      capacidadMesas: [],
      reservas: [],
      empleados: [empleado('a'), empleado('b')],
      ...ctx,
    });
    plan.deSemana.mockResolvedValue(guardada ? { ...PLAN, ...guardada } : null);
    return { plan, servicio: armar(repo, plan).servicio };
  }
  const consulta = { fecha: JUEVES, franjaId: CENA.id, arquetipo: 'MOZO' as const };

  it('lee la semana del lunes de la fecha y suma los turnos propios con su horario', async () => {
    const { servicio, plan } = armarLibres();
    plan.turnosPropios.mockResolvedValue([
      {
        empleadoId: 'a',
        fecha: JUEVES,
        franja: ALMUERZO,
        horaInicio: '12:00',
        horaFin: '16:00',
      },
    ]);
    const r = await servicio.empleadosLibres(T, consulta, AHORA);
    expect(plan.contexto).toHaveBeenCalledWith(T, LUNES);
    expect(plan.turnosPropios).toHaveBeenCalledWith(T, LUNES);
    expect(r.libres.map((l) => [l.empleadoId, l.horas, l.otrosServiciosDelDia])).toEqual([
      ['b', 0, []],
      ['a', 4, ['Almuerzo']],
    ]);
  });

  it('sin planificación guardada responde con los turnos de otras sucursales', async () => {
    const { servicio } = armarLibres({ empleados: [empleado('a', { horasYaAsignadas: 48 })] });
    expect(await servicio.empleadosLibres(T, consulta, AHORA)).toEqual({
      libres: [],
      ocupados: 0,
      sinHoras: 1,
    });
  });

  it('un servicio dado de baja responde 404', async () => {
    const { servicio } = armarLibres();
    await expect(
      servicio.empleadosLibres(T, { ...consulta, franjaId: 'f-baja' }, AHORA),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('un día en que la sucursal no abre responde 404', async () => {
    const { servicio } = armarLibres({ diasCierre: ['JUEVES'] });
    await expect(servicio.empleadosLibres(T, consulta, AHORA)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('aperturaService.asignarTurno', () => {
  // Miércoles 4/11 a las 12:00 (Argentina): el almuerzo está en curso.
  const horariosDos = [
    { ...ALMUERZO, horaInicio: '12:00', horaFin: '16:00' },
    { ...CENA, horaInicio: '20:00', horaFin: '00:00' },
  ];
  const vigente = (inicio: string) => ({ ...finalizada(inicio), estado: 'PENDIENTE' as const });
  // 10 reservas de 4 en la cena del lunes 9/11 y la del jueves 5/11 (20:30 en Argentina).
  const reservas = [
    ...Array.from({ length: 10 }, () => vigente('2026-11-09T23:30:00Z')),
    ...Array.from({ length: 10 }, () => vigente('2026-11-05T23:30:00Z')),
  ];
  const pedido = (fecha: string, extra: Record<string, unknown> = {}) => ({
    empleadoId: 'e1',
    fecha,
    franjaId: CENA.id,
    arquetipo: 'MOZO' as const,
    ...extra,
  });

  function armarAsignar(guardada: Partial<PlanificacionSemana> | null, ctx = {}) {
    const repo = repoFalso(contextoCon({ horarios: horariosDos, reservas }));
    const plan = planFalso();
    plan.contexto.mockResolvedValue({
      horarios: horariosDos,
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set<string>(),
      capacidadMesas: [4],
      reservas: [],
      empleados: [],
      ...ctx,
    });
    plan.deSemana.mockResolvedValue(guardada ? { ...PLAN, ...guardada } : null);
    return armar(repo, plan);
  }

  it('semana que viene en borrador: usa el personal del pronóstico guardado y no publica', async () => {
    const { servicio, plan, bus } = armarAsignar({ estado: 'BORRADOR' });
    plan.asignarTurno.mockResolvedValue({ planificacionId: 'pl1', publica: false });
    plan.pronosticosGuardados.mockResolvedValue([
      {
        id: 'pr1',
        fecha: '2026-11-09',
        franja: CENA,
        cubiertosEstimados: 60,
        cubiertosPersonal: 60,
        desvio: 0,
        demanda: [],
      },
    ]);
    await servicio.asignarTurno(T, pedido('2026-11-09'), AHORA);
    expect(plan.asignarTurno).toHaveBeenCalledWith(T, {
      semanaDesde: SEMANA,
      empleadoId: 'e1',
      fecha: '2026-11-09',
      franjaId: CENA.id,
      arquetipo: 'MOZO',
      necesarios: 3,
    });
    expect(bus.publicar).not.toHaveBeenCalled();
  });

  it('semana que viene confirmada: recalcula los necesarios y publica después del commit', async () => {
    const { servicio, plan, bus } = armarAsignar({ estado: 'CONFIRMADA' });
    let resolver!: (r: { planificacionId: string; publica: boolean }) => void;
    plan.asignarTurno.mockReturnValue(new Promise((r) => (resolver = r)));
    const promesa = servicio.asignarTurno(T, pedido('2026-11-09'), AHORA);
    await new Promise((r) => setImmediate(r));
    expect(bus.publicar).not.toHaveBeenCalled();
    resolver({ planificacionId: 'pl1', publica: true });
    await promesa;
    const { necesarios } = plan.asignarTurno.mock.calls[0]![1];
    expect(necesarios).toBeGreaterThanOrEqual(2);
    expect(bus.publicar).toHaveBeenCalledWith({
      tipo: 'TURNO_ASIGNADO',
      sucursalId: 's1',
      planificacionId: 'pl1',
    });
  });

  it('si el repositorio falla, no publica', async () => {
    const { servicio, plan, bus } = armarAsignar({ estado: 'CONFIRMADA' });
    plan.asignarTurno.mockRejectedValue(Object.assign(new Error('x'), { status: 409 }));
    await expect(servicio.asignarTurno(T, pedido('2026-11-09'), AHORA)).rejects.toMatchObject({
      status: 409,
    });
    expect(bus.publicar).not.toHaveBeenCalled();
  });

  it('semana en curso confirmada: recalcula los necesarios del servicio', async () => {
    const { servicio, plan, bus } = armarAsignar({
      estado: 'CONFIRMADA',
      semanaDesde: '2026-11-02',
    });
    await servicio.asignarTurno(T, pedido('2026-11-05'), AHORA);
    expect(plan.asignarTurno.mock.calls[0]![1]).toMatchObject({ semanaDesde: '2026-11-02' });
    expect(plan.asignarTurno.mock.calls[0]![1].necesarios).toBeGreaterThanOrEqual(2);
    expect(bus.publicar).toHaveBeenCalledTimes(1);
  });

  it('semana en curso en borrador responde 409; sin planificación, 404', async () => {
    const borrador = armarAsignar({ estado: 'BORRADOR' });
    await expect(
      borrador.servicio.asignarTurno(T, pedido('2026-11-05'), AHORA),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Los turnos de esta semana no están confirmados.',
    });
    const sin = armarAsignar(null);
    await expect(sin.servicio.asignarTurno(T, pedido('2026-11-05'), AHORA)).rejects.toMatchObject({
      status: 404,
    });
    expect(borrador.plan.asignarTurno).not.toHaveBeenCalled();
  });

  it('un servicio que ya empezó responde 409', async () => {
    const { servicio, plan } = armarAsignar({ estado: 'CONFIRMADA' });
    await expect(
      servicio.asignarTurno(T, pedido('2026-11-04', { franjaId: ALMUERZO.id }), AHORA),
    ).rejects.toMatchObject({ status: 409, message: 'El servicio ya empezó.' });
    expect(plan.asignarTurno).not.toHaveBeenCalled();
  });

  it('una fecha fuera de las dos semanas, un servicio dado de baja o un día cerrado responden 404', async () => {
    const { servicio, plan } = armarAsignar({ estado: 'CONFIRMADA' });
    await expect(servicio.asignarTurno(T, pedido('2026-11-16'), AHORA)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      servicio.asignarTurno(T, pedido('2026-11-09', { franjaId: 'f-baja' }), AHORA),
    ).rejects.toMatchObject({ status: 404 });
    const cerrado = armarAsignar({ estado: 'CONFIRMADA' }, { diasCierre: ['LUNES'] });
    await expect(
      cerrado.servicio.asignarTurno(T, pedido('2026-11-09'), AHORA),
    ).rejects.toMatchObject({
      status: 404,
    });
    expect(plan.asignarTurno).not.toHaveBeenCalled();
  });
});

// El personal necesario se calcula igual en las tres rutas: el pronóstico reparte
// los platos entre todas las fechas que recibe, así que hay que pasarle siempre
// las mismas.
describe('aperturaService: personal necesario consistente', () => {
  const horariosDos = [
    { ...ALMUERZO, horaInicio: '12:00', horaFin: '16:00' },
    { ...CENA, horaInicio: '20:00', horaFin: '00:00' },
  ];
  const items = Array.from({ length: 30 }, (_, i) => ({
    id: `p${i}`,
    nombre: `Plato ${i}`,
    precio: 10,
    deCocina: true,
  }));
  const vigente = (inicio: string, personas: number) => ({
    ...finalizada(inicio),
    estado: 'PENDIENTE' as const,
    cantidadPersonas: personas,
  });
  // Una reserva por cena (20:30 en Argentina) en las dos semanas: cada servicio
  // reparte pocos platos, y sumados cambian al repartirlos entre más fechas.
  const reservas = [
    '2026-11-04',
    '2026-11-05',
    '2026-11-06',
    '2026-11-07',
    '2026-11-08',
    '2026-11-09',
    '2026-11-10',
    '2026-11-11',
    '2026-11-12',
    '2026-11-13',
    '2026-11-14',
    '2026-11-15',
  ].map((fecha) => vigente(`${fecha}T23:30:00Z`, 3));
  const CONFIG_COCINA = { cubiertosPorMozo: 20, platosPorCocineroHora: 3 };

  function armarSemana(semanaDesde: string) {
    const repo = repoFalso(
      contextoCon({ horarios: horariosDos, reservas, items, capacidadMesas: [4] }),
      CONFIG_COCINA,
    );
    const plan = planFalso();
    plan.contexto.mockResolvedValue({
      horarios: horariosDos,
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set(items.map((i) => i.id)),
      capacidadMesas: [4],
      reservas: [],
      empleados: [],
    });
    plan.deSemana.mockResolvedValue({ ...PLAN, estado: 'CONFIRMADA', semanaDesde });
    return { plan, servicio: armar(repo, plan).servicio };
  }
  const pedidoCocina = (fecha: string) => ({
    empleadoId: 'e1',
    fecha,
    franjaId: CENA.id,
    arquetipo: 'COCINERO' as const,
  });

  it('semana siguiente confirmada: asignarTurno recibe los necesarios que muestra el asistente', async () => {
    const { plan, servicio } = armarSemana(SEMANA);
    const mostrados = (await servicio.obtenerAsistente(T, AHORA)).personal.filter(
      (p) => p.arquetipo === 'COCINERO' && p.franja.id === CENA.id,
    );
    expect(mostrados.length).toBeGreaterThan(1);
    for (const p of mostrados) {
      plan.asignarTurno.mockClear();
      await servicio.asignarTurno(T, pedidoCocina(p.fecha), AHORA);
      expect(plan.asignarTurno.mock.calls[0]![1].necesarios).toBe(p.necesarios);
    }
  });

  it('semana en curso: asignarTurno recibe los necesarios que muestra la semana en curso', async () => {
    const { plan, servicio } = armarSemana('2026-11-02');
    const curso = await servicio.semanaEnCurso(T, AHORA);
    const porVenir = curso.servicios.filter(
      (s) => s.estado === 'POR_VENIR' && s.franja.id === CENA.id,
    );
    expect(porVenir.length).toBeGreaterThan(1);
    for (const s of porVenir) {
      plan.asignarTurno.mockClear();
      await servicio.asignarTurno(T, pedidoCocina(s.fecha), AHORA);
      expect(plan.asignarTurno.mock.calls[0]![1].necesarios).toBe(
        s.personal.find((p) => p.arquetipo === 'COCINERO')!.necesarios,
      );
    }
  });
});
