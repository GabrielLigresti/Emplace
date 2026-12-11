import type { EstadoReserva } from '@pgim/shared';
import { prisma } from '../lib/prisma';
import { crearEscenario, limpiarBase, type Escenario } from '../test/db-setup';
import { aperturaRepository } from './apertura.repository';

afterAll(() => prisma.$disconnect());

const DIA = 86_400_000;
const AHORA = new Date('2026-11-04T15:00:00Z');
const hora = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);
const hace = (dias: number) => new Date(AHORA.getTime() - dias * DIA);
const dentro = (dias: number) => new Date(AHORA.getTime() + dias * DIA);

describe('apertura: contexto del pronóstico', () => {
  let e: Escenario;

  beforeEach(async () => {
    await limpiarBase();
    e = await crearEscenario();
    // La reserva del escenario es de "hoy": se quita para que no cuente.
    await prisma.cuentaMesa.deleteMany();
    await prisma.reserva.deleteMany();
  });

  const mesaDe = (sucursalId: string) => prisma.mesa.findFirstOrThrow({ where: { sucursalId } });

  async function reservar(
    sucursalId: string,
    comensalId: string,
    inicio: Date,
    opciones: {
      estado?: EstadoReserva;
      personas?: number;
      creadaEn?: Date | null;
      cuenta?: 'CERRADA' | 'ABIERTA';
      pedidos?: ('ENTREGADO' | 'CANCELADO')[];
    } = {},
  ) {
    const mesa = await mesaDe(sucursalId);
    const r = await prisma.reserva.create({
      data: {
        sucursalId,
        mesaId: mesa.id,
        comensalId,
        inicio,
        cantidadPersonas: opciones.personas ?? 2,
        modoAsignacion: 'MANUAL',
        estado: opciones.estado ?? 'FINALIZADA',
        creadaEn: opciones.creadaEn,
        cuentaMesa: opciones.cuenta ? { create: { estado: opciones.cuenta } } : undefined,
      },
      include: { cuentaMesa: true },
    });
    for (const estado of opciones.pedidos ?? []) {
      await prisma.pedido.create({
        data: {
          cuentaMesaId: r.cuentaMesa!.id,
          sucursalId,
          numero: Math.floor(Math.random() * 1e9),
          estado,
          lineas: { create: [{ itemMenuId: e.pizzaId, cantidad: 2, precioUnitario: 1000 }] },
        },
      });
    }
    return r;
  }

  // Una sucursal más del mismo restaurante (o de otro), con servicios y una mesa.
  async function sucursalNueva(restauranteId: string, nombre: string) {
    const s = await prisma.sucursal.create({
      data: {
        restauranteId,
        nombre,
        direccion: 'Calle 1',
        barrio: 'SAN_NICOLAS',
        toleranciaNoShowMin: 15,
        franjasServicio: {
          create: [{ nombre: 'Cena', horaInicio: hora('20:00'), horaFin: hora('00:00'), orden: 0 }],
        },
        mesas: { create: [{ numero: 1, capacidad: 6, posX: 1, posY: 1 }] },
      },
    });
    return s.id;
  }

  // Cenas semanales (a las 21:00 locales) desde hace `semanas` semanas.
  async function historialSemanal(sucursalId: string, semanas: number, personas: number) {
    for (let i = 1; i <= semanas; i++) {
      await reservar(sucursalId, e.comensalId, new Date(hace(i * 7).getTime() + 9 * 3_600_000), {
        personas,
      });
    }
  }

  it('lee de 26 semanas atrás a 14 días adelante, en todos los estados', async () => {
    const estados: EstadoReserva[] = ['PENDIENTE', 'ACTIVA', 'FINALIZADA', 'CANCELADA', 'VENCIDA'];
    // La base no admite dos vigentes en la misma mesa y hora: cada estado, una hora distinta.
    for (const [i, estado] of estados.entries()) {
      await reservar(e.sucursalId, e.comensalId, new Date(hace(10).getTime() + i * 3_600_000), {
        estado,
      });
    }
    await reservar(e.sucursalId, e.comensalId, hace(26 * 7 + 1), { personas: 7 }); // afuera
    await reservar(e.sucursalId, e.comensalId, hace(26 * 7 - 1), { personas: 3 }); // adentro
    await reservar(e.sucursalId, e.comensalId, dentro(13), { personas: 4 }); // adentro
    await reservar(e.sucursalId, e.comensalId, dentro(15), { personas: 5 }); // afuera

    const c = await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA);

    expect(c.reservas.map((r) => r.estado).sort()).toEqual(
      [...estados, 'FINALIZADA', 'FINALIZADA'].sort(),
    );
    expect(c.reservas.map((r) => r.cantidadPersonas).sort()).toEqual([2, 2, 2, 2, 2, 3, 4]);
    expect(c.reservasRestaurante).toHaveLength(7);
    expect(c.reservasRestaurante.every((r) => r.lineas.length === 0)).toBe(true);
  });

  it('las líneas salen solo de pedidos entregados de cuentas cerradas', async () => {
    await reservar(e.sucursalId, e.comensalId, hace(10), {
      cuenta: 'CERRADA',
      pedidos: ['ENTREGADO', 'CANCELADO'],
      personas: 4,
    });
    await reservar(e.sucursalId, e.comensalId, hace(9), {
      cuenta: 'ABIERTA',
      pedidos: ['ENTREGADO'],
      personas: 5,
    });
    await reservar(e.sucursalId, e.comensalId, hace(8), { personas: 6 });

    const c = await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA);
    const porPersonas = new Map(c.reservas.map((r) => [r.cantidadPersonas, r.lineas]));

    expect(porPersonas.get(4)).toEqual([{ itemMenuId: e.pizzaId, cantidad: 2 }]);
    expect(porPersonas.get(5)).toEqual([]);
    expect(porPersonas.get(6)).toEqual([]);
  });

  it('devuelve servicios, días de cierre, mesas activas y carta del menú activo', async () => {
    await prisma.sucursal.update({
      where: { id: e.sucursalId },
      data: { diasCierre: ['LUNES', 'MARTES'] },
    });
    await prisma.mesa.create({
      data: { sucursalId: e.sucursalId, numero: 9, capacidad: 8, posX: 1, posY: 1, activa: false },
    });
    await prisma.franjaServicio.update({
      where: { id: e.franjaAlmuerzoId },
      data: { activa: false },
    });
    await prisma.itemMenu.update({ where: { id: e.aguaId }, data: { activo: false } });
    await prisma.categoria.updateMany({
      where: { restauranteId: e.restauranteId },
      data: { requiereReceta: true },
    });

    const c = await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA);

    expect(c.diasCierre).toEqual(['LUNES', 'MARTES']);
    expect(c.capacidadMesas).toEqual([4]);
    expect(c.horarios).toEqual([
      { id: e.franjaCenaId, nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' },
    ]);
    expect(c.items).toEqual([{ id: e.pizzaId, nombre: 'Pizza', precio: 1000, deCocina: true }]);
  });

  describe('hermana', () => {
    it('es la otra sucursal con más semanas de historial, si tiene 4 o más', async () => {
      const cuatro = await sucursalNueva(e.restauranteId, 'Norte');
      const ocho = await sucursalNueva(e.restauranteId, 'Sur');
      const dos = await sucursalNueva(e.restauranteId, 'Este');
      await historialSemanal(cuatro, 5, 4);
      await historialSemanal(ocho, 9, 8);
      await historialSemanal(dos, 2, 6);
      await historialSemanal(e.sucursalId, 12, 2); // la propia no cuenta

      const c = await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA);

      expect(c.hermana).not.toBeNull();
      expect(c.hermana!.reservas).toHaveLength(9);
      expect(new Set(c.hermana!.reservas.map((r) => r.cantidadPersonas))).toEqual(new Set([8]));
      expect(c.hermana!.horarios.map((h) => h.nombre)).toEqual(['Cena']);
    });

    it('si hay empate, gana la de menor id', async () => {
      const a = await sucursalNueva(e.restauranteId, 'Norte');
      const b = await sucursalNueva(e.restauranteId, 'Sur');
      await historialSemanal(a, 6, 3);
      await historialSemanal(b, 6, 5);
      const menor = [a, b].sort()[0]!;

      const c = await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA);

      expect(c.hermana!.reservas[0]!.cantidadPersonas).toBe(menor === a ? 3 : 5);
    });

    it('es null si ninguna otra llega a 4 semanas', async () => {
      const otra = await sucursalNueva(e.restauranteId, 'Norte');
      await historialSemanal(otra, 3, 4);

      const c = await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA);

      expect(c.hermana).toBeNull();
    });

    it('ignora a las sucursales dadas de baja', async () => {
      const otra = await sucursalNueva(e.restauranteId, 'Norte');
      await historialSemanal(otra, 8, 4);
      await prisma.sucursal.update({ where: { id: otra }, data: { activa: false } });

      const c = await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA);

      expect(c.hermana).toBeNull();
    });
  });

  describe('aislamiento entre restaurantes', () => {
    it('no trae reservas, hermana ni carta de otro restaurante', async () => {
      await new Promise((r) => setTimeout(r, 5)); // el CUIT del escenario sale de Date.now()
      const otro = await crearEscenario();
      // El otro restaurante tiene una sucursal con 8 semanas de historial: sería la
      // hermana si se filtrara, y su carta y sus mesas no son las de e.
      await prisma.cuentaMesa.deleteMany({ where: { reserva: { sucursalId: otro.sucursalId } } });
      await prisma.reserva.deleteMany({ where: { sucursalId: otro.sucursalId } });
      await historialSemanal(otro.sucursalId, 8, 9);
      await prisma.mesa.create({
        data: { sucursalId: otro.sucursalId, numero: 99, capacidad: 12, posX: 1, posY: 1 },
      });
      await reservar(otro.sucursalId, otro.comensalId, hace(3), { personas: 11 });
      await reservar(e.sucursalId, e.comensalId, hace(3), { personas: 2 });

      const c = await aperturaRepository.contextoPronostico(e.restauranteId, e.sucursalId, AHORA);

      expect(c.reservas.map((r) => r.cantidadPersonas)).toEqual([2]);
      expect(c.reservasRestaurante.map((r) => r.cantidadPersonas)).toEqual([2]);
      expect(c.hermana).toBeNull();
      expect(c.items.map((i) => i.id).sort()).toEqual([e.pizzaId, e.aguaId].sort());
      expect(c.items.some((i) => i.id === otro.pizzaId)).toBe(false);
      expect(c.capacidadMesas).toEqual([4]);

      // Pedida con el restaurante equivocado, la sucursal de e no devuelve nada.
      const cruzado = await aperturaRepository.contextoPronostico(
        otro.restauranteId,
        e.sucursalId,
        AHORA,
      );
      expect(cruzado.reservas).toEqual([]);
      expect(cruzado.horarios).toEqual([]);
      expect(cruzado.items).toEqual([]);
      expect(cruzado.capacidadMesas).toEqual([]);
      expect(cruzado.reservasRestaurante.every((r) => r.cantidadPersonas !== 2)).toBe(true);
    });
  });

  describe('reservas nuevas', () => {
    const SEMANA = '2026-11-09'; // lunes
    const t = () => ({ restauranteId: e.restauranteId, sucursalId: e.sucursalId });
    const desde = new Date('2026-11-04T15:00:00Z');
    const despues = new Date('2026-11-05T12:00:00Z');

    it('cuenta las vigentes de la semana creadas después de la generación', async () => {
      const r = (inicio: string, opciones: Parameters<typeof reservar>[3]) =>
        reservar(e.sucursalId, e.comensalId, new Date(inicio), opciones);
      await r('2026-11-10T23:00:00Z', { estado: 'PENDIENTE', creadaEn: despues }); // sí
      await r('2026-11-12T23:00:00Z', { estado: 'ACTIVA', creadaEn: despues }); // sí
      await r('2026-11-12T23:00:00Z', { estado: 'CANCELADA', creadaEn: despues }); // cancelada
      await r('2026-11-12T22:00:00Z', { estado: 'PENDIENTE', creadaEn: new Date('2026-11-01') }); // anterior
      await r('2026-11-12T21:00:00Z', { estado: 'PENDIENTE', creadaEn: null }); // sin fecha de alta
      await r('2026-11-02T23:00:00Z', { estado: 'PENDIENTE', creadaEn: despues }); // otra semana
      // Domingo 23:00 local de la semana anterior (02:00 UTC del lunes): no entra.
      await r('2026-11-09T02:00:00Z', { estado: 'PENDIENTE', creadaEn: despues });
      // Lunes 00:00 local (03:00 UTC): entra.
      await r('2026-11-09T03:00:00Z', { estado: 'PENDIENTE', creadaEn: despues });
      // Domingo 23:00 local (02:00 UTC del lunes siguiente): entra.
      await r('2026-11-16T02:00:00Z', { estado: 'PENDIENTE', creadaEn: despues });
      // Lunes siguiente 00:00 local: ya es otra semana.
      await r('2026-11-16T03:00:00Z', { estado: 'PENDIENTE', creadaEn: despues });

      expect(await aperturaRepository.contarReservasNuevas(t(), SEMANA, desde)).toBe(4);
    });

    it('no cuenta las de otra sucursal ni de otro restaurante', async () => {
      const otra = await sucursalNueva(e.restauranteId, 'Norte');
      await reservar(otra, e.comensalId, new Date('2026-11-10T23:00:00Z'), {
        estado: 'PENDIENTE',
        creadaEn: despues,
      });
      await new Promise((r) => setTimeout(r, 5));
      const ajeno = await crearEscenario();
      await reservar(e.sucursalId, e.comensalId, new Date('2026-11-10T23:00:00Z'), {
        estado: 'PENDIENTE',
        creadaEn: despues,
      });

      expect(await aperturaRepository.contarReservasNuevas(t(), SEMANA, desde)).toBe(1);
      expect(
        await aperturaRepository.contarReservasNuevas(
          { restauranteId: ajeno.restauranteId, sucursalId: e.sucursalId },
          SEMANA,
          desde,
        ),
      ).toBe(0);
    });
  });
});

describe('apertura: configuración', () => {
  let e: Escenario;

  beforeEach(async () => {
    await limpiarBase();
    e = await crearEscenario();
  });

  it('lee y actualiza la configuración filtrando por restaurante', async () => {
    await prisma.configuracionApertura.create({
      data: { sucursalId: e.sucursalId, cubiertosPorMozo: 20, platosPorCocineroHora: 12 },
    });
    const nueva = { cubiertosPorMozo: 18.5, platosPorCocineroHora: 10 };
    expect(
      await aperturaRepository.actualizarConfiguracion(e.restauranteId, e.sucursalId, nueva),
    ).toEqual(nueva);
    await new Promise((r) => setTimeout(r, 5)); // el CUIT del escenario sale de Date.now()
    const otro = await crearEscenario();
    expect(
      await aperturaRepository.actualizarConfiguracion(otro.restauranteId, e.sucursalId, {
        ...nueva,
        cubiertosPorMozo: 30,
      }),
    ).toBeNull();
    expect(await aperturaRepository.obtenerConfiguracion(e.restauranteId, e.sucursalId)).toEqual(
      nueva,
    );
  });
});
