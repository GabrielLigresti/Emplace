import type { DiaSemana, Mesa, ReservaInput } from '@pgim/shared';
import type { BusEventos } from '../../domain/eventos/eventos';
import type {
  FilaReserva,
  FilaReservaPanel,
  ReservaRepository,
  SucursalReservable,
} from '../../repositories/reserva.repository';
import { createReservaService } from './reserva.service';

const S = '01900000-0000-7000-8000-000000000011';
const C = 'comensal';

// 20:30 del 30/10 en Argentina.
const AHORA = new Date('2026-10-30T23:30:00.000Z');
// Hora de apertura de la cuenta que devuelve el repositorio al activar.
const DENTRO_LLEGADA = new Date('2026-10-30T22:40:01.000Z');
// 21:00 del 30/10 en Argentina.
const A_LAS_21 = '2026-10-31T00:00:00.000Z';

const sucursal: SucursalReservable = {
  id: S,
  nombre: 'Centro',
  restauranteId: 'restaurante',
  toleranciaNoShowMin: 15,
  franjas: [{ id: 'f1', nombre: 'Servicio', horaInicio: '12:00', horaFin: '00:00', orden: 0 }],
  diasCierre: [],
};

function mesa(id: string, numero: number, capacidad: number): Mesa {
  return { id, numero, capacidad, posX: 10 * numero, posY: 15, vertical: false, activa: true };
}

const mesas = [mesa('m1', 1, 2), mesa('m2', 2, 4), mesa('m3', 3, 6)];

function fila(cambios: Partial<FilaReserva> = {}): FilaReserva {
  return {
    id: 'R',
    sucursalId: S,
    sucursalNombre: 'Centro',
    restauranteId: 'rest',
    restauranteNombre: 'Resto',
    comensalId: C,
    mesaId: 'm2',
    mesaNumero: 2,
    inicio: new Date(A_LAS_21),
    cantidadPersonas: 3,
    modoAsignacion: 'MANUAL',
    estado: 'PENDIENTE',
    motivoCancelacion: null,
    toleranciaNoShowMin: 15,
    ...cambios,
  };
}

// 20:00 del 30/10 en Argentina.
const A_LAS_20 = '2026-10-30T23:00:00.000Z';

function filaPanel(cambios: Partial<FilaReservaPanel> = {}): FilaReservaPanel {
  return {
    ...fila({ inicio: new Date(A_LAS_20) }),
    comensalNombre: 'Carlos',
    comensalTelefono: null,
    pagoEnCurso: false,
    llegadaEn: null,
    ...cambios,
  };
}

const CONTEOS = { PENDIENTE: 1, ACTIVA: 0, FINALIZADA: 0, CANCELADA: 0, VENCIDA: 0 };
const paginaDe = <T>(filas: T[]) => ({
  filas,
  total: filas.length,
  pagina: 1,
  porPagina: 25,
  conteos: CONTEOS,
});

function repoFalso(cambios: Partial<ReservaRepository> = {}): jest.Mocked<ReservaRepository> {
  return {
    buscarSucursalReservable: jest.fn().mockResolvedValue(sucursal),
    listarMesasActivas: jest.fn().mockResolvedValue(mesas),
    mesasOcupadas: jest.fn().mockResolvedValue([]),
    comensalTieneReservaEn: jest.fn().mockResolvedValue(false),
    crear: jest.fn().mockImplementation(async (d) => fila({ ...d, mesaNumero: 2 })),
    buscarDelComensal: jest.fn().mockResolvedValue(fila()),
    listarDelComensal: jest.fn().mockResolvedValue([fila()]),
    cambiarEstado: jest.fn().mockResolvedValue(true),
    listarPanel: jest.fn().mockResolvedValue(paginaDe([filaPanel()])),
    buscarEnSucursal: jest.fn().mockResolvedValue(filaPanel()),
    activar: jest.fn().mockResolvedValue({ resultado: 'ACTIVADA', abiertaEn: DENTRO_LLEGADA }),
    cerrar: jest
      .fn()
      .mockResolvedValue({ resultado: 'CERRADA', cuentaMesaId: 'CM', comensalId: C }),
    pendientesIniciadas: jest.fn().mockResolvedValue([fila({ inicio: new Date(A_LAS_20) })]),
    ...cambios,
  } as jest.Mocked<ReservaRepository>;
}

function busFalso(): jest.Mocked<BusEventos> {
  return { publicar: jest.fn(), suscribir: jest.fn() };
}

function servicio(repo = repoFalso(), bus = busFalso(), ahora = AHORA) {
  return { repo, bus, service: createReservaService(repo, bus, () => ahora) };
}

const reserva = (cambios: Partial<ReservaInput> = {}): ReservaInput => ({
  sucursalId: S,
  inicio: A_LAS_21,
  personas: 3,
  mesaId: 'm2',
  ...cambios,
});

describe('reservaService', () => {
  describe('franjas disponibles', () => {
    it('no ofrece franjas que ya empezaron', async () => {
      const { service } = servicio();

      const franjas = await service.franjasDisponibles(S, '2026-10-30', 2);

      expect(franjas.map((f) => f.hora)).toEqual(['21:00', '22:00', '23:00']);
      expect(franjas[0]).toEqual({ inicio: A_LAS_21, hora: '21:00', mesasLibres: 3 });
    });

    it('cuenta solo las mesas libres que alcanzan', async () => {
      const repo = repoFalso({
        mesasOcupadas: jest.fn().mockResolvedValue([{ mesaId: 'm3', inicio: new Date(A_LAS_21) }]),
      });
      const { service } = servicio(repo);

      const franjas = await service.franjasDisponibles(S, '2026-10-30', 3);

      expect(franjas.map((f) => f.mesasLibres)).toEqual([1, 2, 2]);
    });

    it('una franja sin mesa que alcance no se ofrece', async () => {
      const { service } = servicio();

      expect(await service.franjasDisponibles(S, '2026-10-30', 7)).toEqual([]);
    });

    it.each(['2026-10-29', '2026-11-30'])(
      'rechaza fechas fuera del rango reservable con 400 (%s)',
      async (fecha) => {
        const { service } = servicio();

        await expect(service.franjasDisponibles(S, fecha, 2)).rejects.toMatchObject({
          status: 400,
        });
      },
    );

    it('una sucursal inexistente o inactiva responde 404', async () => {
      const { service } = servicio(
        repoFalso({ buscarSucursalReservable: jest.fn().mockResolvedValue(null) }),
      );

      await expect(service.franjasDisponibles(S, '2026-10-30', 2)).rejects.toMatchObject({
        status: 404,
      });
    });
  });

  describe('servicios configurables y días de cierre', () => {
    const conFranjas = (franjas: SucursalReservable['franjas'], diasCierre: DiaSemana[] = []) =>
      servicio(
        repoFalso({
          buscarSucursalReservable: jest
            .fn()
            .mockResolvedValue({ ...sucursal, franjas, diasCierre }),
        }),
      );
    const f = (nombre: string, horaInicio: string, horaFin: string, orden: number) => ({
      id: nombre,
      nombre,
      horaInicio,
      horaFin,
      orden,
    });

    it('con tres servicios ofrece la unión ordenada y sin repetidos de sus inicios', async () => {
      // El almuerzo y la merienda se superponen a las 15:00 y 16:00.
      const { service } = conFranjas([
        f('Cena', '21:00', '00:00', 2),
        f('Merienda', '15:00', '17:00', 1),
        f('Almuerzo', '12:00', '16:00', 0),
      ]);

      const horas = (await service.franjasDisponibles(S, '2026-10-31', 2)).map((x) => x.hora);

      expect(horas).toEqual([
        '12:00',
        '13:00',
        '14:00',
        '15:00',
        '16:00',
        '21:00',
        '22:00',
        '23:00',
      ]);
    });

    it('un día de cierre no ofrece franjas', async () => {
      // 2026-10-31 es sábado.
      const { service } = conFranjas(sucursal.franjas, ['SABADO']);

      expect(await service.franjasDisponibles(S, '2026-10-31', 2)).toEqual([]);
    });

    it('reservar en un día de cierre responde 400 La sucursal no abre ese día', async () => {
      const { service, repo } = conFranjas(sucursal.franjas, ['SABADO']);

      await expect(
        service.reservar(C, reserva({ inicio: '2026-10-31T23:00:00.000Z' })),
      ).rejects.toMatchObject({
        status: 400,
        message: 'La sucursal no abre ese día',
      });
      expect(repo.crear).not.toHaveBeenCalled();
    });

    it('revalida el inicio dentro de la transacción con la sucursal releída bajo lock', async () => {
      const { service, repo } = servicio();
      await service.reservar(C, reserva());
      const validar = repo.crear.mock.calls[0]![1] as (s: SucursalReservable) => void;

      expect(() => validar(sucursal)).not.toThrow();
      // El 30/10 es viernes: un cierre guardado entre el control y el alta.
      expect(() => validar({ ...sucursal, diasCierre: ['VIERNES'] })).toThrow(
        'La sucursal no abre ese día',
      );
    });

    it('un inicio fuera de los servicios responde 400 Elegí una franja disponible', async () => {
      const { service } = conFranjas([f('Cena', '21:00', '00:00', 0)]);

      await expect(
        service.reservar(C, reserva({ inicio: '2026-10-31T17:00:00.000Z' })),
      ).rejects.toMatchObject({
        status: 400,
        message: 'Elegí una franja disponible',
      });
    });
  });

  describe('mapa', () => {
    it('el mapa marca libres, reservadas y chicas', async () => {
      const repo = repoFalso({
        mesasOcupadas: jest.fn().mockResolvedValue([{ mesaId: 'm2', inicio: new Date(A_LAS_21) }]),
      });
      const { service } = servicio(repo);

      const mapa = await service.mapa(S, new Date(A_LAS_21), 3);

      expect(mapa.inicio).toBe(A_LAS_21);
      expect(mapa.mesas.map((m) => [m.numero, m.estado])).toEqual([
        [1, 'CHICA'],
        [2, 'RESERVADA'],
        [3, 'LIBRE'],
      ]);
    });

    it('cada mesa del mapa trae vertical', async () => {
      const { service } = servicio(repoFalso());

      const mapa = await service.mapa(S, new Date(A_LAS_21), 3);

      expect(mapa.mesas.every((m) => m.vertical === false)).toBe(true);
    });
  });

  describe('reserva manual', () => {
    it('reserva la mesa elegida en modo MANUAL y publica RESERVA_CREADA', async () => {
      const { service, repo, bus } = servicio();

      const creada = await service.reservar(C, reserva());

      expect(repo.crear).toHaveBeenCalledWith(
        {
          sucursalId: S,
          mesaId: 'm2',
          comensalId: C,
          inicio: new Date(A_LAS_21),
          cantidadPersonas: 3,
          modoAsignacion: 'MANUAL',
        },
        expect.any(Function),
      );
      expect(bus.publicar).toHaveBeenCalledWith({
        tipo: 'RESERVA_CREADA',
        reserva: expect.objectContaining({ id: 'R', sucursalId: S, comensalId: C, mesaId: 'm2' }),
      });
      expect(bus.publicar.mock.invocationCallOrder[0]).toBeGreaterThan(
        repo.crear.mock.invocationCallOrder[0]!,
      );
      expect(creada).toMatchObject({
        sucursal: { id: S, nombre: 'Centro' },
        mesa: { id: 'm2', numero: 2 },
        inicio: A_LAS_21,
        estado: 'PENDIENTE',
        limiteLlegada: '2026-10-31T00:15:00.000Z',
        cancelable: true,
      });
    });

    it('rechaza una mesa chica con 409', async () => {
      const { service, repo } = servicio();

      await expect(service.reservar(C, reserva({ mesaId: 'm1' }))).rejects.toMatchObject({
        status: 409,
      });
      expect(repo.crear).not.toHaveBeenCalled();
    });

    it('rechaza una mesa inactiva o de otra sucursal con 404', async () => {
      const { service } = servicio();

      await expect(service.reservar(C, reserva({ mesaId: 'otra' }))).rejects.toMatchObject({
        status: 404,
      });
    });

    it('una mesa ya ocupada en la franja responde 409 La mesa ya no está disponible', async () => {
      const repo = repoFalso({
        mesasOcupadas: jest.fn().mockResolvedValue([{ mesaId: 'm2', inicio: new Date(A_LAS_21) }]),
      });
      const { service } = servicio(repo);

      await expect(service.reservar(C, reserva())).rejects.toMatchObject({
        status: 409,
        message: 'La mesa ya no está disponible',
      });
    });
  });

  describe('reserva automática', () => {
    it('asigna la mesa más chica que alcanza en modo AUTOMATICA', async () => {
      const { service, repo } = servicio();

      await service.reservar(C, reserva({ mesaId: null }));

      expect(repo.crear).toHaveBeenCalledWith(
        expect.objectContaining({ mesaId: 'm2', modoAsignacion: 'AUTOMATICA' }),
        expect.any(Function),
      );
    });

    it('sin mesas libres responde 409 No hay mesas disponibles para esa franja', async () => {
      const { service } = servicio();

      await expect(
        service.reservar(C, reserva({ mesaId: null, personas: 9 })),
      ).rejects.toMatchObject({ status: 409, message: 'No hay mesas disponibles para esa franja' });
    });
  });

  it.each([
    ['a las 20:30', '2026-10-30T23:30:00.000Z'],
    ['antes de la apertura', '2026-10-30T14:00:00.000Z'],
    ['ya empezado', '2026-10-30T23:00:00.000Z'],
    ['a más de 30 días', '2026-12-01T00:00:00.000Z'],
  ])('rechaza un inicio que no es una franja de la sucursal con 400 (%s)', async (_, inicio) => {
    const { service, repo } = servicio();

    await expect(service.reservar(C, reserva({ inicio }))).rejects.toMatchObject({ status: 400 });
    await expect(service.mapa(S, new Date(inicio), 2)).rejects.toMatchObject({ status: 400 });
    expect(repo.crear).not.toHaveBeenCalled();
  });

  it('si la base rechaza la reserva por la mesa tomada responde 409 La mesa ya no está disponible', async () => {
    const repo = repoFalso({ crear: jest.fn().mockRejectedValue({ code: 'P2002' }) });
    const { service, bus } = servicio(repo);

    await expect(service.reservar(C, reserva())).rejects.toMatchObject({
      status: 409,
      message: 'La mesa ya no está disponible',
    });
    expect(bus.publicar).not.toHaveBeenCalled();
  });

  it('un comensal no puede tener dos reservas vigentes a la misma hora', async () => {
    const repo = repoFalso({ comensalTieneReservaEn: jest.fn().mockResolvedValue(true) });
    const { service } = servicio(repo);

    await expect(service.reservar(C, reserva())).rejects.toMatchObject({ status: 409 });
    expect(repo.crear).not.toHaveBeenCalled();
  });

  it('tampoco si otra reserva suya a esa hora entra mientras tanto', async () => {
    const repo = repoFalso({ crear: jest.fn().mockResolvedValue(null) });
    const { service, bus } = servicio(repo);

    await expect(service.reservar(C, reserva())).rejects.toMatchObject({ status: 409 });
    expect(bus.publicar).not.toHaveBeenCalled();
  });

  describe('cancelación', () => {
    it('cancela antes del inicio y publica RESERVA_CANCELADA', async () => {
      const { service, repo, bus } = servicio();

      const cancelada = await service.cancelar(C, 'R');

      expect(repo.cambiarEstado).toHaveBeenCalledWith(
        { comensalId: C },
        'R',
        'PENDIENTE',
        'CANCELADA',
      );
      expect(bus.publicar).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo: 'RESERVA_CANCELADA',
          porRestaurante: false,
          motivoCancelacion: null,
          reserva: expect.objectContaining({ sucursalNombre: 'Centro' }),
        }),
      );
      expect(cancelada).toMatchObject({ estado: 'CANCELADA', cancelable: false });
    });

    it('no cancela una reserva ajena (404)', async () => {
      const { service } = servicio(
        repoFalso({ buscarDelComensal: jest.fn().mockResolvedValue(null) }),
      );

      await expect(service.cancelar(C, 'R')).rejects.toMatchObject({ status: 404 });
    });

    it('no cancela una reserva ya empezada (409)', async () => {
      const { service, repo } = servicio(undefined, undefined, new Date(A_LAS_21));

      await expect(service.cancelar(C, 'R')).rejects.toMatchObject({ status: 409 });
      expect(repo.cambiarEstado).not.toHaveBeenCalled();
    });

    it('si cambiarEstado devuelve false responde 409', async () => {
      const { service, bus } = servicio(
        repoFalso({ cambiarEstado: jest.fn().mockResolvedValue(false) }),
      );

      await expect(service.cancelar(C, 'R')).rejects.toMatchObject({ status: 409 });
      expect(bus.publicar).not.toHaveBeenCalled();
    });
  });

  it('mis reservas marca como no cancelable una que ya empezó', async () => {
    const { service } = servicio(undefined, undefined, new Date(A_LAS_21));

    const [primera] = await service.misReservas(C);

    expect(primera).toMatchObject({
      id: 'R',
      cancelable: false,
      restaurante: { id: 'rest', nombre: 'Resto' },
      sucursal: { id: S, nombre: 'Centro' },
    });
  });
});

describe('activación (CU-12)', () => {
  const R = 'restaurante';
  // 19:40 en Argentina: dentro de los 30 minutos previos a las 20:00.
  const DENTRO = new Date('2026-10-30T22:40:00.000Z');

  it('activa dentro de la ventana, abre la cuenta y publica RESERVA_ACTIVADA', async () => {
    const { service, repo, bus } = servicio(undefined, undefined, DENTRO);

    const activada = await service.activar(R, S, 'R');

    expect(repo.buscarEnSucursal).toHaveBeenCalledWith(R, S, 'R');
    expect(repo.activar).toHaveBeenCalledWith(R, S, 'R', 'PENDIENTE', 'ACTIVA', DENTRO);
    expect(bus.publicar).toHaveBeenCalledWith({
      tipo: 'RESERVA_ACTIVADA',
      reserva: expect.objectContaining({ id: 'R', estado: 'ACTIVA' }),
    });
    expect(activada).toMatchObject({
      estado: 'ACTIVA',
      activable: false,
      llegadaEn: DENTRO_LLEGADA.toISOString(),
    });
  });

  it('antes de los 30 minutos previos responde 409', async () => {
    const { service, repo } = servicio(undefined, undefined, new Date('2026-10-30T22:29:00.000Z'));

    await expect(service.activar(R, S, 'R')).rejects.toMatchObject({ status: 409 });
    expect(repo.activar).not.toHaveBeenCalled();
  });

  describe('antes de hora', () => {
    // 19:15 en Argentina: 45 minutos antes de las 20:00.
    const ANTES = new Date('2026-10-30T22:15:00.000Z');

    it('sin el pedido explícito responde 409 y no llega al repositorio', async () => {
      const { service, repo } = servicio(undefined, undefined, ANTES);

      await expect(service.activar(R, S, 'R')).rejects.toMatchObject({ status: 409 });
      expect(repo.activar).not.toHaveBeenCalled();
    });

    it('con el pedido explícito activa y publica RESERVA_ACTIVADA', async () => {
      const { service, repo, bus } = servicio(undefined, undefined, ANTES);

      const activada = await service.activar(R, S, 'R', true);

      expect(repo.activar).toHaveBeenCalledWith(R, S, 'R', 'PENDIENTE', 'ACTIVA', ANTES);
      expect(bus.publicar).toHaveBeenCalledWith({
        tipo: 'RESERVA_ACTIVADA',
        reserva: expect.objectContaining({ id: 'R', estado: 'ACTIVA' }),
      });
      expect(activada).toMatchObject({ estado: 'ACTIVA' });
    });
  });

  it('si la mesa está ocupada responde 409 con el número de mesa y no avisa', async () => {
    const { service, bus } = servicio(
      repoFalso({ activar: jest.fn().mockResolvedValue({ resultado: 'MESA_OCUPADA' }) }),
      undefined,
      DENTRO,
    );

    await expect(service.activar(R, S, 'R')).rejects.toMatchObject({
      status: 409,
      message: 'La mesa 2 está ocupada. Cerrala antes de marcar la llegada de esta reserva.',
    });
    expect(bus.publicar).not.toHaveBeenCalled();
  });

  it('si hay una reserva anterior en espera responde 409 con su hora y no avisa', async () => {
    const { service, bus } = servicio(
      repoFalso({
        activar: jest.fn().mockResolvedValue({
          resultado: 'RESERVA_ANTERIOR',
          inicio: new Date('2026-10-30T22:00:00.000Z'),
        }),
      }),
      undefined,
      DENTRO,
    );

    await expect(service.activar(R, S, 'R')).rejects.toMatchObject({
      status: 409,
      message: 'La mesa 2 tiene una reserva de las 19:00 que todavía puede llegar.',
    });
    expect(bus.publicar).not.toHaveBeenCalled();
  });

  it('una reserva de otra sucursal o restaurante responde 404', async () => {
    const { service } = servicio(
      repoFalso({ buscarEnSucursal: jest.fn().mockResolvedValue(null) }),
      undefined,
      DENTRO,
    );

    await expect(service.activar(R, S, 'R')).rejects.toMatchObject({ status: 404 });
  });

  it('si otro la activó antes responde 409', async () => {
    const { service, bus } = servicio(
      repoFalso({ activar: jest.fn().mockResolvedValue({ resultado: 'CAMBIO' }) }),
      undefined,
      DENTRO,
    );

    await expect(service.activar(R, S, 'R')).rejects.toMatchObject({ status: 409 });
    expect(bus.publicar).not.toHaveBeenCalled();
  });

  it('si el comensal tiene otra mesa abierta responde 409 y no avisa', async () => {
    const { service, bus } = servicio(
      repoFalso({ activar: jest.fn().mockResolvedValue({ resultado: 'OTRA_MESA_ABIERTA' }) }),
      undefined,
      DENTRO,
    );

    await expect(service.activar(R, S, 'R')).rejects.toMatchObject({
      status: 409,
      message:
        'El comensal tiene otra mesa abierta. Cerrala antes de marcar la llegada de esta reserva.',
    });
    expect(bus.publicar).not.toHaveBeenCalled();
  });

  it('marca el pago en curso solo en una mesa activa', async () => {
    const repo = repoFalso({
      listarPanel: jest
        .fn()
        .mockResolvedValue(
          paginaDe([
            filaPanel({ id: 'activa', estado: 'ACTIVA', pagoEnCurso: true }),
            filaPanel({ id: 'cerrada', estado: 'FINALIZADA', pagoEnCurso: true }),
          ]),
        ),
    });
    const { service } = servicio(repo, undefined, DENTRO);
    const { filas: lista } = await service.listado(R, S, { pagina: 1 });
    expect(lista.map((r) => [r.id, r.pagoEnCurso])).toEqual([
      ['activa', true],
      ['cerrada', false],
    ]);
  });

  it('pasa el estado al repositorio y devuelve los conteos y la llegada', async () => {
    const repo = repoFalso({
      listarPanel: jest.fn().mockResolvedValue(
        paginaDe([
          filaPanel({
            id: 'a',
            estado: 'ACTIVA',
            llegadaEn: new Date('2026-10-30T23:05:00.000Z'),
          }),
          filaPanel({ id: 'p' }),
        ]),
      ),
    });
    const { service } = servicio(repo, undefined, DENTRO);

    const pagina = await service.listado(R, S, { pagina: 1, estado: 'ACTIVA' });

    expect((repo.listarPanel as jest.Mock).mock.calls[0][2]).toMatchObject({ estado: 'ACTIVA' });
    expect(pagina.conteos).toEqual(CONTEOS);
    expect(pagina.filas.map((r) => [r.id, r.llegadaEn])).toEqual([
      ['a', '2026-10-30T23:05:00.000Z'],
      ['p', null],
    ]);
  });

  describe('rango del listado', () => {
    const rango = async (consulta: { desde?: string; hasta?: string }) => {
      const repo = repoFalso();
      await servicio(repo, undefined, DENTRO).service.listado(R, S, { pagina: 1, ...consulta });
      return (repo.listarPanel as jest.Mock).mock.calls[0][2];
    };

    it('sin fechas arranca hoy, en hora de Argentina, y no tiene fin', async () => {
      expect(await rango({})).toEqual({
        pagina: 1,
        desde: new Date('2026-10-30T03:00:00.000Z'),
        hasta: undefined,
        estado: undefined,
      });
    });

    it('un desde pasado no abre el historial', async () => {
      expect((await rango({ desde: '2026-10-01' })).desde).toEqual(
        new Date('2026-10-30T03:00:00.000Z'),
      );
    });

    it('incluye el día hasta completo', async () => {
      expect(await rango({ desde: '2026-11-02', hasta: '2026-11-03' })).toMatchObject({
        desde: new Date('2026-11-02T03:00:00.000Z'),
        hasta: new Date('2026-11-04T03:00:00.000Z'),
      });
    });
  });

  it('activable refleja la ventana en el listado', async () => {
    const repo = repoFalso({
      listarPanel: jest
        .fn()
        .mockResolvedValue(
          paginaDe([
            filaPanel(),
            filaPanel({ id: 'tarde', inicio: new Date('2026-10-31T00:00:00.000Z') }),
            filaPanel({ id: 'activa', estado: 'ACTIVA' }),
          ]),
        ),
    });
    const { service } = servicio(repo, undefined, DENTRO);

    const { filas: lista } = await service.listado(R, S, { pagina: 1 });

    expect(lista.map((r) => [r.id, r.activable])).toEqual([
      ['R', true],
      ['tarde', false],
      ['activa', false],
    ]);
    expect(lista[0]).toMatchObject({
      comensal: { nombre: 'Carlos', telefono: null },
      limiteLlegada: '2026-10-30T23:15:00.000Z',
    });
  });
});

describe('vencimiento por no-show (CU-21)', () => {
  it('vence las pendientes pasada la tolerancia y publica RESERVA_VENCIDA', async () => {
    const { service, repo, bus } = servicio(
      undefined,
      undefined,
      new Date('2026-10-30T23:15:01.000Z'),
    );

    expect(await service.vencerPendientes()).toBe(1);
    expect(repo.cambiarEstado).toHaveBeenCalledWith({ sistema: true }, 'R', 'PENDIENTE', 'VENCIDA');
    expect(bus.publicar).toHaveBeenCalledWith({
      tipo: 'RESERVA_VENCIDA',
      reserva: expect.objectContaining({ id: 'R', estado: 'VENCIDA' }),
    });
  });

  it('no vence dentro de la tolerancia', async () => {
    const { service, repo } = servicio(undefined, undefined, new Date('2026-10-30T23:15:00.000Z'));

    expect(await service.vencerPendientes()).toBe(0);
    expect(repo.cambiarEstado).not.toHaveBeenCalled();
  });

  it('no publica si otra operación ya la cambió', async () => {
    const { service, bus } = servicio(
      repoFalso({ cambiarEstado: jest.fn().mockResolvedValue(false) }),
      undefined,
      new Date('2026-10-30T23:20:00.000Z'),
    );

    expect(await service.vencerPendientes()).toBe(0);
    expect(bus.publicar).not.toHaveBeenCalled();
  });
});

describe('cierre de mesa (CU-18)', () => {
  const R = 'restaurante';
  const activa = () =>
    repoFalso({ buscarEnSucursal: jest.fn().mockResolvedValue(filaPanel({ estado: 'ACTIVA' })) });

  it('cierra, finaliza la reserva y avisa al mapa y a la visita', async () => {
    const { service, repo, bus } = servicio(activa());

    const cerrada = await service.cerrar(R, S, 'R', false);

    expect(repo.cerrar).toHaveBeenCalledWith(R, S, 'R', false);
    expect(cerrada).toMatchObject({ estado: 'FINALIZADA', cerrable: false });
    expect(bus.publicar).toHaveBeenCalledWith({
      tipo: 'RESERVA_FINALIZADA',
      reserva: expect.objectContaining({ id: 'R', estado: 'FINALIZADA' }),
    });
    expect(bus.publicar).toHaveBeenCalledWith({
      tipo: 'CUENTA_MESA_CERRADA',
      cuentaMesaId: 'CM',
      restauranteId: R,
      comensalId: C,
    });
  });

  it('con pedidos sin entregar responde 409 con el detalle', async () => {
    const repo = activa();
    repo.cerrar.mockResolvedValue({ resultado: 'BLOQUEADA', bloqueo: { pedidosSinEntregar: 2 } });

    await expect(servicio(repo).service.cerrar(R, S, 'R', true)).rejects.toMatchObject({
      status: 409,
      message: 'Hay 2 pedidos sin entregar. Esperá a que se entreguen antes de cerrar la mesa.',
      detalles: { pedidosSinEntregar: 2 },
    });
  });

  it('con saldo sin confirmar responde 409 con el saldo', async () => {
    const repo = activa();
    repo.cerrar.mockResolvedValue({ resultado: 'BLOQUEADA', bloqueo: { saldoPendiente: 600 } });

    await expect(servicio(repo).service.cerrar(R, S, 'R', false)).rejects.toMatchObject({
      status: 409,
      detalles: { saldoPendiente: 600 },
    });
  });

  it('una reserva pendiente no se cierra', async () => {
    const { service, repo } = servicio();
    await expect(service.cerrar(R, S, 'R', true)).rejects.toMatchObject({ status: 409 });
    expect(repo.cerrar).not.toHaveBeenCalled();
  });

  it('si cambió mientras tanto responde 409', async () => {
    const repo = activa();
    repo.cerrar.mockResolvedValue({ resultado: 'CAMBIO' });
    await expect(servicio(repo).service.cerrar(R, S, 'R', true)).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe('cancelación desde el panel', () => {
  const R = 'restaurante';
  // 20:15: justo el fin de la tolerancia de la reserva de las 20:00.
  const LIMITE = new Date('2026-10-30T23:15:00.000Z');

  it('cancela una pendiente ya empezada, dentro de la tolerancia', async () => {
    const { service, repo, bus } = servicio(undefined, undefined, LIMITE);

    const cancelada = await service.cancelarDesdePanel(R, S, 'R');

    expect(repo.cambiarEstado).toHaveBeenCalledWith(
      { restauranteId: R, sucursalId: S },
      'R',
      'PENDIENTE',
      'CANCELADA',
    );
    expect(cancelada).toMatchObject({ estado: 'CANCELADA', cancelable: false });
    expect(bus.publicar).toHaveBeenCalledWith({
      tipo: 'RESERVA_CANCELADA',
      motivoCancelacion: null,
      porRestaurante: true,
      reserva: expect.objectContaining({ estado: 'CANCELADA' }),
    });
  });

  it('pasada la tolerancia responde 409', async () => {
    const { service } = servicio(undefined, undefined, new Date(LIMITE.getTime() + 1));
    await expect(service.cancelarDesdePanel(R, S, 'R')).rejects.toMatchObject({ status: 409 });
  });

  it('el panel la muestra cancelable hasta el fin de la tolerancia', async () => {
    const {
      filas: [enLimite],
    } = await servicio(undefined, undefined, LIMITE).service.listado(R, S, { pagina: 1 });
    expect(enLimite).toMatchObject({ cancelable: true, cerrable: false });
    const {
      filas: [pasada],
    } = await servicio(undefined, undefined, new Date(LIMITE.getTime() + 1)).service.listado(R, S, {
      pagina: 1,
    });
    expect(pasada!.cancelable).toBe(false);
  });
});
