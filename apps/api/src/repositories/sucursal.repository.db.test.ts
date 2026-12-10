import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { abreEl, type SucursalInput } from '@pgim/shared';
import { AppError } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { crearEscenario, limpiarBase, type Escenario } from '../test/db-setup';
import { reservaRepository } from './reserva.repository';
import { sucursalRepository } from './sucursal.repository';

afterAll(() => prisma.$disconnect());

let e: Escenario;

beforeEach(async () => {
  await limpiarBase();
  e = await crearEscenario();
});

async function crearEmpleado() {
  const rol = await prisma.rol.create({
    data: { restauranteId: e.restauranteId, nombre: 'Encargado', arquetipo: 'OTRO' },
  });
  const usuario = await prisma.usuario.create({
    data: { email: `encargado-${Date.now()}@prueba.test`, passwordHash: 'x', tipo: 'EMPLEADO' },
  });
  await prisma.empleado.create({
    data: {
      usuarioId: usuario.id,
      restauranteId: e.restauranteId,
      rolId: rol.id,
      nombreCompleto: 'Encargado de prueba',
      horasSemanalesMax: 40,
    },
  });
  return usuario.id;
}

describe('sucursalRepository.crear', () => {
  it('deja la configuración de apertura por defecto', async () => {
    const empleadoId = await crearEmpleado();
    const sucursal = await sucursalRepository.crear(
      e.restauranteId,
      {
        nombre: 'Norte',
        direccion: 'Calle Falsa 456',
        barrio: 'SAN_NICOLAS',
        toleranciaNoShowMin: 15,
        franjas: [{ nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00' }],
        diasCierre: [],
      },
      empleadoId,
    );
    const config = await prisma.configuracionApertura.findUniqueOrThrow({
      where: { sucursalId: sucursal.id },
    });
    expect(config.semanasHistoricoMinimo).toBe(8);
    expect(Number(config.cubiertosPorMozo)).toBe(20);
    expect(Number(config.platosPorCocineroHora)).toBe(12);
  });
});

describe('sucursalRepository: barrio', () => {
  const datos = {
    nombre: 'Norte',
    direccion: 'Calle Falsa 456',
    barrio: 'BELGRANO' as const,
    toleranciaNoShowMin: 15,
    franjas: [{ nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00' }],
    diasCierre: [],
  };

  it('guarda el barrio al crear y lo cambia al editar', async () => {
    const empleadoId = await crearEmpleado();
    const creada = await sucursalRepository.crear(e.restauranteId, datos, empleadoId);
    expect(creada.barrio).toBe('BELGRANO');

    const editada = await sucursalRepository.actualizar(e.restauranteId, creada.id, {
      ...datos,
      barrio: 'PALERMO',
    });
    expect(editada.barrio).toBe('PALERMO');
    expect((await sucursalRepository.buscar(e.restauranteId, creada.id))?.barrio).toBe('PALERMO');
  });
});

describe('sucursalRepository: franjas y días de cierre', () => {
  const almuerzo = { nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00' };
  const cena = { nombre: 'Cena', horaInicio: '20:00', horaFin: '00:00' };
  const datos = {
    nombre: 'Norte',
    direccion: 'Calle Falsa 456',
    barrio: 'BELGRANO' as const,
    toleranciaNoShowMin: 15,
    franjas: [almuerzo, cena],
    diasCierre: ['LUNES' as const],
  };

  async function crearNorte() {
    return sucursalRepository.crear(e.restauranteId, datos, await crearEmpleado());
  }

  it('crea las franjas en orden, deriva apertura y cierre y guarda los días de cierre', async () => {
    const s = await crearNorte();
    expect(s.franjas.map((f) => [f.nombre, f.horaInicio, f.horaFin, f.orden])).toEqual([
      ['Almuerzo', '12:00', '16:00', 0],
      ['Cena', '20:00', '00:00', 1],
    ]);
    expect(s.horarioApertura).toBe('12:00');
    expect(s.horarioCierre).toBe('00:00');
    expect(s.diasCierre).toEqual(['LUNES']);
  });

  it('actualiza por id, usa el orden del arreglo y deja las ausentes de baja', async () => {
    const s = await crearNorte();
    const [a, c] = s.franjas;
    const editada = await sucursalRepository.actualizar(e.restauranteId, s.id, {
      ...datos,
      diasCierre: [],
      franjas: [
        { id: c!.id, nombre: 'Cena', horaInicio: '20:30', horaFin: '23:30' },
        { nombre: 'Merienda', horaInicio: '17:00', horaFin: '19:00' },
      ],
    });
    expect(editada.franjas.map((f) => [f.nombre, f.horaInicio, f.orden])).toEqual([
      ['Cena', '20:30', 0],
      ['Merienda', '17:00', 1],
    ]);
    expect(editada.franjas[0]!.id).toBe(c!.id);
    expect(editada.diasCierre).toEqual([]);
    const baja = await prisma.franjaServicio.findUniqueOrThrow({ where: { id: a!.id } });
    expect(baja.activa).toBe(false);
    expect((await sucursalRepository.buscar(e.restauranteId, s.id))?.franjas).toHaveLength(2);
  });

  it('reactiva por nombre, sin mayúsculas ni espacios, la franja dada de baja', async () => {
    const s = await crearNorte();
    const [a] = s.franjas;
    await sucursalRepository.actualizar(e.restauranteId, s.id, { ...datos, franjas: [cena] });
    const vuelta = await sucursalRepository.actualizar(e.restauranteId, s.id, {
      ...datos,
      franjas: [{ nombre: '  almuerzo ', horaInicio: '11:00', horaFin: '15:00' }, cena],
    });
    expect(vuelta.franjas.map((f) => f.nombre)).toEqual(['almuerzo', 'Cena']); // queda con el nombre nuevo
    expect(vuelta.franjas[0]!.id).toBe(a!.id);
    expect(vuelta.franjas[0]!.horaInicio).toBe('11:00');
    expect(await prisma.franjaServicio.count({ where: { sucursalId: s.id } })).toBe(2);
  });

  it('permite intercambiar los nombres de dos franjas', async () => {
    const s = await crearNorte();
    const [a, c] = s.franjas;
    const r = await sucursalRepository.actualizar(e.restauranteId, s.id, {
      ...datos,
      franjas: [
        { id: a!.id, nombre: 'Cena', horaInicio: '12:00', horaFin: '16:00' },
        { id: c!.id, nombre: 'Almuerzo', horaInicio: '20:00', horaFin: '00:00' },
      ],
    });
    expect(r.franjas.map((f) => [f.id, f.nombre])).toEqual([
      [a!.id, 'Cena'],
      [c!.id, 'Almuerzo'],
    ]);
  });

  it('renombra la baja que choca como "(anterior)", sin ids, y numera las siguientes', async () => {
    const s = await crearNorte();
    const [a, c] = s.franjas;
    // Una baja vieja "Cena" ya ocupa el nombre; la que se da de baja ahora la sigue.
    await prisma.franjaServicio.create({
      data: {
        sucursalId: s.id,
        nombre: 'Cena (anterior)',
        horaInicio: new Date('1970-01-01T21:00:00Z'),
        horaFin: new Date('1970-01-01T22:00:00Z'),
        orden: 9,
        activa: false,
      },
    });
    // El almuerzo pasa a llamarse Cena y la Cena original se da de baja.
    await sucursalRepository.actualizar(e.restauranteId, s.id, {
      ...datos,
      franjas: [{ id: a!.id, nombre: 'Cena', horaInicio: '12:00', horaFin: '16:00' }],
    });
    const nombres = (await prisma.franjaServicio.findMany({ where: { sucursalId: s.id } }))
      .map((f) => f.nombre)
      .sort();
    expect(nombres).toEqual(['Cena', 'Cena (anterior 2)', 'Cena (anterior)']);
    const baja = await prisma.franjaServicio.findUniqueOrThrow({ where: { id: c!.id } });
    expect(baja).toMatchObject({ nombre: 'Cena (anterior 2)', activa: false });
  });

  it('no toca las franjas de otro restaurante aunque el id venga en el pedido', async () => {
    const s = await crearNorte();
    const otro = await crearEscenario();
    await expect(
      sucursalRepository.actualizar(otro.restauranteId, s.id, { ...datos, franjas: [cena] }),
    ).rejects.toThrow();
    // Un id ajeno entre las franjas de la propia sucursal se trata como franja nueva.
    const ajena = s.franjas[0]!.id;
    const propia = await sucursalRepository.actualizar(otro.restauranteId, otro.sucursalId, {
      ...datos,
      nombre: 'Centro',
      franjas: [{ id: ajena, nombre: 'Otro', horaInicio: '10:00', horaFin: '12:00' }],
    });
    expect(propia.franjas.map((f) => f.id)).not.toContain(ajena);
    const intacta = await prisma.franjaServicio.findUniqueOrThrow({ where: { id: ajena } });
    expect(intacta).toMatchObject({ nombre: 'Almuerzo', activa: true, sucursalId: s.id });
    expect(await sucursalRepository.buscar(otro.restauranteId, s.id)).toBeNull();
  });
});

describe('sucursalRepository.actualizarCancelando', () => {
  const DESDE = new Date('2030-01-01T00:00:00Z');

  async function reservar(sucursalId: string, comensalId: string, inicio: string) {
    const mesa = await prisma.mesa.findFirstOrThrow({ where: { sucursalId } });
    const { id } = await prisma.reserva.create({
      data: {
        sucursalId,
        mesaId: mesa.id,
        comensalId,
        inicio: new Date(inicio),
        cantidadPersonas: 2,
        modoAsignacion: 'MANUAL',
        estado: 'PENDIENTE',
      },
    });
    return id;
  }

  async function datosActuales(sucursalId: string): Promise<SucursalInput> {
    const s = (await sucursalRepository.buscar(e.restauranteId, sucursalId))!;
    return {
      nombre: s.nombre,
      direccion: s.direccion,
      barrio: s.barrio,
      toleranciaNoShowMin: s.toleranciaNoShowMin,
      franjas: s.franjas.map(({ id, nombre, horaInicio, horaFin }) => ({
        id,
        nombre,
        horaInicio,
        horaFin,
      })),
      diasCierre: [],
    };
  }

  it('guarda la sucursal y cancela las reservas con su motivo en una transacción', async () => {
    const a = await reservar(e.sucursalId, e.comensalId, '2030-01-08T16:00:00Z');
    const datos = { ...(await datosActuales(e.sucursalId)), diasCierre: ['MARTES' as const] };

    const { sucursal, canceladas } = await sucursalRepository.actualizarCancelando(
      e.restauranteId,
      e.sucursalId,
      datos,
      DESDE,
      (pendientes) => pendientes.map((r) => ({ id: r.id, motivo: 'El local cierra ese día' })),
    );

    expect(sucursal.diasCierre).toEqual(['MARTES']);
    expect(canceladas.map((c) => c.fila.id)).toEqual([a]);
    const fila = await prisma.reserva.findUniqueOrThrow({ where: { id: a } });
    expect(fila).toMatchObject({
      estado: 'CANCELADA',
      motivoCancelacion: 'El local cierra ese día',
    });
    expect(fila.canceladaEn).not.toBeNull();
  });

  it('si una cancelación falla revierte la sucursal y las demás reservas', async () => {
    const a = await reservar(e.sucursalId, e.comensalId, '2030-01-08T16:00:00Z');
    const antes = await datosActuales(e.sucursalId);
    const franjasAntes = (await sucursalRepository.buscar(e.restauranteId, e.sucursalId))!.franjas;

    await expect(
      sucursalRepository.actualizarCancelando(
        e.restauranteId,
        e.sucursalId,
        {
          ...antes,
          diasCierre: ['MARTES'],
          direccion: 'Otra calle 1',
          // Cambia los servicios: se quita el primero y se agrega uno nuevo.
          franjas: [
            ...antes.franjas.slice(1),
            { nombre: 'Merienda tardía', horaInicio: '17:00', horaFin: '19:00' },
          ],
        },
        DESDE,
        (pendientes) => [
          ...pendientes.map((r) => ({ id: r.id, motivo: 'El local cierra ese día' })),
          // Ya no existe como pendiente de esta sucursal: cambiarEstado devuelve false.
          { id: '01900000-0000-7000-8000-0000000000aa', motivo: 'x' },
        ],
      ),
    ).rejects.toMatchObject({ status: 409 });

    const fila = await prisma.reserva.findUniqueOrThrow({ where: { id: a } });
    expect(fila).toMatchObject({ estado: 'PENDIENTE', motivoCancelacion: null });
    const sucursal = (await sucursalRepository.buscar(e.restauranteId, e.sucursalId))!;
    expect(sucursal.diasCierre).toEqual([]);
    expect(sucursal.direccion).toBe(antes.direccion);
    expect(sucursal.franjas).toEqual(franjasAntes);
    expect(await prisma.franjaServicio.count({ where: { sucursalId: e.sucursalId } })).toBe(
      franjasAntes.length,
    );
  });

  describe('carrera entre el guardado de la sucursal y la creación de una reserva', () => {
    const MARTES = new Date('2030-01-08T16:00:00Z');
    const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

    function compuerta() {
      let abrir!: () => void;
      const abierta = new Promise<void>((r) => (abrir = r));
      return { abierta, abrir };
    }

    async function datosDeReserva() {
      const mesa = await prisma.mesa.findFirstOrThrow({ where: { sucursalId: e.sucursalId } });
      return {
        sucursalId: e.sucursalId,
        mesaId: mesa.id,
        comensalId: e.comensalId,
        inicio: MARTES,
        cantidadPersonas: 2,
        modoAsignacion: 'MANUAL' as const,
      };
    }

    // Validación de la reserva: el día tiene que estar abierto con los datos que lee la transacción.
    const validarDia = (s: { diasCierre: Parameters<typeof abreEl>[0] }) => {
      if (!abreEl(s.diasCierre, '2030-01-08'))
        throw new AppError(400, 'La sucursal no abre ese día');
    };

    it('si el cierre tiene el lock, la reserva espera, relee los días de cierre y se rechaza', async () => {
      const dentro = compuerta();
      const suelta = compuerta();
      // Un guardado en curso: tiene la fila de la sucursal bloqueada y todavía no confirmó.
      const guardado = prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM sucursal WHERE id = ${e.sucursalId}::uuid FOR NO KEY UPDATE`;
        await tx.sucursal.update({ where: { id: e.sucursalId }, data: { diasCierre: ['MARTES'] } });
        dentro.abrir();
        await suelta.abierta;
      });
      await dentro.abierta;
      let resuelta = false;
      const creacion = reservaRepository
        .crear(await datosDeReserva(), validarDia)
        .finally(() => (resuelta = true));
      creacion.catch(() => undefined);
      await pausa(300);
      expect(resuelta).toBe(false); // espera el lock del guardado
      suelta.abrir();
      await guardado;
      await expect(creacion).rejects.toMatchObject({ status: 400 });
      expect(await prisma.reserva.count({ where: { inicio: MARTES } })).toBe(0);
    });

    it('si la reserva toma el lock primero, el cierre espera y la cancela', async () => {
      const dentro = compuerta();
      const suelta = compuerta();
      const creacion = reservaRepository.crear(await datosDeReserva(), async () => {
        dentro.abrir();
        await suelta.abierta;
      });
      await dentro.abierta;
      let terminado = false;
      const guardado = sucursalRepository
        .actualizarCancelando(
          e.restauranteId,
          e.sucursalId,
          { ...(await datosActuales(e.sucursalId)), diasCierre: ['MARTES'] },
          DESDE,
          (pendientes) => pendientes.map((r) => ({ id: r.id, motivo: 'El local cierra ese día' })),
        )
        .finally(() => (terminado = true));
      await pausa(300);
      expect(terminado).toBe(false); // bloqueado por el lock de la reserva
      suelta.abrir();
      const fila = await creacion;
      const { canceladas } = await guardado;
      expect(canceladas.map((c) => c.fila.id)).toEqual([fila!.id]);
      const guardada = await prisma.reserva.findUniqueOrThrow({ where: { id: fila!.id } });
      expect(guardada.estado).toBe('CANCELADA');
    });
  });

  it('no cancela reservas de otro restaurante ni las anteriores a la fecha de corte', async () => {
    const otro = await crearEscenario();
    const ajena = await reservar(otro.sucursalId, otro.comensalId, '2030-01-08T16:00:00Z');
    const pasada = await reservar(e.sucursalId, e.comensalId, '2029-12-25T16:00:00Z');
    const datos = { ...(await datosActuales(e.sucursalId)), diasCierre: ['MARTES' as const] };
    let vistas: string[] = [];

    await sucursalRepository.actualizarCancelando(
      e.restauranteId,
      e.sucursalId,
      datos,
      DESDE,
      (p) => {
        vistas = p.map((r) => r.id);
        return [];
      },
    );

    expect(vistas).toEqual([]);
    for (const id of [ajena, pasada]) {
      expect((await prisma.reserva.findUniqueOrThrow({ where: { id } })).estado).toBe('PENDIENTE');
    }
  });
});

describe('migración configuracion_apertura_por_defecto', () => {
  const sql = readFileSync(
    join(
      __dirname,
      '../../prisma/migrations/20261103120000_configuracion_apertura_por_defecto/migration.sql',
    ),
    'utf8',
  );

  it('completa las sucursales sin configuración y respeta las que ya tienen', async () => {
    await prisma.configuracionApertura.deleteMany();
    const otra = await prisma.sucursal.create({
      data: {
        ...(await prisma.sucursal.findUniqueOrThrow({ where: { id: e.sucursalId } })),
        id: undefined,
        nombre: 'Sur',
      },
    });
    await prisma.configuracionApertura.create({
      data: {
        sucursalId: otra.id,
        semanasHistoricoMinimo: 10,
        cubiertosPorMozo: 7,
        platosPorCocineroHora: 9,
      },
    });

    await prisma.$executeRawUnsafe(sql);
    await prisma.$executeRawUnsafe(sql); // idempotente

    const propia = await prisma.configuracionApertura.findUniqueOrThrow({
      where: { sucursalId: e.sucursalId },
    });
    expect(propia.semanasHistoricoMinimo).toBe(8);
    expect(Number(propia.cubiertosPorMozo)).toBe(20);
    const intacta = await prisma.configuracionApertura.findUniqueOrThrow({
      where: { sucursalId: otra.id },
    });
    expect(Number(intacta.cubiertosPorMozo)).toBe(7);
  });
});
