import request from 'supertest';
import { createApp } from '../app';
import { fechaDe, iniciosDelDia, sumarDias } from '../domain/franjas/franjas';
import { IDS } from '../test/fake-usuarios';
import { cookieConPermisos, cookieDeComensal } from '../test/sesion-falsa';

jest.mock('../repositories/usuario.repository', () => ({
  usuarioRepository: { findCredencialesByEmail: jest.fn(), findSesionById: jest.fn() },
}));

jest.mock('../repositories/reserva.repository', () => ({
  reservaRepository: {
    buscarSucursalReservable: jest.fn(),
    listarMesasActivas: jest.fn(),
    mesasOcupadas: jest.fn().mockResolvedValue([]),
    comensalTieneReservaEn: jest.fn().mockResolvedValue(false),
    crear: jest.fn(),
    buscarDelComensal: jest.fn(),
    listarDelComensal: jest.fn().mockResolvedValue([]),
    cambiarEstado: jest.fn(),
    listarPanel: jest
      .fn()
      .mockResolvedValue({ filas: [], total: 0, pagina: 1, porPagina: 25, conteos: {} }),
    buscarEnSucursal: jest.fn(),
    activar: jest.fn().mockResolvedValue({ resultado: 'ACTIVADA', abiertaEn: new Date() }),
    cerrar: jest.fn(),
  },
}));

const MESA = '01900000-0000-7000-8000-000000000041';
const RESERVA = '01900000-0000-7000-8000-000000000051';

// Las 20:00 de mañana: el test no depende de la fecha en que corre.
const manana = sumarDias(fechaDe(new Date()), 1);
const inicio = iniciosDelDia(manana, '12:00', '00:00')[8]!;

describe('/api/comensal (reservas)', () => {
  const app = createApp();
  const { reservaRepository } = jest.requireMock('../repositories/reserva.repository');

  beforeEach(() => {
    reservaRepository.buscarSucursalReservable.mockResolvedValue({
      id: IDS.centro,
      nombre: 'Centro',
      restauranteId: IDS.restaurante,
      toleranciaNoShowMin: 15,
      franjas: [{ id: 'f', nombre: 'Servicio', horaInicio: '12:00', horaFin: '00:00', orden: 0 }],
      diasCierre: [],
    });
    reservaRepository.listarMesasActivas.mockResolvedValue([
      { id: MESA, numero: 1, capacidad: 4, posX: 10, posY: 15, activa: true },
    ]);
    reservaRepository.crear.mockImplementation(async (d: Record<string, unknown>) => ({
      ...d,
      id: RESERVA,
      sucursalNombre: 'Centro',
      restauranteId: 'rest',
      restauranteNombre: 'Resto',
      mesaNumero: 1,
      estado: 'PENDIENTE',
      motivoCancelacion: null,
      toleranciaNoShowMin: 15,
    }));
  });

  it('sin cookie responde 401', async () => {
    expect((await request(app).get('/api/comensal/reservas')).status).toBe(401);
  });

  it('un empleado no entra (403)', async () => {
    const res = await request(app)
      .get('/api/comensal/reservas')
      .set('Cookie', cookieConPermisos(['reserva.ver']));
    expect(res.status).toBe(403);
  });

  it('valida el formato de la fecha', async () => {
    const res = await request(app)
      .get(`/api/comensal/sucursales/${IDS.centro}/franjas?fecha=30-10-2026&personas=2`)
      .set('Cookie', cookieDeComensal());
    expect(res.status).toBe(400);
  });

  it('valida la cantidad de personas', async () => {
    const res = await request(app)
      .get(`/api/comensal/sucursales/${IDS.centro}/franjas?fecha=${manana}&personas=0`)
      .set('Cookie', cookieDeComensal());
    expect(res.status).toBe(400);
  });

  it('lista las franjas de mañana', async () => {
    const res = await request(app)
      .get(`/api/comensal/sucursales/${IDS.centro}/franjas?fecha=${manana}&personas=2`)
      .set('Cookie', cookieDeComensal());
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(12);
  });

  it('un día de cierre no ofrece franjas y reservar responde 400', async () => {
    const { buscarSucursalReservable } = reservaRepository;
    const sucursal = await buscarSucursalReservable();
    buscarSucursalReservable.mockResolvedValue({
      ...sucursal,
      diasCierre: ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO'],
    });

    const franjas = await request(app)
      .get(`/api/comensal/sucursales/${IDS.centro}/franjas?fecha=${manana}&personas=2`)
      .set('Cookie', cookieDeComensal());
    expect(franjas.status).toBe(200);
    expect(franjas.body).toEqual([]);

    const res = await request(app)
      .post('/api/comensal/reservas')
      .set('Cookie', cookieDeComensal())
      .send({ sucursalId: IDS.centro, inicio: inicio.toISOString(), personas: 2, mesaId: MESA });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('La sucursal no abre ese día');
    expect(reservaRepository.crear).not.toHaveBeenCalled();
  });

  it('valida el cuerpo de la reserva', async () => {
    const res = await request(app)
      .post('/api/comensal/reservas')
      .set('Cookie', cookieDeComensal())
      .send({ sucursalId: 'x' });
    expect(res.status).toBe(400);
  });

  it('un comensal reserva con datos válidos (201)', async () => {
    const res = await request(app)
      .post('/api/comensal/reservas')
      .set('Cookie', cookieDeComensal())
      .send({ sucursalId: IDS.centro, inicio: inicio.toISOString(), personas: 2, mesaId: MESA });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: RESERVA, mesa: { numero: 1 }, estado: 'PENDIENTE' });
    expect(reservaRepository.crear).toHaveBeenCalledWith(
      expect.objectContaining({ comensalId: IDS.comensal }),
      expect.any(Function),
    );
  });

  it('valida el id al cancelar', async () => {
    const res = await request(app)
      .post('/api/comensal/reservas/no-es-uuid/cancelar')
      .set('Cookie', cookieDeComensal());
    expect(res.status).toBe(400);
  });
});

describe('/api/reservas (panel)', () => {
  const app = createApp();
  const { reservaRepository } = jest.requireMock('../repositories/reserva.repository');

  it('sin reserva.ver responde 403', async () => {
    const res = await request(app)
      .get('/api/reservas')
      .set('Cookie', cookieConPermisos(['menu.ver']));
    expect(res.status).toBe(403);
  });

  it('con reserva.ver lista las reservas de la sucursal de trabajo, paginadas', async () => {
    const res = await request(app)
      .get('/api/reservas?pagina=2')
      .set('Cookie', cookieConPermisos(['reserva.ver']));
    expect(res.status).toBe(200);
    expect(reservaRepository.listarPanel).toHaveBeenCalledWith(
      IDS.restaurante,
      IDS.centro,
      expect.objectContaining({ pagina: 2 }),
    );
  });

  it('filtra por estado y rechaza un estado inválido', async () => {
    const cookie = cookieConPermisos(['reserva.ver']);
    const ok = await request(app).get('/api/reservas?estado=ACTIVA').set('Cookie', cookie);
    expect(ok.status).toBe(200);
    expect(reservaRepository.listarPanel).toHaveBeenLastCalledWith(
      IDS.restaurante,
      IDS.centro,
      expect.objectContaining({ estado: 'ACTIVA' }),
    );
    const mal = await request(app).get('/api/reservas?estado=EN_CURSO').set('Cookie', cookie);
    expect(mal.status).toBe(400);
  });

  it('valida el rango de fechas', async () => {
    const res = await request(app)
      .get('/api/reservas?desde=hoy')
      .set('Cookie', cookieConPermisos(['reserva.ver']));
    expect(res.status).toBe(400);
  });

  it('activar sin reserva.activar responde 403', async () => {
    const res = await request(app)
      .post(`/api/reservas/${RESERVA}/activar`)
      .set('Cookie', cookieConPermisos(['reserva.ver']));
    expect(res.status).toBe(403);
  });

  it('con reserva.activar activa una reserva dentro de la ventana', async () => {
    // Empieza en 10 minutos: el test no depende de la hora en que corre.
    reservaRepository.buscarEnSucursal.mockResolvedValue({
      id: RESERVA,
      sucursalId: IDS.centro,
      sucursalNombre: 'Centro',
      restauranteId: 'rest',
      restauranteNombre: 'Resto',
      comensalId: IDS.comensal,
      mesaId: MESA,
      mesaNumero: 1,
      inicio: new Date(Date.now() + 10 * 60 * 1000),
      cantidadPersonas: 2,
      modoAsignacion: 'MANUAL',
      estado: 'PENDIENTE',
      toleranciaNoShowMin: 15,
      comensalNombre: 'Carlos',
      comensalTelefono: null,
    });

    const res = await request(app)
      .post(`/api/reservas/${RESERVA}/activar`)
      .set('Cookie', cookieConPermisos(['reserva.activar']));

    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('ACTIVA');
    expect(reservaRepository.buscarEnSucursal).toHaveBeenCalledWith(
      IDS.restaurante,
      IDS.centro,
      RESERVA,
    );
  });

  const pendienteEn = (minutos: number) => ({
    id: RESERVA,
    sucursalId: IDS.centro,
    sucursalNombre: 'Centro',
    restauranteId: 'rest',
    restauranteNombre: 'Resto',
    comensalId: IDS.comensal,
    mesaId: MESA,
    mesaNumero: 1,
    inicio: new Date(Date.now() + minutos * 60 * 1000),
    cantidadPersonas: 2,
    modoAsignacion: 'MANUAL',
    estado: 'PENDIENTE',
    toleranciaNoShowMin: 15,
    comensalNombre: 'Carlos',
    comensalTelefono: null,
  });

  it('a 45 minutos sin cuerpo responde 409 y con antesDeHora activa', async () => {
    reservaRepository.buscarEnSucursal.mockResolvedValue(pendienteEn(45));
    const ruta = `/api/reservas/${RESERVA}/activar`;
    const cookie = cookieConPermisos(['reserva.activar']);

    const sinCuerpo = await request(app).post(ruta).set('Cookie', cookie);
    expect(sinCuerpo.status).toBe(409);

    const anticipada = await request(app)
      .post(ruta)
      .set('Cookie', cookie)
      .send({ antesDeHora: true });
    expect(anticipada.status).toBe(200);
    expect(anticipada.body.estado).toBe('ACTIVA');
  });

  it('rechaza antesDeHora que no es booleano (400)', async () => {
    await request(app)
      .post(`/api/reservas/${RESERVA}/activar`)
      .set('Cookie', cookieConPermisos(['reserva.activar']))
      .send({ antesDeHora: 'si' })
      .expect(400);
  });

  it('antesDeHora con solo reserva.ver responde 403', async () => {
    await request(app)
      .post(`/api/reservas/${RESERVA}/activar`)
      .set('Cookie', cookieConPermisos(['reserva.ver']))
      .send({ antesDeHora: true })
      .expect(403);
  });

  const activa = () => ({
    id: RESERVA,
    sucursalId: IDS.centro,
    sucursalNombre: 'Centro',
    restauranteId: 'rest',
    restauranteNombre: 'Resto',
    comensalId: IDS.comensal,
    mesaId: MESA,
    mesaNumero: 1,
    inicio: new Date(Date.now() - 10 * 60 * 1000),
    cantidadPersonas: 2,
    modoAsignacion: 'MANUAL',
    estado: 'ACTIVA',
    toleranciaNoShowMin: 15,
    comensalNombre: 'Carlos',
    comensalTelefono: null,
  });

  it('cerrar sin mesa.cerrar responde 403', async () => {
    await request(app)
      .post(`/api/reservas/${RESERVA}/cerrar`)
      .set('Cookie', cookieConPermisos(['reserva.activar']))
      .send({})
      .expect(403);
  });

  it('un cierre bloqueado devuelve el detalle para la pantalla', async () => {
    reservaRepository.buscarEnSucursal.mockResolvedValue(activa());
    reservaRepository.cerrar.mockResolvedValue({
      resultado: 'BLOQUEADA',
      bloqueo: { saldoPendiente: 600 },
    });

    const res = await request(app)
      .post(`/api/reservas/${RESERVA}/cerrar`)
      .set('Cookie', cookieConPermisos(['mesa.cerrar']))
      .send({});

    expect(res.status).toBe(409);
    expect(res.body.detalles).toEqual({ saldoPendiente: 600 });
    expect(reservaRepository.cerrar).toHaveBeenCalledWith(
      IDS.restaurante,
      IDS.centro,
      RESERVA,
      false,
    );
  });

  it('cancelar desde el panel sin reserva.activar responde 403', async () => {
    await request(app)
      .post(`/api/reservas/${RESERVA}/cancelar`)
      .set('Cookie', cookieConPermisos(['reserva.ver', 'mesa.cerrar']))
      .expect(403);
  });
});
