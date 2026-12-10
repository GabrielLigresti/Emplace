import type { EstadoReserva } from '@pgim/shared';
import { prisma } from '../lib/prisma';
import { crearEscenario, limpiarBase, type Escenario } from '../test/db-setup';
import { reservaRepository } from './reserva.repository';

afterAll(() => prisma.$disconnect());

let e: Escenario;

beforeEach(async () => {
  await limpiarBase();
  e = await crearEscenario();
});

describe('reservaRepository.listarPanel', () => {
  // La reserva del escenario tiene la cuenta abierta: se cierra para no contarla.
  beforeEach(() =>
    prisma.reserva.update({ where: { id: e.reservaId }, data: { estado: 'FINALIZADA' } }),
  );

  async function reservar(estado: EstadoReserva, inicio: string, sucursalId = e.sucursalId) {
    const mesa = await prisma.mesa.findFirstOrThrow({ where: { sucursalId } });
    const { id } = await prisma.reserva.create({
      data: {
        sucursalId,
        mesaId: mesa.id,
        comensalId: e.comensalId,
        inicio: new Date(inicio),
        cantidadPersonas: 2,
        modoAsignacion: 'MANUAL',
        estado,
      },
    });
    return id;
  }

  const HOY = new Date('2030-01-02T03:00:00.000Z');

  const ids = async (filtro: { desde?: Date; hasta?: Date; pagina?: number } = {}) =>
    (
      await reservaRepository.listarPanel(e.restauranteId, e.sucursalId, {
        desde: HOY,
        pagina: 1,
        ...filtro,
      })
    ).filas.map((r) => r.id);

  it('trae todos los estados desde hoy, de la más cercana a la más lejana', async () => {
    const finalizada = await reservar('FINALIZADA', '2030-01-04T23:00:00.000Z');
    const vencida = await reservar('VENCIDA', '2030-01-03T23:00:00.000Z');
    const pendiente = await reservar('PENDIENTE', '2030-01-02T23:00:00.000Z');
    const cancelada = await reservar('CANCELADA', '2030-01-05T23:00:00.000Z');

    expect(await ids()).toEqual([pendiente, vencida, finalizada, cancelada]);
  });

  it('no trae nada de antes de desde', async () => {
    await reservar('ACTIVA', '2030-01-01T23:00:00.000Z');
    await reservar('PENDIENTE', '2030-01-01T22:00:00.000Z');

    expect(await ids()).toEqual([]);
  });

  it('hasta no incluye el límite', async () => {
    const adentro = await reservar('PENDIENTE', '2030-01-02T23:00:00.000Z');
    await reservar('PENDIENTE', '2030-01-03T03:00:00.000Z');

    expect(await ids({ hasta: new Date('2030-01-03T03:00:00.000Z') })).toEqual([adentro]);
  });

  it('pagina de a 25 e informa el total', async () => {
    for (let dia = 0; dia < 26; dia++) {
      await reservar('CANCELADA', new Date(HOY.getTime() + dia * 86_400_000).toISOString());
    }
    const filtro = { desde: HOY, pagina: 2 };
    const pagina = await reservaRepository.listarPanel(e.restauranteId, e.sucursalId, filtro);

    expect(pagina).toMatchObject({ total: 26, pagina: 2, porPagina: 25 });
    expect(pagina.filas).toHaveLength(1);
  });

  describe('filtro por estado y conteos', () => {
    const listar = (filtro: { estado?: EstadoReserva; pagina?: number } = {}) =>
      reservaRepository.listarPanel(e.restauranteId, e.sucursalId, {
        desde: HOY,
        pagina: 1,
        ...filtro,
      });

    it('filtra la lista por estado y deja los conteos de todos los estados', async () => {
      const pendiente = await reservar('PENDIENTE', '2030-01-02T23:00:00.000Z');
      await reservar('PENDIENTE', '2030-01-03T23:00:00.000Z');
      await reservar('CANCELADA', '2030-01-04T23:00:00.000Z');

      const todas = await listar();
      const soloUna = await listar({ estado: 'PENDIENTE' });
      const ninguna = await listar({ estado: 'VENCIDA' });

      expect(soloUna.filas.map((r) => r.estado)).toEqual(['PENDIENTE', 'PENDIENTE']);
      expect(soloUna.filas[0]!.id).toBe(pendiente);
      expect(soloUna.total).toBe(2);
      expect(ninguna.filas).toEqual([]);
      const esperados = { PENDIENTE: 2, ACTIVA: 0, FINALIZADA: 0, CANCELADA: 1, VENCIDA: 0 };
      expect(todas.conteos).toEqual(esperados);
      expect(soloUna.conteos).toEqual(esperados);
      expect(ninguna.conteos).toEqual(esperados);
    });

    it('los conteos no dependen de la página y respetan el rango', async () => {
      for (let dia = 0; dia < 26; dia++) {
        await reservar('CANCELADA', new Date(HOY.getTime() + dia * 86_400_000).toISOString());
      }
      await reservar('PENDIENTE', '2030-01-01T23:00:00.000Z'); // antes de desde

      const pagina2 = await listar({ pagina: 2 });

      expect(pagina2.filas).toHaveLength(1);
      expect(pagina2.conteos).toMatchObject({ CANCELADA: 26, PENDIENTE: 0 });
    });

    it('los conteos no incluyen otra sucursal', async () => {
      const otra = await crearOtraSucursal();
      await reservar('PENDIENTE', '2030-01-02T23:00:00.000Z', otra.id);

      expect((await listar()).conteos.PENDIENTE).toBe(0);
    });

    it('los conteos no incluyen reservas de otro restaurante', async () => {
      const ajeno = await prisma.restaurante.create({
        data: { nombre: 'Restaurante ajeno', cuit: `30-${Date.now()}-1` },
      });
      const sucursalAjena = await prisma.sucursal.create({
        data: {
          restauranteId: ajeno.id,
          nombre: 'Centro',
          direccion: 'Calle Falsa 789',
          barrio: 'SAN_NICOLAS',
          toleranciaNoShowMin: 15,
          mesas: { create: { numero: 1, capacidad: 4, posX: 10, posY: 10 } },
        },
        include: { mesas: true },
      });
      await prisma.reserva.create({
        data: {
          sucursalId: sucursalAjena.id,
          mesaId: sucursalAjena.mesas[0]!.id,
          comensalId: e.comensalId,
          inicio: new Date('2030-01-02T23:00:00.000Z'),
          cantidadPersonas: 2,
          modoAsignacion: 'MANUAL',
          estado: 'PENDIENTE',
        },
      });

      expect((await listar()).conteos.PENDIENTE).toBe(0);
      // Aunque se pida la sucursal ajena, bajo el restaurante propio no suma.
      const cruzado = await reservaRepository.listarPanel(e.restauranteId, sucursalAjena.id, {
        desde: HOY,
        pagina: 1,
      });
      expect(cruzado.conteos.PENDIENTE).toBe(0);
      expect(cruzado.filas).toEqual([]);
    });

    it('trae la hora de llegada de la cuenta de mesa, o null sin ella', async () => {
      const activa = await reservar('ACTIVA', '2030-01-02T23:00:00.000Z');
      const pendiente = await reservar('PENDIENTE', '2030-01-03T23:00:00.000Z');
      const { abiertaEn } = await prisma.cuentaMesa.create({ data: { reservaId: activa } });

      const filas = (await listar()).filas;

      expect(filas.find((r) => r.id === activa)!.llegadaEn).toEqual(abiertaEn);
      expect(filas.find((r) => r.id === pendiente)!.llegadaEn).toBeNull();
    });
  });

  const crearOtraSucursal = () =>
    prisma.sucursal.create({
      data: {
        restauranteId: e.restauranteId,
        nombre: 'Norte',
        direccion: 'Calle Falsa 456',
        barrio: 'SAN_NICOLAS',
        toleranciaNoShowMin: 15,
        mesas: { create: { numero: 1, capacidad: 4, posX: 10, posY: 10 } },
      },
    });

  it('no trae reservas de otra sucursal', async () => {
    const otra = await prisma.sucursal.create({
      data: {
        restauranteId: e.restauranteId,
        nombre: 'Norte',
        direccion: 'Calle Falsa 456',
        barrio: 'SAN_NICOLAS',
        toleranciaNoShowMin: 15,
        mesas: { create: { numero: 1, capacidad: 4, posX: 10, posY: 10 } },
      },
    });
    await reservar('PENDIENTE', '2030-01-02T23:00:00.000Z', otra.id);

    expect(await ids()).toEqual([]);
  });
});

describe('reservaRepository.listarDelComensal', () => {
  const mesaDe = async (sucursalId: string) =>
    (await prisma.mesa.findFirstOrThrow({ where: { sucursalId } })).id;

  it('trae el restaurante y la sucursal de cada reserva', async () => {
    const filas = await reservaRepository.listarDelComensal(e.comensalId);

    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      id: e.reservaId,
      sucursalId: e.sucursalId,
      sucursalNombre: 'Centro',
      restauranteId: e.restauranteId,
      restauranteNombre: 'Restaurante de prueba',
    });
  });

  it('trae las reservas del comensal en todos los restaurantes y ninguna ajena', async () => {
    const otro = await crearEscenario();
    const { id: propia } = await prisma.reserva.create({
      data: {
        sucursalId: otro.sucursalId,
        mesaId: await mesaDe(otro.sucursalId),
        comensalId: e.comensalId,
        inicio: new Date('2030-01-02T23:00:00.000Z'),
        cantidadPersonas: 2,
        modoAsignacion: 'MANUAL',
        estado: 'PENDIENTE',
      },
    });

    const filas = await reservaRepository.listarDelComensal(e.comensalId);

    expect(filas.map((r) => [r.id, r.restauranteId])).toEqual([
      [propia, otro.restauranteId],
      [e.reservaId, e.restauranteId],
    ]);
  });

  it('limita el historial a 50 sin dejar afuera una reserva vigente', async () => {
    const mesaId = await mesaDe(e.sucursalId);
    await prisma.reserva.createMany({
      data: Array.from({ length: 51 }, (_, dia) => ({
        sucursalId: e.sucursalId,
        mesaId,
        comensalId: e.comensalId,
        inicio: new Date(Date.UTC(2030, 0, 1 + dia, 23)),
        cantidadPersonas: 2,
        modoAsignacion: 'MANUAL' as const,
        estado: 'CANCELADA' as const,
      })),
    });

    const filas = await reservaRepository.listarDelComensal(e.comensalId);

    expect(filas).toHaveLength(51);
    expect(filas.at(-1)?.id).toBe(e.reservaId);
  });
});

describe('reservaRepository: sucursal reservable, cierre y motivo de cancelación', () => {
  async function reservar(estado: EstadoReserva, inicio: string, escenario = e) {
    const mesa = await prisma.mesa.findFirstOrThrow({
      where: { sucursalId: escenario.sucursalId },
    });
    const { id } = await prisma.reserva.create({
      data: {
        sucursalId: escenario.sucursalId,
        mesaId: mesa.id,
        comensalId: escenario.comensalId,
        inicio: new Date(inicio),
        cantidadPersonas: 2,
        modoAsignacion: 'MANUAL',
        estado,
      },
    });
    return id;
  }

  it('buscarSucursalReservable trae las franjas activas por orden y los días de cierre', async () => {
    await prisma.franjaServicio.create({
      data: {
        sucursalId: e.sucursalId,
        nombre: 'Merienda',
        horaInicio: new Date('1970-01-01T17:00:00Z'),
        horaFin: new Date('1970-01-01T19:00:00Z'),
        orden: 2,
        activa: false,
      },
    });
    await prisma.sucursal.update({ where: { id: e.sucursalId }, data: { diasCierre: ['LUNES'] } });
    const s = await reservaRepository.buscarSucursalReservable(e.sucursalId);
    expect(s).toMatchObject({ id: e.sucursalId, diasCierre: ['LUNES'], toleranciaNoShowMin: 15 });
    expect(s!.franjas.map((f) => [f.nombre, f.horaInicio, f.horaFin, f.orden])).toEqual([
      ['Almuerzo', '12:00', '16:00', 0],
      ['Cena', '20:00', '00:00', 1],
    ]);
  });

  it('cambiarEstado guarda el motivo solo si viene, y lo expone en la fila', async () => {
    const id = await reservar('PENDIENTE', '2030-01-02T23:00:00.000Z');
    const alcance = { restauranteId: e.restauranteId, sucursalId: e.sucursalId };
    expect(
      await reservaRepository.cambiarEstado(
        alcance,
        id,
        'PENDIENTE',
        'CANCELADA',
        'El local cierra ese día',
      ),
    ).toBe(true);
    const fila = await reservaRepository.buscarEnSucursal(e.restauranteId, e.sucursalId, id);
    expect(fila).toMatchObject({
      estado: 'CANCELADA',
      motivoCancelacion: 'El local cierra ese día',
    });

    const otra = await reservar('PENDIENTE', '2030-01-03T23:00:00.000Z');
    await reservaRepository.cambiarEstado(alcance, otra, 'PENDIENTE', 'CANCELADA');
    expect(
      (await reservaRepository.buscarEnSucursal(e.restauranteId, e.sucursalId, otra))
        ?.motivoCancelacion,
    ).toBeNull();
  });

  it('crear deja la fecha de creación', async () => {
    const mesa = await prisma.mesa.findFirstOrThrow({ where: { sucursalId: e.sucursalId } });
    const fila = await reservaRepository.crear(
      {
        sucursalId: e.sucursalId,
        mesaId: mesa.id,
        comensalId: e.comensalId,
        inicio: new Date('2030-01-02T23:00:00.000Z'),
        cantidadPersonas: 2,
        modoAsignacion: 'MANUAL',
      },
      () => {},
    );
    const guardada = await prisma.reserva.findUniqueOrThrow({ where: { id: fila!.id } });
    expect(guardada.creadaEn).not.toBeNull();
    expect(guardada.canceladaEn).toBeNull();
  });

  it('cambiarEstado deja la fecha de cancelación solo al cancelar', async () => {
    const alcance = { restauranteId: e.restauranteId, sucursalId: e.sucursalId };
    const leer = (id: string) => prisma.reserva.findUniqueOrThrow({ where: { id } });

    const cancelada = await reservar('PENDIENTE', '2030-01-02T23:00:00.000Z');
    expect(
      await reservaRepository.cambiarEstado(alcance, cancelada, 'PENDIENTE', 'CANCELADA'),
    ).toBe(true);
    expect((await leer(cancelada)).canceladaEn).not.toBeNull();

    const activada = await reservar('PENDIENTE', '2030-01-03T23:00:00.000Z');
    expect(await reservaRepository.cambiarEstado(alcance, activada, 'PENDIENTE', 'ACTIVA')).toBe(
      true,
    );
    expect((await leer(activada)).canceladaEn).toBeNull();
  });

  it('cambiarEstado no deja la fecha de cancelación si el estado de origen no coincide', async () => {
    const alcance = { restauranteId: e.restauranteId, sucursalId: e.sucursalId };
    const id = await reservar('ACTIVA', '2030-01-02T23:00:00.000Z');
    expect(await reservaRepository.cambiarEstado(alcance, id, 'PENDIENTE', 'CANCELADA')).toBe(
      false,
    );
    expect((await prisma.reserva.findUniqueOrThrow({ where: { id } })).canceladaEn).toBeNull();
  });

  it('pendientesFuturas trae solo las PENDIENTE desde la fecha, de esa sucursal y restaurante', async () => {
    const antes = await reservar('PENDIENTE', '2030-01-01T23:00:00.000Z');
    const despues = await reservar('PENDIENTE', '2030-01-05T23:00:00.000Z');
    const primera = await reservar('PENDIENTE', '2030-01-02T23:00:00.000Z');
    await reservar('CANCELADA', '2030-01-03T23:00:00.000Z');
    await reservar('ACTIVA', '2030-01-04T23:00:00.000Z');
    const ajeno = await crearEscenario();
    await reservar('PENDIENTE', '2030-01-03T23:00:00.000Z', ajeno);

    const desde = new Date('2030-01-02T00:00:00.000Z');
    const filas = await reservaRepository.pendientesFuturas(e.restauranteId, e.sucursalId, desde);
    expect(filas.map((f) => f.id)).toEqual([primera, despues]);
    expect(filas.map((f) => f.id)).not.toContain(antes);
    expect(filas[0]).toMatchObject({ comensalNombre: 'Comensal de prueba', cantidadPersonas: 2 });
    // Con el restaurante de otro, la misma sucursal no devuelve nada.
    expect(
      await reservaRepository.pendientesFuturas(ajeno.restauranteId, e.sucursalId, desde),
    ).toEqual([]);
  });
});
