import request from 'supertest';
import type { CodigoPermiso } from '@pgim/shared';
import { createApp } from '../app';
import { IDS } from '../test/fake-usuarios';
import { cookieConPermisos } from '../test/sesion-falsa';

jest.mock('../repositories/usuario.repository', () => ({
  usuarioRepository: { findCredencialesByEmail: jest.fn(), findSesionById: jest.fn() },
}));
jest.mock('../repositories/sucursal.repository', () => ({
  sucursalRepository: {
    existeNombre: jest.fn().mockResolvedValue(false),
    existeMenu: jest.fn().mockResolvedValue(true),
    buscar: jest.fn(),
    contarActivas: jest.fn(),
    crear: jest.fn(),
    actualizar: jest.fn(),
    reservasPendientesFuturas: jest.fn().mockResolvedValue([]),
    actualizarCancelando: jest.fn(),
  },
}));

// Casos que se resuelven en la cadena de middleware, antes de llegar a la base.
const ABM: { ruta: string; modulo: string }[] = [
  { ruta: '/api/sucursales', modulo: 'sucursal' },
  { ruta: '/api/roles', modulo: 'rol' },
  { ruta: '/api/personal', modulo: 'personal' },
  { ruta: '/api/insumos', modulo: 'insumo' },
  { ruta: '/api/categorias', modulo: 'menu' },
  { ruta: '/api/platos', modulo: 'menu' },
  { ruta: '/api/menus', modulo: 'menu' },
];

const ID = '01900000-0000-7000-8000-000000000011';

describe.each(ABM)('$ruta', ({ ruta, modulo }) => {
  const permiso = (accion: string) => `${modulo}.${accion}` as CodigoPermiso;
  const app = createApp();

  it('sin cookie responde 401', async () => {
    const res = await request(app).get(ruta);

    expect(res.status).toBe(401);
  });

  it('sin el permiso de lectura responde 403', async () => {
    const res = await request(app).get(ruta).set('Cookie', cookieConPermisos([]));

    expect(res.status).toBe(403);
  });

  it('dar de alta sin permiso de alta responde 403 aunque pueda ver', async () => {
    const res = await request(app)
      .post(ruta)
      .set('Cookie', cookieConPermisos([permiso('ver')]))
      .send({});

    expect(res.status).toBe(403);
  });

  it('con datos inválidos responde 400', async () => {
    const res = await request(app)
      .post(ruta)
      .set('Cookie', cookieConPermisos([permiso('crear')]))
      .send({ nombre: '' });

    expect(res.status).toBe(400);
    expect(typeof res.body.error).toBe('string');
  });

  it('con un id mal formado responde 400', async () => {
    const res = await request(app)
      .delete(`${ruta}/no-es-uuid`)
      .set('Cookie', cookieConPermisos([permiso('eliminar')]));

    expect(res.status).toBe(400);
  });

  it('dar de baja sin permiso responde 403', async () => {
    const res = await request(app)
      .delete(`${ruta}/${ID}`)
      .set('Cookie', cookieConPermisos([permiso('ver'), permiso('editar')]));

    expect(res.status).toBe(403);
  });
});

describe('POST /api/menus/:id/platos', () => {
  const app = createApp();

  it('sin permiso de edición responde 403 aunque pueda crear', async () => {
    const res = await request(app)
      .post(`/api/menus/${ID}/platos`)
      .set('Cookie', cookieConPermisos(['menu.ver', 'menu.crear']))
      .send({ platoId: ID });

    expect(res.status).toBe(403);
  });

  it('sin un platoId válido responde 400', async () => {
    const res = await request(app)
      .post(`/api/menus/${ID}/platos`)
      .set('Cookie', cookieConPermisos(['menu.editar']))
      .send({ platoId: 'no-es-uuid' });

    expect(res.status).toBe(400);
  });

  it('con un id de menú mal formado responde 400', async () => {
    const res = await request(app)
      .post('/api/menus/no-es-uuid/platos')
      .set('Cookie', cookieConPermisos(['menu.editar']))
      .send({ platoId: ID });

    expect(res.status).toBe(400);
  });
});

describe('/api/sucursales: barrio', () => {
  const app = createApp();
  const repo = () => jest.requireMock('../repositories/sucursal.repository').sucursalRepository;
  const datos = {
    nombre: 'Norte',
    direccion: 'Calle Falsa 456',
    toleranciaNoShowMin: 15,
    franjas: [{ nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00' }],
    diasCierre: [],
  };

  it('el alta sin barrio responde 400', async () => {
    const res = await request(app)
      .post('/api/sucursales')
      .set('Cookie', cookieConPermisos(['sucursal.crear']))
      .send(datos);

    expect(res.status).toBe(400);
    expect(repo().crear).not.toHaveBeenCalled();
  });

  it('el alta con un barrio que no existe responde 400', async () => {
    const res = await request(app)
      .post('/api/sucursales')
      .set('Cookie', cookieConPermisos(['sucursal.crear']))
      .send({ ...datos, barrio: 'GOTHAM' });

    expect(res.status).toBe(400);
  });

  it('el alta con barrio responde 201 y lo pasa al repositorio', async () => {
    repo().crear.mockResolvedValue({ id: ID, ...datos, barrio: 'BELGRANO' });

    const res = await request(app)
      .post('/api/sucursales')
      .set('Cookie', cookieConPermisos(['sucursal.crear']))
      .send({ ...datos, barrio: 'BELGRANO' });

    expect(res.status).toBe(201);
    expect(repo().crear.mock.calls[0][1].barrio).toBe('BELGRANO');
  });

  it('la edición con barrio responde 200', async () => {
    repo().buscar.mockResolvedValue({ id: ID, ...datos, barrio: 'BELGRANO', activa: true });
    repo().actualizar.mockResolvedValue({ id: ID, ...datos, barrio: 'PALERMO' });

    const res = await request(app)
      .put(`/api/sucursales/${ID}`)
      .set('Cookie', cookieConPermisos(['sucursal.editar']))
      .send({ ...datos, barrio: 'PALERMO' });

    expect(res.status).toBe(200);
    expect(repo().actualizar.mock.calls[0][2].barrio).toBe('PALERMO');
  });
});

describe('/api/sucursales: días de cierre con reservas', () => {
  const app = createApp();
  const repo = () => jest.requireMock('../repositories/sucursal.repository').sucursalRepository;
  const franja = { nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00' };
  const datos = {
    nombre: 'Norte',
    direccion: 'Calle Falsa 456',
    barrio: 'BELGRANO',
    toleranciaNoShowMin: 15,
    franjas: [franja],
    diasCierre: ['MARTES'],
  };
  const actual = {
    id: ID,
    ...datos,
    diasCierre: [],
    franjas: [{ id: ID, ...franja, orden: 0 }],
    activa: true,
  };
  // Un martes lejano a las 13:00 (hora argentina).
  const pendiente = {
    id: '01900000-0000-7000-8000-000000000099',
    sucursalId: ID,
    sucursalNombre: 'Norte',
    restauranteId: IDS.restaurante,
    restauranteNombre: 'Demo',
    comensalId: 'c',
    mesaId: 'm',
    mesaNumero: 1,
    inicio: new Date('2099-01-06T16:00:00.000Z'),
    cantidadPersonas: 4,
    modoAsignacion: 'MANUAL',
    estado: 'PENDIENTE',
    motivoCancelacion: null,
    toleranciaNoShowMin: 15,
    comensalNombre: 'Ana',
    comensalTelefono: null,
    pagoEnCurso: false,
    llegadaEn: null,
  };

  beforeEach(() => {
    repo().buscar.mockResolvedValue(actual);
    repo().reservasPendientesFuturas.mockReset();
    repo().reservasPendientesFuturas.mockResolvedValue([pendiente]);
    repo().actualizar.mockClear();
    repo().actualizarCancelando.mockReset();
  });

  it('sin sucursal.editar responde 403 y no consulta reservas', async () => {
    const res = await request(app)
      .put(`/api/sucursales/${ID}`)
      .set('Cookie', cookieConPermisos(['sucursal.ver']))
      .send(datos);

    expect(res.status).toBe(403);
    expect(repo().reservasPendientesFuturas).not.toHaveBeenCalled();
  });

  it('con reservas afectadas responde 409 con la lista y sin guardar', async () => {
    const res = await request(app)
      .put(`/api/sucursales/${ID}`)
      .set('Cookie', cookieConPermisos(['sucursal.editar']))
      .send(datos);

    expect(res.status).toBe(409);
    expect(res.body.reservasAfectadas).toEqual([
      {
        id: pendiente.id,
        inicio: '2099-01-06T16:00:00.000Z',
        comensal: 'Ana',
        cantidadPersonas: 4,
      },
    ]);
    expect(typeof res.body.error).toBe('string');
    expect(repo().actualizar).not.toHaveBeenCalled();
    expect(repo().actualizarCancelando).not.toHaveBeenCalled();
    // Todo con el restaurante de la sesión.
    expect(repo().buscar).toHaveBeenCalledWith(IDS.restaurante, ID);
    expect(repo().reservasPendientesFuturas.mock.calls[0].slice(0, 2)).toEqual([
      IDS.restaurante,
      ID,
    ]);
  });

  it('con cancelarReservas guarda y cancela en una sola operación', async () => {
    repo().actualizarCancelando.mockResolvedValue({
      sucursal: { ...actual, diasCierre: ['MARTES'] },
      canceladas: [{ fila: pendiente, motivo: 'El local cierra ese día' }],
    });

    const res = await request(app)
      .put(`/api/sucursales/${ID}`)
      .set('Cookie', cookieConPermisos(['sucursal.editar']))
      .send({ ...datos, cancelarReservas: true });

    expect(res.status).toBe(200);
    expect(repo().actualizarCancelando).toHaveBeenCalledTimes(1);
    expect(repo().actualizarCancelando.mock.calls[0][0]).toBe(IDS.restaurante);
    expect(repo().actualizar).not.toHaveBeenCalled();
  });
});

describe('/api/recetas', () => {
  const app = createApp();

  it('sin receta.ver responde 403', async () => {
    const res = await request(app)
      .get('/api/recetas')
      .set('Cookie', cookieConPermisos(['insumo.ver']));

    expect(res.status).toBe(403);
  });

  it('crear un intermedio pide receta.crear', async () => {
    const res = await request(app)
      .post('/api/recetas/intermedios')
      .set('Cookie', cookieConPermisos(['receta.ver', 'receta.editar']))
      .send({});

    expect(res.status).toBe(403);
  });

  it('guardar una receta con datos inválidos responde 400', async () => {
    const res = await request(app)
      .put(`/api/recetas/plato/${ID}`)
      .set('Cookie', cookieConPermisos(['receta.crear']))
      .send({ lineas: 'no' });

    expect(res.status).toBe(400);
  });
});
