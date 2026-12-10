import type { ConfiguracionApertura, PlanificacionSemana } from '@pgim/shared';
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
    contexto: jest.fn(),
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
    const alerta = (fecha: string | null) => ({ id: `a-${fecha}`, fecha });
    plan.deSemana.mockResolvedValue({
      ...PLAN,
      alertas: [alerta(SEMANA), alerta(martes), alerta(null)],
      turnos: [{ fecha: SEMANA }, { fecha: martes }],
      dotacion: [{ fecha: SEMANA }, { fecha: martes }],
    });
    const res = await servicio.obtenerAsistente(T, AHORA);
    expect(res.pronosticos).toEqual([{ fecha: SEMANA }]);
    expect(res.planificacion.alertas).toEqual([alerta(SEMANA), alerta(null)]);
    expect(res.planificacion.turnos).toEqual([{ fecha: SEMANA }]);
    expect(res.planificacion.dotacion).toEqual([{ fecha: SEMANA }]);
  });

  it('con una planificación existente la devuelve sin recalcular', async () => {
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
        const items = [{ id: 'pizza', nombre: 'Pizza', precio: 1000 }];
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
