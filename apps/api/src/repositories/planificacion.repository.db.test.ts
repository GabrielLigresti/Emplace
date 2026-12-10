import type { FranjaRef } from '@pgim/shared';
import type { Prisma } from '../generated/prisma/client';
import type { FilaPronosticada } from '../domain/pronostico/por-reservas';
import { crearVerificadorStock, type AlertaNueva } from '../domain/verificadores/verificadores';
import { prisma } from '../lib/prisma';
import { crearEscenario, limpiarBase, type Escenario } from '../test/db-setup';
import { aperturaRepository } from './apertura.repository';
import {
  planificacionRepository,
  type FasesPlanificacion,
  type ResultadoPlanificacion,
} from './planificacion.repository';
import { createAperturaService } from '../services/apertura/apertura.service';

afterAll(() => prisma.$disconnect());

const SEMANA = '2026-11-09'; // lunes
const AHORA = new Date('2026-11-04T15:00:00Z');
const hora = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

// Los servicios del escenario: Almuerzo (12:00-16:00) y Cena (20:00-00:00).
type Servicio = 'ALMUERZO' | 'CENA';
let franjas: Record<Servicio, FranjaRef>;
const ref = (servicio: Servicio) => franjas[servicio];

const fila = (
  fecha: string,
  franja: Servicio,
  demanda: FilaPronosticada['demanda'] = [],
  cubiertos = 10,
): FilaPronosticada => ({
  fecha,
  franja: ref(franja),
  cubiertosReservados: 3,
  cubiertosEstimados: cubiertos,
  limiteInferior: 8,
  limiteSuperior: 12,
  cubiertosPersonal: cubiertos + 4,
  desvio: 2.5,
  ingresoEstimado: 1234.5,
  metodo: 'RESERVAS_Y_PATRON',
  demanda,
});

const vacio: ResultadoPlanificacion = { alertas: [], turnos: [] };

// Fases que guardan las filas y planifican con lo que devuelve `resultado`.
const fases = (
  filas: FilaPronosticada[],
  resultado: (
    pronosticos: { id: string; fecha: string; franja: FranjaRef }[],
  ) => ResultadoPlanificacion = () => vacio,
): jest.Mocked<FasesPlanificacion> => ({
  pronosticar: jest.fn(async (_tx: Prisma.TransactionClient) => ({ filas, errorSemanal: 12.34 })),
  planificar: jest.fn(async (_tx, pronosticos) => resultado(pronosticos)),
});

const alertaSobre = (id: string | null, fecha: string): AlertaNueva => ({
  tipo: 'CAPACIDAD_MESAS',
  severidad: 'ADVERTENCIA',
  descripcion: 'Falta lugar',
  pronosticoId: id,
  existenciaId: null,
  fecha,
  franja: ref('CENA'),
  arquetipo: null,
  cantidad: 3,
});

describe('planificación de turnos', () => {
  let e: Escenario;
  let tenant: { restauranteId: string; sucursalId: string };

  beforeEach(async () => {
    await limpiarBase();
    e = await crearEscenario();
    franjas = {
      ALMUERZO: { id: e.franjaAlmuerzoId, nombre: 'Almuerzo', orden: 0 },
      CENA: { id: e.franjaCenaId, nombre: 'Cena', orden: 1 },
    };
    tenant = { restauranteId: e.restauranteId, sucursalId: e.sucursalId };
  });

  const contar = {
    pronosticos: () => prisma.pronostico.count({ where: { sucursalId: e.sucursalId } }),
    planificaciones: () => prisma.planificacionTurnos.count(),
    turnos: () => prisma.turno.count(),
    alertas: () => prisma.alerta.count(),
  };

  async function empleado(
    restauranteId: string,
    sucursales: string[],
    nombre: string,
    arquetipo: 'MOZO' | 'COCINERO' | 'OTRO' = 'MOZO',
    opciones: { horas?: number; activo?: boolean } = {},
  ) {
    const rol = await prisma.rol.create({
      data: { restauranteId, nombre: `${nombre}-rol`, arquetipo },
    });
    const usuario = await prisma.usuario.create({
      data: {
        email: `${nombre}-${Math.random()}@prueba.test`,
        passwordHash: 'x',
        tipo: 'EMPLEADO',
        activo: opciones.activo ?? true,
        empleado: {
          create: {
            restauranteId,
            rolId: rol.id,
            nombreCompleto: nombre,
            horasSemanalesMax: opciones.horas ?? 40,
            sucursales: { create: sucursales.map((sucursalId) => ({ sucursalId })) },
          },
        },
      },
    });
    return usuario.id;
  }

  // Una sucursal más del mismo restaurante, con los mismos dos servicios.
  async function sucursalNorte() {
    return prisma.sucursal.create({
      data: {
        restauranteId: e.restauranteId,
        nombre: 'Norte',
        direccion: 'x',
        barrio: 'SAN_NICOLAS',
        toleranciaNoShowMin: 15,
        franjasServicio: {
          create: [
            { nombre: 'Almuerzo', horaInicio: hora('12:00'), horaFin: hora('16:00'), orden: 0 },
            { nombre: 'Cena', horaInicio: hora('20:00'), horaFin: hora('00:00'), orden: 1 },
          ],
        },
      },
      include: { franjasServicio: true },
    });
  }

  it('guarda pronósticos, planificación, turnos y alertas en una transacción', async () => {
    const mozo = await empleado(e.restauranteId, [e.sucursalId], 'Ana');
    const creada = await planificacionRepository.planificar(
      tenant,
      SEMANA,
      fases([fila('2026-11-09', 'CENA')], (p) => ({
        alertas: [alertaSobre(p[0]!.id, '2026-11-09')],
        turnos: [{ empleadoId: mozo, fecha: '2026-11-09', franja: ref('CENA') }],
      })),
    );
    expect(creada).toBe(true);
    const plan = await planificacionRepository.deSemana(tenant, SEMANA);
    expect(plan).toMatchObject({ estado: 'BORRADOR', semanaDesde: SEMANA, confirmadaEn: null });
    expect(plan!.turnos).toEqual([
      {
        fecha: '2026-11-09',
        franja: ref('CENA'),
        empleadoId: mozo,
        nombre: 'Ana',
        arquetipo: 'MOZO',
      },
    ]);
    expect(plan!.alertas).toEqual([
      expect.objectContaining({
        tipo: 'CAPACIDAD_MESAS',
        fecha: '2026-11-09',
        franja: ref('CENA'),
        cantidad: 3,
      }),
    ]);
    // La dotación sale de los turnos y de los faltantes, no se guarda.
    expect(plan!.dotacion).toEqual([
      { fecha: '2026-11-09', franja: ref('CENA'), arquetipo: 'MOZO', cantidad: 1 },
    ]);
  });

  it('lee la semana ordenada, con nombres de ítem y números', async () => {
    await planificacionRepository.planificar(
      tenant,
      SEMANA,
      fases([
        fila('2026-11-10', 'CENA'),
        fila('2026-11-09', 'CENA'),
        fila('2026-11-09', 'ALMUERZO', [{ itemMenuId: e.pizzaId, cantidad: 3 }]),
      ]),
    );
    const r = await aperturaRepository.pronosticosDeSemana(e.restauranteId, e.sucursalId, SEMANA);
    expect(r.map((p) => `${p.fecha} ${p.franja.nombre}`)).toEqual([
      '2026-11-09 Almuerzo',
      '2026-11-09 Cena',
      '2026-11-10 Cena',
    ]);
    expect(r[0]).toMatchObject({
      ingresoEstimado: 1234.5,
      cubiertosReservados: 3,
      errorSemanal: 12.34,
    });
    expect(r[0]!.demanda).toEqual([
      { itemMenuId: e.pizzaId, nombre: 'Pizza', cantidad: 3, deCocina: false },
    ]);
  });

  it('no lee pronósticos fuera de los 7 días de la semana', async () => {
    await planificacionRepository.planificar(
      tenant,
      SEMANA,
      fases([fila('2026-11-08', 'CENA'), fila('2026-11-15', 'CENA'), fila('2026-11-16', 'CENA')]),
    );
    const r = await aperturaRepository.pronosticosDeSemana(e.restauranteId, e.sucursalId, SEMANA);
    expect(r.map((p) => p.fecha)).toEqual(['2026-11-15']);
  });

  it('la dotación suma los turnos y el faltante de cada franja y arquetipo', async () => {
    const mozo = await empleado(e.restauranteId, [e.sucursalId], 'Ana');
    await planificacionRepository.planificar(
      tenant,
      SEMANA,
      fases([fila('2026-11-09', 'CENA')], () => ({
        alertas: [
          {
            ...alertaSobre(null, '2026-11-09'),
            tipo: 'FALTANTE_PERSONAL',
            severidad: 'CRITICA',
            arquetipo: 'MOZO',
            cantidad: 2,
          },
        ],
        turnos: [{ empleadoId: mozo, fecha: '2026-11-09', franja: ref('CENA') }],
      })),
    );
    const plan = await planificacionRepository.deSemana(tenant, SEMANA);
    expect(plan!.dotacion).toEqual([
      { fecha: '2026-11-09', franja: ref('CENA'), arquetipo: 'MOZO', cantidad: 3 },
    ]);
    expect(plan!.alertas[0]).toMatchObject({ tipo: 'FALTANTE_PERSONAL', arquetipo: 'MOZO' });
  });

  it('si una fase lanza un error, no queda nada', async () => {
    const mozo = await empleado(e.restauranteId, [e.sucursalId], 'Ana');
    const rota: FasesPlanificacion = {
      pronosticar: async () => ({ filas: [fila('2026-11-09', 'CENA')], errorSemanal: null }),
      planificar: async () => {
        throw new Error('falla');
      },
    };
    await expect(planificacionRepository.planificar(tenant, SEMANA, rota)).rejects.toThrow('falla');
    expect(await contar.pronosticos()).toBe(0);
    expect(await contar.planificaciones()).toBe(0);

    // También si falla al guardar los turnos: un turno de un empleado inexistente.
    const malos = fases([fila('2026-11-09', 'CENA')], (p) => ({
      alertas: [alertaSobre(p[0]!.id, '2026-11-09')],
      turnos: [
        { empleadoId: mozo, fecha: '2026-11-09', franja: ref('CENA') },
        { empleadoId: e.sucursalId, fecha: '2026-11-09', franja: ref('CENA') },
      ],
    }));
    await expect(planificacionRepository.planificar(tenant, SEMANA, malos)).rejects.toThrow();
    expect(await contar.pronosticos()).toBe(0);
    expect(await contar.planificaciones()).toBe(0);
    expect(await contar.turnos()).toBe(0);
    expect(await contar.alertas()).toBe(0);
  });

  it('guarda cubiertos reservados, de personal, desvío y el error semanal en todas las filas', async () => {
    await planificacionRepository.planificar(
      tenant,
      SEMANA,
      fases([fila('2026-11-09', 'CENA'), fila('2026-11-10', 'CENA')]),
    );
    const guardadas = await prisma.pronostico.findMany({ where: { sucursalId: e.sucursalId } });
    expect(guardadas).toHaveLength(2);
    for (const g of guardadas) {
      expect(g).toMatchObject({ cubiertosReservados: 3, cubiertosPersonal: 14 });
      expect(Number(g.desvio)).toBe(2.5);
      expect(Number(g.errorSemanal)).toBe(12.34);
    }
  });

  it('sin filas (sucursal sin servicios) igual crea la planificación', async () => {
    const vacias: FasesPlanificacion = {
      pronosticar: async () => ({ filas: [], errorSemanal: null }),
      planificar: jest.fn(async () => vacio),
    };
    expect(await planificacionRepository.planificar(tenant, SEMANA, vacias)).toBe(true);
    expect(await contar.pronosticos()).toBe(0);
    expect(await contar.planificaciones()).toBe(1);
  });

  it('pronósticos del 6B sin planificación: los conserva y agrega la planificación', async () => {
    await prisma.pronostico.create({
      data: {
        sucursalId: e.sucursalId,
        fechaServicio: new Date(`${SEMANA}T00:00:00Z`),
        franjaId: e.franjaCenaId,
        cubiertosEstimados: 7,
        limiteInferior: 5,
        limiteSuperior: 9,
        ingresoEstimado: 100,
        metodo: 'NAIVE_ESTACIONAL',
        demandasItem: { create: [{ itemMenuId: e.pizzaId, cantidadEstimada: 4 }] },
      },
    });
    const f = fases([fila('2026-11-09', 'ALMUERZO')]);
    expect(await planificacionRepository.planificar(tenant, SEMANA, f)).toBe(true);
    expect(f.pronosticar).not.toHaveBeenCalled();
    expect(f.planificar).toHaveBeenCalledWith(expect.anything(), [
      expect.objectContaining({
        fecha: '2026-11-09',
        franja: ref('CENA'),
        cubiertosEstimados: 7,
        demanda: [{ itemMenuId: e.pizzaId, cantidad: 4 }],
      }),
    ]);
    expect(await contar.pronosticos()).toBe(1);
    expect(await contar.planificaciones()).toBe(1);
  });

  it('con una planificación existente, planificar no recalcula', async () => {
    await planificacionRepository.planificar(tenant, SEMANA, fases([fila('2026-11-09', 'CENA')]));
    const f = fases([fila('2026-11-09', 'ALMUERZO')]);
    expect(await planificacionRepository.planificar(tenant, SEMANA, f)).toBe(false);
    expect(f.pronosticar).not.toHaveBeenCalled();
    expect(f.planificar).not.toHaveBeenCalled();
  });

  it('regenerar con alertas que apuntan a pronósticos no choca con la clave foránea', async () => {
    const mozo = await empleado(e.restauranteId, [e.sucursalId], 'Ana');
    await planificacionRepository.planificar(
      tenant,
      SEMANA,
      fases([fila('2026-11-09', 'CENA'), fila('2026-11-10', 'CENA')], (p) => ({
        alertas: p.map((x) => alertaSobre(x.id, x.fecha)),
        turnos: [{ empleadoId: mozo, fecha: '2026-11-09', franja: ref('CENA') }],
      })),
    );
    // Otra semana: no se toca.
    await planificacionRepository.planificar(
      tenant,
      '2026-11-16',
      fases([fila('2026-11-16', 'CENA')], (p) => ({
        alertas: [alertaSobre(p[0]!.id, '2026-11-16')],
        turnos: [],
      })),
    );
    expect(await contar.alertas()).toBe(3);

    const regenerado = await planificacionRepository.reemplazarYPlanificar(
      tenant,
      SEMANA,
      fases([fila('2026-11-09', 'CENA', [], 30)], (p) => ({
        alertas: [alertaSobre(p[0]!.id, '2026-11-09')],
        turnos: [],
      })),
    );
    expect(regenerado).toBe(true);
    expect(await contar.pronosticos()).toBe(2);
    expect(await contar.planificaciones()).toBe(2);
    expect(await contar.turnos()).toBe(0);
    expect(await contar.alertas()).toBe(2);
    const nueva = await aperturaRepository.pronosticosDeSemana(
      e.restauranteId,
      e.sucursalId,
      SEMANA,
    );
    expect(nueva).toHaveLength(1);
    expect(nueva[0]).toMatchObject({ cubiertosEstimados: 30 });
  });

  it('regenerar una planificación confirmada responde 409 y no toca nada', async () => {
    await planificacionRepository.planificar(tenant, SEMANA, fases([fila('2026-11-09', 'CENA')]));
    const { id } = (await planificacionRepository.deSemana(tenant, SEMANA))!;
    await planificacionRepository.confirmar(tenant, id, AHORA);
    const f = fases([fila('2026-11-09', 'ALMUERZO')]);
    await expect(
      planificacionRepository.reemplazarYPlanificar(tenant, SEMANA, f),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.pronosticar).not.toHaveBeenCalled();
    expect(await contar.pronosticos()).toBe(1);
  });

  it('dos planificar en paralelo dejan una sola planificación', async () => {
    const f = () => ({
      pronosticar: jest.fn(async () => {
        await new Promise((r) => setTimeout(r, 200));
        return { filas: [fila('2026-11-09', 'CENA')], errorSemanal: null };
      }),
      planificar: jest.fn(async () => vacio),
    });
    const a = f();
    const b = f();
    const resultados = await Promise.all([
      planificacionRepository.planificar(tenant, SEMANA, a),
      planificacionRepository.planificar(tenant, SEMANA, b),
    ]);
    expect(resultados.sort()).toEqual([false, true]);
    expect(a.pronosticar.mock.calls.length + b.pronosticar.mock.calls.length).toBe(1);
    expect(await contar.planificaciones()).toBe(1);
    expect(await contar.pronosticos()).toBe(1);
  });

  it('12 planificar en paralelo no agotan el pool y dejan una sola planificación', async () => {
    const resultados = await Promise.all(
      Array.from({ length: 12 }, () =>
        planificacionRepository.planificar(tenant, SEMANA, {
          pronosticar: async (tx) => {
            await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA, tx);
            await planificacionRepository.contexto(tenant, SEMANA, tx);
            return { filas: [fila('2026-11-09', 'CENA')], errorSemanal: null };
          },
          planificar: async () => vacio,
        }),
      ),
    );
    expect(resultados.filter(Boolean)).toHaveLength(1);
    expect(await contar.planificaciones()).toBe(1);
  }, 30_000);

  it('dos confirmar a la vez: uno pasa y el otro responde 409', async () => {
    await planificacionRepository.planificar(tenant, SEMANA, fases([fila('2026-11-09', 'CENA')]));
    const { id } = (await planificacionRepository.deSemana(tenant, SEMANA))!;
    const resultados = await Promise.allSettled([
      planificacionRepository.confirmar(tenant, id, AHORA),
      planificacionRepository.confirmar(tenant, id, AHORA),
    ]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rechazo = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rechazo.reason).toMatchObject({ status: 409 });
    expect(await planificacionRepository.deSemana(tenant, SEMANA)).toMatchObject({
      estado: 'CONFIRMADA',
      confirmadaEn: AHORA.toISOString(),
    });
  });

  it('regenerar mientras se confirma nunca deja una confirmada modificada', async () => {
    const mozo = await empleado(e.restauranteId, [e.sucursalId], 'Ana');
    await planificacionRepository.planificar(
      tenant,
      SEMANA,
      fases([fila('2026-11-09', 'CENA')], () => ({
        alertas: [],
        turnos: [{ empleadoId: mozo, fecha: '2026-11-09', franja: ref('CENA') }],
      })),
    );
    const antes = (await planificacionRepository.deSemana(tenant, SEMANA))!;
    const lento: FasesPlanificacion = {
      pronosticar: async () => {
        await new Promise((r) => setTimeout(r, 100));
        return { filas: [fila('2026-11-09', 'CENA', [], 99)], errorSemanal: null };
      },
      planificar: async () => vacio,
    };
    const [regenerar, confirmar] = await Promise.allSettled([
      planificacionRepository.reemplazarYPlanificar(tenant, SEMANA, lento),
      planificacionRepository.confirmar(tenant, antes.id, AHORA),
    ]);
    const despues = (await planificacionRepository.deSemana(tenant, SEMANA))!;
    if (despues.estado === 'CONFIRMADA') {
      // Si ganó confirmar, regenerar se rechazó y la semana quedó intacta.
      expect(confirmar.status).toBe('fulfilled');
      expect(regenerar).toMatchObject({ status: 'rejected', reason: { status: 409 } });
      expect(despues.turnos).toEqual(antes.turnos);
      expect(despues.id).toBe(antes.id);
    } else {
      // Si ganó regenerar, la planificación anterior ya no existe: 404, no hay nada que confirmar.
      expect(regenerar.status).toBe('fulfilled');
      expect(confirmar).toMatchObject({ status: 'rejected', reason: { status: 404 } });
      expect(despues.turnos).toEqual([]);
    }
  });

  it('confirmar una planificación ajena responde 404', async () => {
    await planificacionRepository.planificar(tenant, SEMANA, fases([fila('2026-11-09', 'CENA')]));
    const { id } = (await planificacionRepository.deSemana(tenant, SEMANA))!;
    const otro = await crearEscenario();
    await expect(
      planificacionRepository.confirmar(
        { restauranteId: otro.restauranteId, sucursalId: otro.sucursalId },
        id,
        AHORA,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      planificacionRepository.confirmar(
        { restauranteId: otro.restauranteId, sucursalId: e.sucursalId },
        id,
        AHORA,
      ),
    ).rejects.toThrow();
    expect(await planificacionRepository.deSemana(tenant, SEMANA)).toMatchObject({
      estado: 'BORRADOR',
    });
  });

  it('no ve la planificación de otra sucursal ni de otro restaurante', async () => {
    await planificacionRepository.planificar(tenant, SEMANA, fases([fila('2026-11-09', 'CENA')]));
    const otro = await crearEscenario();
    expect(
      await planificacionRepository.deSemana(
        { restauranteId: otro.restauranteId, sucursalId: otro.sucursalId },
        SEMANA,
      ),
    ).toBeNull();
    expect(
      await planificacionRepository.deSemana(
        { restauranteId: otro.restauranteId, sucursalId: e.sucursalId },
        SEMANA,
      ),
    ).toBeNull();
    const hermana = await prisma.sucursal.create({
      data: {
        restauranteId: e.restauranteId,
        nombre: 'Norte',
        direccion: 'x',
        barrio: 'SAN_NICOLAS',
        toleranciaNoShowMin: 15,
      },
    });
    expect(
      await planificacionRepository.deSemana(
        { restauranteId: e.restauranteId, sucursalId: hermana.id },
        SEMANA,
      ),
    ).toBeNull();
  });

  it('planificar con una sucursal de otro restaurante falla sin escribir', async () => {
    const otro = await crearEscenario();
    await expect(
      planificacionRepository.planificar(
        { restauranteId: otro.restauranteId, sucursalId: e.sucursalId },
        SEMANA,
        fases([fila('2026-11-09', 'CENA')]),
      ),
    ).rejects.toThrow();
    expect(await contar.pronosticos()).toBe(0);
  });

  describe('contexto', () => {
    it('trae solo empleados activos de la sucursal; los turnos de otras sucursales ocupan la franja y suman horas', async () => {
      const norte = await sucursalNorte();
      const ana = await empleado(e.restauranteId, [e.sucursalId, norte.id], 'Ana');
      const beto = await empleado(e.restauranteId, [e.sucursalId], 'Beto', 'COCINERO', {
        horas: 20,
      });
      await empleado(e.restauranteId, [e.sucursalId], 'Inactivo', 'MOZO', { activo: false });
      await empleado(e.restauranteId, [norte.id], 'DeNorte');
      await empleado(e.restauranteId, [e.sucursalId], 'Gerente', 'OTRO');
      const otro = await crearEscenario();
      await empleado(otro.restauranteId, [otro.sucursalId], 'Ajeno');

      // Ana ya tiene la cena del lunes en Norte (4 h) y un almuerzo de la semana siguiente.
      const planNorte = await prisma.planificacionTurnos.create({
        data: { sucursalId: norte.id, semanaDesde: new Date(`${SEMANA}T00:00:00Z`) },
      });
      const planSig = await prisma.planificacionTurnos.create({
        data: { sucursalId: norte.id, semanaDesde: new Date('2026-11-16T00:00:00Z') },
      });
      await prisma.turno.createMany({
        data: [
          {
            planificacionId: planNorte.id,
            empleadoId: ana,
            sucursalId: norte.id,
            fecha: new Date('2026-11-09T00:00:00Z'),
            franjaId: norte.franjasServicio.find((f) => f.nombre === 'Cena')!.id,
          },
          {
            planificacionId: planSig.id,
            empleadoId: ana,
            sucursalId: norte.id,
            fecha: new Date('2026-11-16T00:00:00Z'),
            franjaId: norte.franjasServicio.find((f) => f.nombre === 'Almuerzo')!.id,
          },
        ],
      });

      const ctx = await prisma.$transaction((tx) =>
        planificacionRepository.contexto(tenant, SEMANA, tx),
      );
      expect(ctx.empleados.map((x) => x.nombre).sort()).toEqual(['Ana', 'Beto']);
      const a = ctx.empleados.find((x) => x.id === ana)!;
      expect(a).toMatchObject({ arquetipo: 'MOZO', horasSemanalesMax: 40, horasYaAsignadas: 4 });
      expect([...a.ocupado]).toEqual([`2026-11-09|${e.franjaCenaId}`]);
      const b = ctx.empleados.find((x) => x.id === beto)!;
      expect(b).toMatchObject({
        arquetipo: 'COCINERO',
        horasSemanalesMax: 20,
        horasYaAsignadas: 0,
      });
      expect(b.ocupado.size).toBe(0);
      expect(ctx.horarios).toHaveLength(2);
    });

    it('trae mesas activas, reservas pendientes y activas, existencias con unidad y recetas', async () => {
      await prisma.mesa.create({
        data: {
          sucursalId: e.sucursalId,
          numero: 5,
          capacidad: 6,
          posX: 1,
          posY: 1,
          activa: false,
        },
      });
      const mesa = await prisma.mesa.findFirstOrThrow({
        where: { sucursalId: e.sucursalId, activa: true },
      });
      await prisma.reserva.create({
        data: {
          sucursalId: e.sucursalId,
          mesaId: mesa.id,
          comensalId: e.comensalId,
          inicio: new Date('2026-11-10T23:00:00Z'),
          cantidadPersonas: 3,
          modoAsignacion: 'MANUAL',
          estado: 'PENDIENTE',
        },
      });
      await prisma.reserva.create({
        data: {
          sucursalId: e.sucursalId,
          mesaId: mesa.id,
          comensalId: e.comensalId,
          inicio: new Date('2026-11-10T21:00:00Z'),
          // 5 y no 2: el escenario ya tiene una reserva ACTIVA de 2 con fecha de hoy.
          cantidadPersonas: 5,
          modoAsignacion: 'MANUAL',
          estado: 'CANCELADA',
        },
      });
      const ctx = await prisma.$transaction((tx) =>
        planificacionRepository.contexto(tenant, SEMANA, tx),
      );
      expect(ctx.capacidadMesas).toEqual([4]);
      expect(ctx.reservas.map((r) => r.cantidadPersonas).sort()).toContain(3);
      expect(ctx.reservas.map((r) => r.cantidadPersonas)).not.toContain(5);
      expect(ctx.existencias.get(e.harinaId)).toMatchObject({
        nombre: 'Harina',
        unidad: 'g',
        cantidad: 1000,
      });
      expect([...ctx.recetas.keys()]).toEqual([e.pizzaId]);
      expect(ctx.conReceta.has(e.pizzaId)).toBe(false); // la categoría de la prueba no exige receta
    });
  });

  it('un plato de reventa cuya demanda supera la existencia genera FALTANTE_STOCK_PREVISTO', async () => {
    const gaseosa = await prisma.componenteInventario.create({
      data: {
        restauranteId: e.restauranteId,
        tipo: 'INSUMO',
        nombre: 'Gaseosa',
        unidadBase: 'UNIDAD',
      },
    });
    await prisma.existencia.create({
      data: { sucursalId: e.sucursalId, componenteId: gaseosa.id, cantidadActual: 5 },
    });
    const categoria = await prisma.categoria.findFirstOrThrow({
      where: { restauranteId: e.restauranteId },
    });
    const reventa = await prisma.itemMenu.create({
      data: {
        restauranteId: e.restauranteId,
        categoriaId: categoria.id,
        nombre: 'Gaseosa 500',
        precio: 500,
        insumoId: gaseosa.id,
      },
    });
    const ctx = await prisma.$transaction((tx) =>
      planificacionRepository.contexto(tenant, SEMANA, tx),
    );
    expect(ctx.recetas.has(reventa.id)).toBe(true);
    expect(ctx.conReceta.has(reventa.id)).toBe(false);
    const alertas = crearVerificadorStock({
      semanaDesde: SEMANA,
      recetas: ctx.recetas,
      existencias: ctx.existencias,
    }).verificar([
      {
        id: 'p1',
        fecha: SEMANA,
        franja: ref('CENA'),
        cubiertosEstimados: 10,
        cubiertosPersonal: 10,
        desvio: 0,
        demanda: [{ itemMenuId: reventa.id, cantidad: 8 }],
      },
    ]);
    expect(alertas).toEqual([
      expect.objectContaining({ tipo: 'FALTANTE_STOCK_PREVISTO', cantidad: 3 }),
    ]);
    expect(alertas[0]!.descripcion).toContain('Gaseosa');
  });

  // 12 semanas hasta ayer: dos servicios por día, con su cuenta cerrada y un pedido entregado.
  async function cargarHistorial12Semanas() {
    const mesa = await prisma.mesa.findFirstOrThrow({ where: { sucursalId: e.sucursalId } });
    const desde = new Date('2026-08-10T00:00:00Z');
    const reservas = [];
    for (let d = 0; d < 12 * 7; d++) {
      for (const h of [15, 23]) {
        const inicio = new Date(desde.getTime() + d * 86_400_000 + h * 3_600_000);
        reservas.push({
          sucursalId: e.sucursalId,
          mesaId: mesa.id,
          comensalId: e.comensalId,
          inicio,
          cantidadPersonas: 4,
          modoAsignacion: 'MANUAL' as const,
          estado: 'FINALIZADA' as const,
          cuentaMesa: {
            create: {
              estado: 'CERRADA' as const,
              pedidos: {
                create: {
                  sucursalId: e.sucursalId,
                  numero: d * 10 + h,
                  estado: 'ENTREGADO' as const,
                  lineas: {
                    create: [{ itemMenuId: e.pizzaId, cantidad: 2, precioUnitario: 1000 }],
                  },
                },
              },
            },
          },
        });
      }
    }
    for (const r of reservas) await prisma.reserva.create({ data: r });
  }

  describe('simulación semanal', () => {
    it('una sucursal sin historial obtiene pronósticos, alertas y planificación', async () => {
      await prisma.configuracionApertura.create({
        data: { sucursalId: e.sucursalId, cubiertosPorMozo: 20, platosPorCocineroHora: 12 },
      });
      // La reserva del escenario es de hoy: queda fuera de la ventana del pronóstico.
      const servicio = createAperturaService(aperturaRepository, planificacionRepository);

      const res = await servicio.obtenerAsistente(tenant, AHORA);

      expect(res.semanasHistorial).toBe(0);
      expect(res.planificacion.estado).toBe('BORRADOR');
      expect(res.pronosticos).toHaveLength(14); // 7 días × 2 servicios
      for (const p of res.pronosticos) {
        expect(p.metodo).toBe('RESERVAS_Y_PATRON');
        expect(p.errorSemanal).toBeNull();
        expect(p.cubiertosEstimados).toBeGreaterThan(0);
        expect(p.limiteInferior).toBeLessThanOrEqual(p.cubiertosEstimados);
        expect(p.limiteSuperior).toBeGreaterThanOrEqual(p.cubiertosEstimados);
      }
      // Sin empleados, la dotación que pide el pronóstico queda como faltante.
      expect(res.planificacion.alertas.some((a) => a.tipo === 'FALTANTE_PERSONAL')).toBe(true);
      const guardado = await prisma.pronostico.findFirstOrThrow({
        where: { sucursalId: e.sucursalId },
      });
      expect(guardado.cubiertosPersonal).toBeGreaterThanOrEqual(guardado.cubiertosEstimados);
      expect(Number(guardado.desvio)).toBeGreaterThan(0);
    });

    it('con 12 semanas de historial planifica en 10 segundos o menos', async () => {
      await prisma.configuracionApertura.create({
        data: { sucursalId: e.sucursalId, cubiertosPorMozo: 20, platosPorCocineroHora: 12 },
      });
      await empleado(e.restauranteId, [e.sucursalId], 'Ana');
      await empleado(e.restauranteId, [e.sucursalId], 'Beto', 'COCINERO');
      await cargarHistorial12Semanas();

      const servicio = createAperturaService(aperturaRepository, planificacionRepository);
      const t0 = Date.now();
      const res = await servicio.obtenerAsistente(tenant, new Date('2026-11-04T15:00:00Z'));
      expect(Date.now() - t0).toBeLessThanOrEqual(10_000);
      expect(res.semanasHistorial).toBeGreaterThanOrEqual(12);
      expect(res.planificacion).not.toBeNull();
      expect(res.planificacion!.turnos.length).toBeGreaterThan(0);
      expect(res.pronosticos.length).toBeGreaterThan(0);
    }, 120_000);
  });

  describe('semana en curso', () => {
    it('consultarla no crea pronósticos, planificaciones, turnos ni alertas', async () => {
      await prisma.configuracionApertura.create({
        data: { sucursalId: e.sucursalId, cubiertosPorMozo: 20, platosPorCocineroHora: 12 },
      });
      const antes = [
        await contar.pronosticos(),
        await contar.planificaciones(),
        await contar.turnos(),
        await contar.alertas(),
      ];
      const servicio = createAperturaService(aperturaRepository, planificacionRepository);

      const res = await servicio.semanaEnCurso(tenant, AHORA);

      expect(res.semanaDesde).toBe('2026-11-02');
      expect(res.servicios).toHaveLength(14);
      expect(res.servicios.filter((s) => s.estado === 'POR_VENIR').length).toBeGreaterThan(0);
      expect([
        await contar.pronosticos(),
        await contar.planificaciones(),
        await contar.turnos(),
        await contar.alertas(),
      ]).toEqual(antes);
    });
  });

  describe('turnos propios', () => {
    async function planificacionCon(
      sucursalId: string,
      semana: string,
      estado: 'BORRADOR' | 'CONFIRMADA',
      turnos: { empleadoId: string; fecha: string; franja: Servicio }[],
    ) {
      await prisma.planificacionTurnos.create({
        data: {
          sucursalId,
          semanaDesde: new Date(`${semana}T00:00:00Z`),
          estado,
          turnos: {
            create: turnos.map((t) => ({
              empleadoId: t.empleadoId,
              sucursalId,
              fecha: new Date(`${t.fecha}T00:00:00Z`),
              franjaId: ref(t.franja).id,
            })),
          },
        },
      });
    }

    it('devuelve solo turnos confirmados, de hoy en adelante, ordenados por fecha y franja', async () => {
      const ana = await empleado(e.restauranteId, [e.sucursalId], 'Ana');
      await planificacionCon(e.sucursalId, '2026-11-02', 'CONFIRMADA', [
        { empleadoId: ana, fecha: '2026-11-03', franja: 'CENA' }, // ya pasó
        { empleadoId: ana, fecha: '2026-11-04', franja: 'CENA' },
        { empleadoId: ana, fecha: '2026-11-04', franja: 'ALMUERZO' },
        { empleadoId: ana, fecha: '2026-11-05', franja: 'ALMUERZO' },
      ]);
      await planificacionCon(e.sucursalId, '2026-11-09', 'BORRADOR', [
        { empleadoId: ana, fecha: '2026-11-09', franja: 'CENA' },
      ]);
      expect(await planificacionRepository.turnosDe(e.restauranteId, ana, '2026-11-04')).toEqual([
        {
          fecha: '2026-11-04',
          franja: ref('ALMUERZO'),
          sucursal: 'Centro',
          horaInicio: '12:00',
          horaFin: '16:00',
        },
        {
          fecha: '2026-11-04',
          franja: ref('CENA'),
          sucursal: 'Centro',
          horaInicio: '20:00',
          horaFin: '00:00',
        },
        {
          fecha: '2026-11-05',
          franja: ref('ALMUERZO'),
          sucursal: 'Centro',
          horaInicio: '12:00',
          horaFin: '16:00',
        },
      ]);
    });

    it('no devuelve turnos de otro empleado ni de otro restaurante', async () => {
      const ana = await empleado(e.restauranteId, [e.sucursalId], 'Ana');
      const beto = await empleado(e.restauranteId, [e.sucursalId], 'Beto');
      await planificacionCon(e.sucursalId, '2026-11-02', 'CONFIRMADA', [
        { empleadoId: beto, fecha: '2026-11-05', franja: 'CENA' },
      ]);
      expect(await planificacionRepository.turnosDe(e.restauranteId, ana, '2026-11-04')).toEqual(
        [],
      );
      const ajeno = await prisma.restaurante.create({
        data: { nombre: 'Ajeno', cuit: `30-${Date.now()}-8` },
      });
      expect(await planificacionRepository.turnosDe(ajeno.id, beto, '2026-11-04')).toEqual([]);
    });
  });

  describe('criterio de control: sin faltantes no hay alertas', () => {
    it('con stock, mesas y plantel suficientes, el asistente planifica sin alertas', async () => {
      await prisma.configuracionApertura.create({
        data: { sucursalId: e.sucursalId, cubiertosPorMozo: 20, platosPorCocineroHora: 12 },
      });
      for (let i = 0; i < 8; i++) {
        await empleado(e.restauranteId, [e.sucursalId], `Mozo${i}`, 'MOZO');
        await empleado(e.restauranteId, [e.sucursalId], `Cocinero${i}`, 'COCINERO');
      }
      // Stock de sobra para toda la semana.
      await prisma.existencia.updateMany({
        where: { sucursalId: e.sucursalId },
        data: { cantidadActual: 1_000_000 },
      });
      await cargarHistorial12Semanas();

      const servicio = createAperturaService(aperturaRepository, planificacionRepository);
      const res = await servicio.obtenerAsistente(tenant, AHORA);
      expect(res.planificacion).not.toBeNull();
      expect(res.planificacion!.turnos.length).toBeGreaterThan(0);
      expect(res.planificacion!.alertas).toEqual([]);
    }, 120_000);
  });
});
