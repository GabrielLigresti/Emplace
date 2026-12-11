import request from 'supertest';
import { createApp } from '../app';
import { firmarToken } from '../lib/jwt';
import { cookieConPermisos } from '../test/sesion-falsa';
import { IDS } from '../test/fake-usuarios';

jest.mock('../repositories/usuario.repository', () => ({
  usuarioRepository: { findCredencialesByEmail: jest.fn(), findSesionById: jest.fn() },
}));

const CONFIG = { cubiertosPorMozo: 20, platosPorCocineroHora: 12 };

jest.mock('../repositories/apertura.repository', () => ({
  aperturaRepository: {
    obtenerConfiguracion: jest.fn(),
    actualizarConfiguracion: jest.fn(),
    contextoPronostico: jest.fn(),
    contarReservasNuevas: jest.fn(),
    pronosticosDeSemana: jest.fn(),
  },
}));

jest.mock('../repositories/planificacion.repository', () => ({
  planificacionRepository: {
    planificar: jest.fn(),
    reemplazarYPlanificar: jest.fn(),
    confirmar: jest.fn(),
    confirmarSemana: jest.fn(),
    deSemana: jest.fn(),
    turnosPropios: jest.fn(),
    contexto: jest.fn(),
    pronosticosGuardados: jest.fn(),
    asignarTurno: jest.fn(),
  },
}));

const repo = jest.requireMock('../repositories/apertura.repository').aperturaRepository;
const planRepo = jest.requireMock(
  '../repositories/planificacion.repository',
).planificacionRepository;
const ID = '0190b4b0-0000-7000-8000-000000000001';
const PLAN = {
  id: 'pl1',
  estado: 'BORRADOR',
  semanaDesde: '2026-01-05',
  generadaEn: '2026-01-01T12:00:00.000Z',
  confirmadaEn: null,
  turnos: [],
  alertas: [],
  dotacion: [],
};

describe('/api/apertura', () => {
  const app = createApp();
  const cookie = () => cookieConPermisos(['apertura.consultar']);

  beforeEach(() => {
    jest.clearAllMocks();
    repo.obtenerConfiguracion.mockResolvedValue(CONFIG);
    repo.actualizarConfiguracion.mockResolvedValue(CONFIG);
    repo.contextoPronostico.mockResolvedValue({
      reservas: [],
      reservasRestaurante: [],
      horarios: [],
      diasCierre: [],
      items: [],
      capacidadMesas: [],
      hermana: null,
    });
    repo.contarReservasNuevas.mockResolvedValue(3);
    repo.pronosticosDeSemana.mockResolvedValue([]);
    planRepo.deSemana.mockResolvedValue(null);
    planRepo.pronosticosGuardados.mockResolvedValue([]);
    planRepo.contexto.mockResolvedValue({
      horarios: [],
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set(),
      capacidadMesas: [],
      reservas: [],
      empleados: [],
    });
  });

  it('sin sesión responde 401', async () => {
    await request(app).get('/api/apertura/pronostico').expect(401);
  });

  it('sin apertura.consultar responde 403', async () => {
    await request(app)
      .get('/api/apertura/configuracion')
      .set('Cookie', cookieConPermisos(['pedido.ver']))
      .expect(403);
  });

  it('sin sucursal de trabajo responde 409', async () => {
    cookieConPermisos(['apertura.consultar']);
    const sinSucursal = `sesion=${firmarToken({ usuarioId: IDS.admin, sucursalId: null })}`;
    await request(app).get('/api/apertura/configuracion').set('Cookie', sinSucursal).expect(409);
  });

  it('GET /pronostico de una sucursal sin servicios ni reservas planifica y responde', async () => {
    planRepo.deSemana.mockResolvedValueOnce(null).mockResolvedValueOnce(PLAN);
    const res = await request(app)
      .get('/api/apertura/pronostico')
      .set('Cookie', cookie())
      .expect(200);
    expect(res.body).toMatchObject({
      semanasHistorial: 0,
      reservasNuevas: 3,
      pronosticos: [],
      planificacion: { id: 'pl1' },
    });
    expect(res.body.progreso).toBeUndefined();
    expect(planRepo.planificar).toHaveBeenCalledTimes(1);
  });

  it('GET /pronostico con la semana ya planificada no recalcula', async () => {
    planRepo.deSemana.mockResolvedValue(PLAN);
    await request(app).get('/api/apertura/pronostico').set('Cookie', cookie()).expect(200);
    expect(planRepo.planificar).not.toHaveBeenCalled();
  });

  it('POST /pronostico/regenerar planifica de nuevo', async () => {
    planRepo.deSemana.mockResolvedValueOnce(null).mockResolvedValueOnce(PLAN);
    await request(app)
      .post('/api/apertura/pronostico/regenerar')
      .set('Cookie', cookieConPermisos(['turno.planificar']))
      .expect(200);
    expect(planRepo.reemplazarYPlanificar).toHaveBeenCalledTimes(1);
  });

  it('regenerar pide turno.planificar: apertura.consultar no alcanza', async () => {
    await request(app)
      .post('/api/apertura/pronostico/regenerar')
      .set('Cookie', cookie())
      .expect(403);
    expect(planRepo.reemplazarYPlanificar).not.toHaveBeenCalled();
  });

  it('GET /pronostico sigue pidiendo apertura.consultar', async () => {
    await request(app)
      .get('/api/apertura/pronostico')
      .set('Cookie', cookieConPermisos(['turno.planificar']))
      .expect(403);
  });

  it('confirmar pide turno.planificar', async () => {
    await request(app)
      .post(`/api/apertura/planificacion/${ID}/confirmar`)
      .set('Cookie', cookie())
      .expect(403);
    expect(planRepo.confirmarSemana).not.toHaveBeenCalled();
  });

  it('confirmar con un id que no es uuid responde 400', async () => {
    await request(app)
      .post('/api/apertura/planificacion/abc/confirmar')
      .set('Cookie', cookieConPermisos(['turno.planificar']))
      .expect(400);
    expect(planRepo.confirmarSemana).not.toHaveBeenCalled();
  });

  it('confirmar devuelve la planificación confirmada de la sucursal de trabajo', async () => {
    planRepo.confirmarSemana.mockResolvedValue('2026-11-09');
    planRepo.deSemana.mockResolvedValue({ id: ID, estado: 'CONFIRMADA' });
    const res = await request(app)
      .post(`/api/apertura/planificacion/${ID}/confirmar`)
      .set('Cookie', cookieConPermisos(['turno.planificar']))
      .expect(200);
    expect(res.body).toMatchObject({ id: ID, estado: 'CONFIRMADA' });
    expect(planRepo.confirmarSemana).toHaveBeenCalledWith(
      { restauranteId: IDS.restaurante, sucursalId: IDS.centro },
      ID,
      expect.any(Date),
    );
  });

  it('GET /semana-en-curso sin apertura.consultar responde 403', async () => {
    await request(app)
      .get('/api/apertura/semana-en-curso')
      .set('Cookie', cookieConPermisos(['pedido.ver']))
      .expect(403);
  });

  it('GET /semana-en-curso usa la sucursal de trabajo y no escribe', async () => {
    planRepo.contexto.mockResolvedValue({
      horarios: [],
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set(),
      capacidadMesas: [],
      reservas: [],
      empleados: [],
    });
    const res = await request(app)
      .get('/api/apertura/semana-en-curso')
      .set('Cookie', cookie())
      .expect(200);
    expect(res.body).toMatchObject({ servicios: [], faltantesStock: [] });
    expect(repo.contextoPronostico).toHaveBeenCalledWith(
      IDS.restaurante,
      IDS.centro,
      expect.any(Date),
    );
    expect(planRepo.deSemana).toHaveBeenCalledWith(
      { restauranteId: IDS.restaurante, sucursalId: IDS.centro },
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    );
    expect(planRepo.planificar).not.toHaveBeenCalled();
  });

  it('GET /configuracion devuelve la configuración', async () => {
    await request(app)
      .get('/api/apertura/configuracion')
      .set('Cookie', cookie())
      .expect(200, CONFIG);
    expect(repo.obtenerConfiguracion).toHaveBeenCalledWith(IDS.restaurante, IDS.centro, undefined);
  });

  it('PUT /configuracion inválida responde 400', async () => {
    await request(app)
      .put('/api/apertura/configuracion')
      .set('Cookie', cookie())
      .send({ ...CONFIG, cubiertosPorMozo: 0 })
      .expect(400);
    expect(repo.actualizarConfiguracion).not.toHaveBeenCalled();
  });

  it('PUT /configuracion válida guarda y devuelve', async () => {
    const nueva = { ...CONFIG, cubiertosPorMozo: 25 };
    repo.actualizarConfiguracion.mockResolvedValue(nueva);
    await request(app)
      .put('/api/apertura/configuracion')
      .set('Cookie', cookie())
      .send(nueva)
      .expect(200, nueva);
    expect(repo.actualizarConfiguracion).toHaveBeenCalledWith(IDS.restaurante, IDS.centro, nueva);
  });

  it('sin configuración responde 404', async () => {
    repo.obtenerConfiguracion.mockResolvedValue(null);
    await request(app).get('/api/apertura/configuracion').set('Cookie', cookie()).expect(404);
  });
});

describe('GET /api/apertura/turnos/libres', () => {
  const app = createApp();
  const FRANJA = '0190b4b0-0000-7000-8000-0000000000f1';
  const consulta = `fecha=2026-11-05&franjaId=${FRANJA}&arquetipo=MOZO`;
  const cookie = () => cookieConPermisos(['turno.planificar']);

  beforeEach(() => {
    jest.clearAllMocks();
    planRepo.deSemana.mockResolvedValue(null);
    planRepo.turnosPropios.mockResolvedValue([]);
    planRepo.contexto.mockResolvedValue({
      horarios: [{ id: FRANJA, nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' }],
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set(),
      capacidadMesas: [],
      reservas: [],
      empleados: [
        {
          id: 'e1',
          nombre: 'Ana',
          arquetipo: 'MOZO',
          horasSemanalesMax: 48,
          horasYaAsignadas: 0,
          ocupado: new Set(),
        },
      ],
    });
  });

  it('sin turno.planificar responde 403', async () => {
    await request(app)
      .get(`/api/apertura/turnos/libres?${consulta}`)
      .set('Cookie', cookieConPermisos(['apertura.consultar']))
      .expect(403);
  });

  it('arquetipo inválido responde 400', async () => {
    await request(app)
      .get(`/api/apertura/turnos/libres?fecha=2026-11-05&franjaId=${FRANJA}&arquetipo=CAJERO`)
      .set('Cookie', cookie())
      .expect(400);
  });

  it('lista los libres de la sucursal de trabajo', async () => {
    const res = await request(app)
      .get(`/api/apertura/turnos/libres?${consulta}`)
      .set('Cookie', cookie())
      .expect(200);
    expect(res.body).toMatchObject({ libres: [{ empleadoId: 'e1', horas: 0 }], ocupados: 0 });
    expect(planRepo.contexto).toHaveBeenCalledWith(
      { restauranteId: IDS.restaurante, sucursalId: IDS.centro },
      '2026-11-02',
    );
  });

  it('un servicio dado de baja responde 404', async () => {
    await request(app)
      .get(
        `/api/apertura/turnos/libres?fecha=2026-11-05&franjaId=0190b4b0-0000-7000-8000-0000000000f2&arquetipo=MOZO`,
      )
      .set('Cookie', cookie())
      .expect(404);
  });
});

describe('POST /api/apertura/turnos', () => {
  const app = createApp();
  const FRANJA = '0190b4b0-0000-7000-8000-0000000000f1';
  const EMPLEADO = '0190b4b0-0000-7000-8000-0000000000e1';
  const cuerpo = { empleadoId: EMPLEADO, fecha: '2026-11-05', franjaId: FRANJA, arquetipo: 'MOZO' };
  const cookie = () => cookieConPermisos(['turno.planificar']);

  // La ruta usa el reloj real: se fija solo Date (un miércoles) y el resto sigue andando.
  beforeAll(() => {
    jest.useFakeTimers({
      now: new Date('2026-11-04T15:00:00Z'),
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });
  afterAll(() => jest.useRealTimers());

  beforeEach(() => {
    jest.clearAllMocks();
    planRepo.asignarTurno.mockResolvedValue({ planificacionId: 'pl1', publica: true });
    planRepo.deSemana.mockResolvedValue({
      ...PLAN,
      estado: 'CONFIRMADA',
      semanaDesde: '2026-11-02',
    });
    repo.obtenerConfiguracion.mockResolvedValue(CONFIG);
    repo.contextoPronostico.mockResolvedValue({
      reservas: [],
      reservasRestaurante: [],
      horarios: [],
      diasCierre: [],
      items: [],
      capacidadMesas: [],
      hermana: null,
    });
    planRepo.contexto.mockResolvedValue({
      horarios: [{ id: FRANJA, nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' }],
      diasCierre: [],
      recetas: new Map(),
      existencias: new Map(),
      conReceta: new Set(),
      capacidadMesas: [],
      reservas: [],
      empleados: [],
    });
  });

  it('asigna y responde 204', async () => {
    await request(app)
      .post('/api/apertura/turnos')
      .set('Cookie', cookie())
      .send(cuerpo)
      .expect(204);
    expect(planRepo.asignarTurno).toHaveBeenCalledTimes(1);
  });

  it('sin turno.planificar responde 403', async () => {
    await request(app)
      .post('/api/apertura/turnos')
      .set('Cookie', cookieConPermisos(['apertura.consultar']))
      .send(cuerpo)
      .expect(403);
  });

  it('sin franjaId responde 400', async () => {
    await request(app)
      .post('/api/apertura/turnos')
      .set('Cookie', cookie())
      .send({ ...cuerpo, franjaId: undefined })
      .expect(400);
  });

  it('una fecha que no existe responde 400', async () => {
    await request(app)
      .post('/api/apertura/turnos')
      .set('Cookie', cookie())
      .send({ ...cuerpo, fecha: '2026-13-45' })
      .expect(400);
    await request(app)
      .get(`/api/apertura/turnos/libres?fecha=2026-13-45&franjaId=${FRANJA}&arquetipo=MOZO`)
      .set('Cookie', cookie())
      .expect(400);
  });
});
