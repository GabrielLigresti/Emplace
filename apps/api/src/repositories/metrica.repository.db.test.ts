import { prisma } from '../lib/prisma';
import { crearEscenario, limpiarBase, type Escenario } from '../test/db-setup';
import { createMetricaService, type ContextoMetricas } from '../services/metrica/metrica.service';
import { aperturaRepository } from './apertura.repository';
import { metricaRepository } from './metrica.repository';

afterAll(() => prisma.$disconnect());

// Miércoles: la semana siguiente arranca el lunes 2026-11-09.
const AHORA = new Date('2026-11-04T15:00:00Z');
const PERIODO = { desde: '2026-10-01', hasta: '2026-10-07' }; // 7 días
const hora = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);
const servicio = createMetricaService(metricaRepository, aperturaRepository);

describe('métricas (CU-19)', () => {
  let e: Escenario;
  let ctx: ContextoMetricas;
  let numeroPedido: number;

  beforeEach(async () => {
    await limpiarBase();
    e = await crearEscenario();
    numeroPedido = 0;
    ctx = {
      restauranteId: e.restauranteId,
      permisos: ['metrica.ver'],
      sucursales: [{ id: e.sucursalId, nombre: 'Centro' }],
    };
  });

  const consultar = (c: ContextoMetricas = ctx, sucursalId?: string) =>
    servicio.consultar(c, { ...PERIODO, sucursalId }, AHORA);

  async function pago(monto: number, fecha: string, estado: 'APROBADO' | 'PENDIENTE' = 'APROBADO') {
    await prisma.pago.create({
      data: {
        cuentaMesaId: e.cuentaMesaId,
        comensalId: e.comensalId,
        monto,
        estado,
        fecha: new Date(fecha),
        metodo: estado === 'APROBADO' ? 'BILLETERA_VIRTUAL' : null,
      },
    });
  }

  async function pedido(
    lineas: { itemMenuId: string; cantidad: number; precioUnitario: number }[],
    estado: 'ENTREGADO' | 'CONFIRMADO' = 'ENTREGADO',
    creadoEn = '2026-10-02T15:00:00Z',
    escenario: Escenario = e,
  ) {
    await prisma.pedido.create({
      data: {
        cuentaMesaId: escenario.cuentaMesaId,
        sucursalId: escenario.sucursalId,
        numero: ++numeroPedido,
        estado,
        creadoEn: new Date(creadoEn),
        lineas: { create: lineas },
      },
    });
  }

  async function merma(
    motivo: 'VENCIMIENTO' | 'DETERIORO',
    cantidad: number,
    costoUnitario: number,
    fecha = '2026-10-02T15:00:00Z',
    escenario: Escenario = e,
    tipo: 'MERMA' | 'INGRESO' = 'MERMA',
  ) {
    const existencia = await prisma.existencia.findFirstOrThrow({
      where: { sucursalId: escenario.sucursalId, componenteId: escenario.harinaId },
    });
    await prisma.movimientoStock.create({
      data: {
        existenciaId: existencia.id,
        tipo,
        // Como el stock real: una merma resta, así que se guarda con signo negativo.
        cantidad: tipo === 'MERMA' ? -cantidad : cantidad,
        costoUnitario,
        fecha: new Date(fecha),
        motivoMerma: tipo === 'MERMA' ? motivo : null,
      },
    });
  }

  async function reservaFinalizada(
    sucursalId: string,
    inicio: string,
    personas: number,
    estado: 'FINALIZADA' | 'CANCELADA' = 'FINALIZADA',
    cuenta?: 'CERRADA',
  ) {
    const mesa = await prisma.mesa.findFirstOrThrow({ where: { sucursalId } });
    await prisma.reserva.create({
      data: {
        sucursalId,
        mesaId: mesa.id,
        comensalId: e.comensalId,
        inicio: new Date(inicio),
        cantidadPersonas: personas,
        modoAsignacion: 'MANUAL',
        estado,
        ...(cuenta && { cuentaMesa: { create: { estado: cuenta } } }),
      },
    });
  }

  async function sucursalNueva(nombre: string, conMesa = true) {
    const s = await prisma.sucursal.create({
      data: {
        restauranteId: e.restauranteId,
        nombre,
        direccion: 'Otra 1',
        barrio: 'SAN_NICOLAS',
        toleranciaNoShowMin: 15,
        franjasServicio: {
          create: {
            nombre: 'Almuerzo',
            horaInicio: hora('12:00'),
            horaFin: hora('16:00'),
            orden: 0,
          },
        },
      },
      include: { franjasServicio: true },
    });
    if (conMesa) {
      await prisma.mesa.create({
        data: { sucursalId: s.id, numero: 1, capacidad: 4, posX: 1, posY: 1 },
      });
    }
    return s;
  }

  describe('ventas', () => {
    it('cuenta solo pagos APROBADO dentro del período, por día de Argentina', async () => {
      await pago(1000, '2026-10-02T15:00:00Z');
      await pago(500.5, '2026-10-02T20:00:00Z');
      await pago(250, '2026-10-03T12:00:00Z');
      await pago(999, '2026-10-02T15:00:00Z', 'PENDIENTE');
      await pago(4000, '2026-10-20T15:00:00Z');
      // 02:00 UTC del día 8 todavía es el día 7 en Argentina.
      await pago(100, '2026-10-08T02:00:00Z');
      const { ventas, resumen } = await consultar();
      expect(resumen.actual.ventas).toBe(1850.5);
      expect(ventas.porDia).toEqual([
        { fecha: '2026-10-02', monto: 1500.5 },
        { fecha: '2026-10-03', monto: 250 },
        { fecha: '2026-10-07', monto: 100 },
      ]);
    });
  });

  describe('día operativo', () => {
    it('un pago antes de las 6:00 del día siguiente a hasta entra; antes de las 6:00 de desde no', async () => {
      // hasta = 7: las 05:30 del 8 (08:30 UTC) todavía es el día 7.
      await pago(100, '2026-10-08T08:30:00Z');
      // Las 06:00 del 8 ya es otro día.
      await pago(7000, '2026-10-08T09:00:00Z');
      // desde = 1: las 05:30 del 1 es del 30 de septiembre.
      await pago(9000, '2026-10-01T08:30:00Z');
      // Las 06:00 del 1 entra.
      await pago(10, '2026-10-01T09:00:00Z');
      const { ventas } = await consultar();
      expect(ventas.porDia).toEqual([
        { fecha: '2026-10-01', monto: 10 },
        { fecha: '2026-10-07', monto: 100 },
      ]);
    });

    it('las ventas de platos usan el mismo rango', async () => {
      const lineas = [{ itemMenuId: e.pizzaId, cantidad: 1, precioUnitario: 10 }];
      await pedido(lineas, 'ENTREGADO', '2026-10-08T08:30:00Z');
      await pedido(lineas, 'ENTREGADO', '2026-10-08T09:00:00Z');
      await pedido(lineas, 'ENTREGADO', '2026-10-01T08:30:00Z');
      const { platos } = await consultar();
      expect(platos.reduce((n, p) => n + p.unidades, 0)).toBe(1);
    });
  });

  describe('platos y margen', () => {
    it('cuenta solo pedidos ENTREGADO, calcula el margen y deja los platos sin costo al final', async () => {
      const harina = await prisma.componenteInventario.findFirstOrThrow({
        where: { id: e.harinaId },
      });
      const categoria = await prisma.categoria.findFirstOrThrow({
        where: { restauranteId: e.restauranteId },
      });
      // Rendimiento 4: 400 g de harina a $2 el gramo son $800 en total, $200 por porción.
      const tarta = await prisma.itemMenu.create({
        data: {
          restauranteId: e.restauranteId,
          categoriaId: categoria.id,
          nombre: 'Tarta',
          precio: 500,
          receta: {
            create: {
              rendimiento: 4,
              lineas: { create: [{ componenteId: harina.id, cantidad: 400, unidad: 'GRAMO' }] },
            },
          },
        },
      });
      // Reventa: el costo vigente del insumo es el costo por unidad.
      const gaseosaInsumo = await prisma.componenteInventario.create({
        data: {
          restauranteId: e.restauranteId,
          tipo: 'INSUMO',
          nombre: 'Gaseosa',
          unidadBase: 'UNIDAD',
          costoCompraVigente: 80,
        },
      });
      const gaseosa = await prisma.itemMenu.create({
        data: {
          restauranteId: e.restauranteId,
          categoriaId: categoria.id,
          nombre: 'Gaseosa',
          precio: 150,
          insumoId: gaseosaInsumo.id,
        },
      });
      await pedido([
        { itemMenuId: e.pizzaId, cantidad: 2, precioUnitario: 1000 },
        { itemMenuId: e.pizzaId, cantidad: 1, precioUnitario: 1200 },
        { itemMenuId: tarta.id, cantidad: 4, precioUnitario: 500 },
        { itemMenuId: e.aguaId, cantidad: 2, precioUnitario: 300 },
        { itemMenuId: gaseosa.id, cantidad: 5, precioUnitario: 150 },
      ]);
      // No cuentan: pedido sin entregar y pedido fuera del período.
      await pedido([{ itemMenuId: e.pizzaId, cantidad: 50, precioUnitario: 1000 }], 'CONFIRMADO');
      await pedido(
        [{ itemMenuId: e.pizzaId, cantidad: 50, precioUnitario: 1000 }],
        'ENTREGADO',
        '2026-10-20T15:00:00Z',
      );

      const m = await consultar();
      // Pizza: masa a $1 el gramo × 100 g = $100 (el queso no tiene costo cargado).
      // Ordenados por unidades; el margen total y el recuento de platos sin costo van al resumen.
      expect(m.platos).toEqual([
        {
          itemMenuId: gaseosa.id,
          nombre: 'Gaseosa',
          categoria: { id: categoria.id, nombre: categoria.nombre },
          unidades: 5,
          precioPromedio: 150,
          costo: 80,
          margenUnitario: 70,
          margenTotal: 350,
        },
        {
          itemMenuId: tarta.id,
          nombre: 'Tarta',
          categoria: { id: categoria.id, nombre: categoria.nombre },
          unidades: 4,
          precioPromedio: 500,
          costo: 200,
          margenUnitario: 300,
          margenTotal: 1200,
        },
        {
          itemMenuId: e.pizzaId,
          nombre: 'Pizza',
          categoria: { id: categoria.id, nombre: categoria.nombre },
          unidades: 3,
          precioPromedio: 1066.67,
          costo: 100,
          margenUnitario: 966.67,
          margenTotal: 2900,
        },
        {
          itemMenuId: e.aguaId,
          nombre: 'Agua',
          categoria: { id: categoria.id, nombre: categoria.nombre },
          unidades: 2,
          precioPromedio: 300,
          costo: null,
          margenUnitario: null,
          margenTotal: null,
        },
      ]);
      expect(m.resumen.actual.margen).toBe(4450);
      expect(m.resumen.actual.platosSinCosto).toBe(1);
    });

    // El `groupBy` ya filtra por `itemMenu.restauranteId`, así que un plato ajeno nunca llega al
    // `findMany` de categorías: ese filtro es defensa en profundidad y no se puede ejercitar con
    // datos reales. Acá se prueba lo observable: categoría propia y nada del otro restaurante.
    it('cada plato trae su categoría y no aparecen las ventas de otro restaurante', async () => {
      await new Promise((r) => setTimeout(r, 5)); // el CUIT del escenario sale de Date.now()
      const otro = await crearEscenario();
      const bebidas = await prisma.categoria.create({
        data: { restauranteId: e.restauranteId, nombre: 'Bebidas' },
      });
      await prisma.itemMenu.update({ where: { id: e.aguaId }, data: { categoriaId: bebidas.id } });
      await pedido([
        { itemMenuId: e.pizzaId, cantidad: 2, precioUnitario: 1000 },
        { itemMenuId: e.aguaId, cantidad: 1, precioUnitario: 300 },
      ]);
      await pedido(
        [{ itemMenuId: otro.pizzaId, cantidad: 9, precioUnitario: 1000 }],
        'ENTREGADO',
        undefined,
        otro,
      );
      const { platos } = await consultar();
      expect(platos.map((p) => [p.nombre, p.categoria?.nombre])).toEqual([
        ['Pizza', 'Principales'],
        ['Agua', 'Bebidas'],
      ]);
      expect(platos[1]?.categoria?.id).toBe(bebidas.id);
    });

    it('un plato de reventa sin costo cargado queda sin dato', async () => {
      const categoria = await prisma.categoria.findFirstOrThrow({
        where: { restauranteId: e.restauranteId },
      });
      const insumo = await prisma.componenteInventario.create({
        data: {
          restauranteId: e.restauranteId,
          tipo: 'INSUMO',
          nombre: 'Alfajor',
          unidadBase: 'UNIDAD',
        },
      });
      const alfajor = await prisma.itemMenu.create({
        data: {
          restauranteId: e.restauranteId,
          categoriaId: categoria.id,
          nombre: 'Alfajor',
          precio: 200,
          insumoId: insumo.id,
        },
      });
      await pedido([{ itemMenuId: alfajor.id, cantidad: 3, precioUnitario: 200 }]);
      const { platos } = await consultar();
      expect(platos[0]).toMatchObject({
        costo: null,
        margenUnitario: null,
        margenTotal: null,
      });
    });

    it('devuelve todos los platos vendidos, de más a menos unidades', async () => {
      const categoria = await prisma.categoria.findFirstOrThrow({
        where: { restauranteId: e.restauranteId },
      });
      const lineas = [];
      for (let k = 1; k <= 12; k++) {
        const item = await prisma.itemMenu.create({
          data: {
            restauranteId: e.restauranteId,
            categoriaId: categoria.id,
            nombre: `Plato ${k}`,
            precio: 100,
          },
        });
        lineas.push({ itemMenuId: item.id, cantidad: k, precioUnitario: 100 });
      }
      await pedido(lineas);
      const { platos } = await consultar();
      expect(platos).toHaveLength(12);
      expect(platos[0]).toMatchObject({ nombre: 'Plato 12', unidades: 12 });
      expect(platos[11]).toMatchObject({ nombre: 'Plato 1', unidades: 1 });
    });
  });

  describe('merma', () => {
    it('valora cantidad × costo por motivo y no cuenta otros movimientos', async () => {
      await merma('VENCIMIENTO', 10, 2);
      await merma('VENCIMIENTO', 5, 2.5);
      await merma('DETERIORO', 1, 4);
      await merma('DETERIORO', 100, 4, '2026-10-02T15:00:00Z', e, 'INGRESO');
      await merma('DETERIORO', 100, 4, '2026-10-20T15:00:00Z');
      const { merma: m, resumen } = await consultar();
      expect(resumen.actual.merma).toBe(36.5);
      expect(m).toEqual({
        porMotivo: [
          { motivo: 'VENCIMIENTO', valor: 32.5 },
          { motivo: 'DETERIORO', valor: 4 },
        ],
      });
    });
  });

  describe('ocupación', () => {
    beforeEach(async () => {
      await prisma.mesa.createMany({
        data: [
          { sucursalId: e.sucursalId, numero: 5, capacidad: 2, posX: 1, posY: 1 },
          { sucursalId: e.sucursalId, numero: 6, capacidad: 10, posX: 1, posY: 1, activa: false },
        ],
      });
      // La cena del escenario cierra a las 00:00; acá termina a la 01:00 (cruza la medianoche).
      await prisma.franjaServicio.update({
        where: { id: e.franjaCenaId },
        data: { horaFin: hora('01:00') },
      });
    });

    it('divide los cubiertos de reservas FINALIZADA por la capacidad de los días del período', async () => {
      const s = e.sucursalId;
      await reservaFinalizada(s, '2026-10-02T15:00:00Z', 4); // almuerzo 12:00
      await reservaFinalizada(s, '2026-10-03T16:00:00Z', 6); // almuerzo 13:00
      await reservaFinalizada(s, '2026-10-04T01:00:00Z', 6); // cena 22:00 del 3
      await reservaFinalizada(s, '2026-10-04T03:00:00Z', 2); // 00:00: la cena cruza la medianoche, es del servicio del 3
      await reservaFinalizada(s, '2026-10-01T03:00:00Z', 9); // 00:00 del 1: servicio del 30/9, fuera del período
      await reservaFinalizada(s, '2026-10-03T15:00:00Z', 9, 'CANCELADA');
      await reservaFinalizada(s, '2026-10-10T15:00:00Z', 9);
      // Mesas activas 4 + 2: almuerzo de 4 h = 24 por día (168 en 7 días); cena de 5 h = 30 por día (210).
      const { resumen } = await consultar();
      expect(resumen.actual.ocupacion).toEqual({
        porcentaje: 4.8, // 18 / 378
        porFranja: [
          { franja: { id: e.franjaAlmuerzoId, nombre: 'Almuerzo', orden: 0 }, porcentaje: 6 }, // 10 / 168
          { franja: { id: e.franjaCenaId, nombre: 'Cena', orden: 1 }, porcentaje: 3.8 }, // 8 / 210
        ],
      });
    });

    it('sin mesas activas la capacidad es 0 y la ocupación es null', async () => {
      const sinMesas = await sucursalNueva('Sin mesas', false);
      await reservaFinalizada(e.sucursalId, '2026-10-02T15:00:00Z', 4);
      const m = await consultar({ ...ctx, sucursales: [{ id: sinMesas.id, nombre: 'Sin mesas' }] });
      expect(m.resumen.actual.ocupacion).toEqual({
        porcentaje: null,
        porFranja: [
          {
            franja: { id: sinMesas.franjasServicio[0]!.id, nombre: 'Almuerzo', orden: 0 },
            porcentaje: null,
          },
        ],
      });
    });
  });

  describe('proyección de ingresos', () => {
    it('suma las sucursales con historial suficiente y excluye a las que no llegan al mínimo', async () => {
      const palermo = await sucursalNueva('Palermo');
      const belgrano = await sucursalNueva('Belgrano');
      for (const id of [e.sucursalId, palermo.id, belgrano.id]) {
        await prisma.configuracionApertura.create({
          data: {
            sucursalId: id,
            semanasHistoricoMinimo: id === e.sucursalId ? 8 : 2,
            cubiertosPorMozo: 20,
            platosPorCocineroHora: 12,
          },
        });
      }
      // Centro: 4 semanas de 8 (no llega). Palermo y Belgrano: más de 2.
      await reservaFinalizada(e.sucursalId, '2026-10-02T15:00:00Z', 4, 'FINALIZADA', 'CERRADA');
      await reservaFinalizada(palermo.id, '2026-09-01T15:00:00Z', 4, 'FINALIZADA', 'CERRADA');
      await reservaFinalizada(belgrano.id, '2026-09-01T15:00:00Z', 4, 'FINALIZADA', 'CERRADA');
      const fila = (sucursalId: string, franjaId: string, fecha: string, ingreso: number) => ({
        sucursalId,
        fechaServicio: new Date(`${fecha}T00:00:00Z`),
        franjaId,
        cubiertosEstimados: 10,
        limiteInferior: 8,
        limiteSuperior: 12,
        ingresoEstimado: ingreso,
        errorMape: 10,
        metodo: 'NAIVE_ESTACIONAL' as const,
      });
      await prisma.pronostico.createMany({
        data: [
          fila(palermo.id, palermo.franjasServicio[0]!.id, '2026-11-09', 1000.1),
          fila(palermo.id, palermo.franjasServicio[0]!.id, '2026-11-10', 2000.2),
          fila(e.sucursalId, e.franjaAlmuerzoId, '2026-11-09', 9999),
          // Fuera de la semana siguiente: no suma.
          fila(palermo.id, palermo.franjasServicio[0]!.id, '2026-11-16', 5000),
        ],
      });
      const { proyeccion, alcance } = await consultar({
        ...ctx,
        sucursales: [
          { id: e.sucursalId, nombre: 'Centro' },
          { id: palermo.id, nombre: 'Palermo' },
          { id: belgrano.id, nombre: 'Belgrano' },
        ],
      });
      expect(alcance.etiquetaTotal).toBe('Mis sucursales');
      expect(proyeccion).toEqual({
        total: 3000.3,
        semanaDesde: '2026-11-09',
        excluidas: [{ sucursal: 'Centro', semanas: 4, minimo: 8 }],
        sinPronostico: ['Belgrano'],
      });
    });
  });

  describe('días de cierre', () => {
    it('devuelve los de cada sucursal pedida y nada de otro restaurante', async () => {
      await new Promise((r) => setTimeout(r, 5)); // el CUIT del escenario sale de Date.now()
      const otro = await crearEscenario();
      await prisma.sucursal.update({
        where: { id: e.sucursalId },
        data: { diasCierre: ['LUNES', 'MARTES'] },
      });
      const palermo = await sucursalNueva('Palermo');
      expect(
        await metricaRepository.diasCierreDe(e.restauranteId, [e.sucursalId, palermo.id]),
      ).toEqual(
        expect.arrayContaining([
          { sucursalId: e.sucursalId, diasCierre: ['LUNES', 'MARTES'] },
          { sucursalId: palermo.id, diasCierre: [] },
        ]),
      );
      expect(await metricaRepository.diasCierreDe(e.restauranteId, [otro.sucursalId])).toEqual([]);
    });
  });

  describe('período sin datos y aislamiento', () => {
    it('una sucursal sin movimientos devuelve ceros y listas vacías', async () => {
      // Sin servicios activos no hay capacidad contra la cual medir.
      await prisma.franjaServicio.updateMany({
        where: { sucursalId: e.sucursalId },
        data: { activa: false },
      });
      const m = await consultar();
      expect(m.ventas).toEqual({ porDia: [], porDiaAnterior: [] });
      expect(m.platos).toEqual([]);
      expect(m.merma).toEqual({ porMotivo: [] });
      expect(m.resumen.actual.ocupacion).toEqual({ porcentaje: null, porFranja: [] });
      expect(m.proyeccion.total).toBe(0);
    });

    it('otro restaurante y una sucursal fuera del alcance no aportan datos', async () => {
      await new Promise((r) => setTimeout(r, 5)); // el CUIT del escenario sale de Date.now()
      const otro = await crearEscenario();
      // Datos del otro restaurante.
      await prisma.pago.create({
        data: {
          cuentaMesaId: otro.cuentaMesaId,
          comensalId: otro.comensalId,
          monto: 777,
          estado: 'APROBADO',
          fecha: new Date('2026-10-02T15:00:00Z'),
        },
      });
      await pedido(
        [{ itemMenuId: otro.pizzaId, cantidad: 9, precioUnitario: 1000 }],
        'ENTREGADO',
        undefined,
        otro,
      );
      await merma('VENCIMIENTO', 10, 2, undefined, otro);
      // Una sucursal del mismo restaurante, fuera del alcance de quien consulta.
      const palermo = await sucursalNueva('Palermo');
      const mesa = await prisma.mesa.findFirstOrThrow({ where: { sucursalId: palermo.id } });
      const cuenta = await prisma.reserva.create({
        data: {
          sucursalId: palermo.id,
          mesaId: mesa.id,
          comensalId: e.comensalId,
          inicio: new Date('2026-10-02T15:00:00Z'),
          cantidadPersonas: 4,
          modoAsignacion: 'MANUAL',
          estado: 'FINALIZADA',
          cuentaMesa: { create: {} },
        },
        include: { cuentaMesa: true },
      });
      await prisma.pago.create({
        data: {
          cuentaMesaId: cuenta.cuentaMesa!.id,
          comensalId: e.comensalId,
          monto: 555,
          estado: 'APROBADO',
          fecha: new Date('2026-10-02T15:00:00Z'),
        },
      });

      const m = await consultar();
      expect(m.resumen.actual.ventas).toBe(0);
      expect(m.platos).toEqual([]);
      expect(m.resumen.actual.merma).toBe(0);

      // Pedir la sucursal ajena o la de otro restaurante responde 403.
      for (const id of [palermo.id, otro.sucursalId]) {
        await expect(consultar(ctx, id)).rejects.toMatchObject({ status: 403 });
      }

      // Aunque el servicio fallara, el repositorio también filtra por restaurante.
      const { desde, hasta } = PERIODO;
      expect(
        await metricaRepository.pagosAprobados(e.restauranteId, [otro.sucursalId], desde, hasta),
      ).toEqual([]);
      expect(
        await metricaRepository.lineasEntregadas(e.restauranteId, [otro.sucursalId], desde, hasta),
      ).toEqual([]);
      expect(
        await metricaRepository.mermaPorMotivo(e.restauranteId, [otro.sucursalId], desde, hasta),
      ).toEqual([]);
      expect(
        await metricaRepository.datosDeOcupacion(e.restauranteId, [otro.sucursalId], desde, hasta),
      ).toEqual([]);
    });
  });
});
