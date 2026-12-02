import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prisma } from '../lib/prisma';
import { crearEscenario, limpiarBase, type Escenario } from '../test/db-setup';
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
