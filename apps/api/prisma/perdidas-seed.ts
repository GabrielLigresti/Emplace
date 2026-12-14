// Antes de volver a correr la seed de producción con --vaciar: lista lo que se cargó por la app
// después de la seed anterior en una sucursal, que es lo que se perdería. Solo lee.
//
// La seed genera ids UUID v4; lo que crea la app usa el default uuid(7), que lleva la hora de
// creación en los primeros 48 bits. Las primeras filas v7 de la base son las que la seed crea
// por servicios después de insertar (los modelos RA y las planificaciones en borrador), así que
// todo v7 posterior a esa hora más un margen es carga manual o de la operación real. Los
// pronósticos no sirven de ancla: se guardan con ids v4.
//
//   npm run db:perdidas-seed -w @pgim/api -- [--restaurante="Doble Medallón"] [--sucursal=Almagro]
//     [--desde=AAAA-MM-DDTHH:MM]
//
// --desde fija a mano el instante desde el que se cuenta (hora de Buenos Aires) en vez de
// deducirlo de los ids.
import { prisma } from '../src/lib/prisma';

const MARGEN_SEED_MS = 2 * 3_600_000;

function argumento(nombre: string): string | undefined {
  return process.argv
    .slice(2)
    .find((a) => a.startsWith(`--${nombre}=`))
    ?.slice(nombre.length + 3);
}

// Hora de creación de un uuid v7, o null si el id no es v7 (las filas de la seed).
function horaV7(id: string): number | null {
  if (id[14] !== '7') return null;
  return parseInt(id.replace(/-/g, '').slice(0, 12), 16);
}

const fechaBA = (ms: number): string =>
  new Date(ms - 3 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');

// Secciones sin nada que perder: se listan juntas al final.
const sinCambios: string[] = [];

function seccion(titulo: string, filas: string[], total = filas.length): void {
  if (total === 0) {
    sinCambios.push(titulo);
    return;
  }
  console.log(`\n${titulo}: ${total}`);
  for (const f of filas.slice(0, 15)) console.log(`  · ${f}`);
  if (filas.length > 15) console.log(`  · … y ${filas.length - 15} más`);
}

// La fila v7 más vieja entre las que crea la seed al final, con su origen para verificarla.
async function inicioDeLaSeed(): Promise<{ hora: number; origen: string }> {
  const modelos = await prisma.modeloRA.findMany({
    select: { id: true, itemMenu: { select: { nombre: true } } },
  });
  const planificaciones = await prisma.planificacionTurnos.findMany({
    select: {
      id: true,
      semanaDesde: true,
      sucursal: { select: { nombre: true, restaurante: { select: { nombre: true } } } },
    },
  });
  const candidatas = [
    ...modelos.map((m) => ({ id: m.id, origen: `modelo RA de «${m.itemMenu.nombre}»` })),
    ...planificaciones.map((p) => ({
      id: p.id,
      origen:
        `planificación de ${p.sucursal.restaurante.nombre} ${p.sucursal.nombre}, ` +
        `semana del ${p.semanaDesde.toISOString().slice(0, 10)}`,
    })),
  ]
    .map((c) => ({ hora: horaV7(c.id), origen: c.origen }))
    .filter((c): c is { hora: number; origen: string } => c.hora !== null)
    .sort((a, b) => a.hora - b.hora);
  if (candidatas.length === 0) {
    throw new Error('No hay modelos RA ni planificaciones con id v7: pasá --desde a mano.');
  }
  return candidatas[0]!;
}

async function main(): Promise<void> {
  const nombreRestaurante = argumento('restaurante') ?? 'Doble Medallón';
  const nombreSucursal = argumento('sucursal') ?? 'Almagro';
  const desdeArg = argumento('desde');

  const sucursal = await prisma.sucursal.findFirst({
    where: { nombre: nombreSucursal, restaurante: { nombre: nombreRestaurante } },
    select: { id: true, restauranteId: true },
  });
  if (!sucursal) throw new Error(`No existe la sucursal ${nombreRestaurante} ${nombreSucursal}.`);
  const S = sucursal.id;
  const R = sucursal.restauranteId;

  let desde: number;
  if (desdeArg) {
    desde = new Date(`${desdeArg}:00-03:00`).getTime();
    if (Number.isNaN(desde)) throw new Error('--desde tiene que ser AAAA-MM-DDTHH:MM.');
    console.log(`Cuenta desde ${fechaBA(desde)} (indicado a mano).`);
  } else {
    const inicio = await inicioDeLaSeed();
    desde = inicio.hora + MARGEN_SEED_MS;
    console.log(
      `La seed anterior terminó cerca de ${fechaBA(inicio.hora)} (hora de Buenos Aires), ` +
        `según el ${inicio.origen}.`,
    );
    console.log(`Cuenta lo creado después de ${fechaBA(desde)}.`);
  }
  console.log(`Sucursal: ${nombreRestaurante} ${nombreSucursal}`);

  const nuevo = (id: string): boolean => (horaV7(id) ?? 0) > desde;
  const cuando = (id: string): string => fechaBA(horaV7(id)!);
  const despues = (d: Date | null): boolean => d !== null && d.getTime() > desde;

  // ── Operación de la sucursal ──
  const reservas = await prisma.reserva.findMany({
    where: { sucursalId: S },
    select: {
      id: true,
      estado: true,
      inicio: true,
      cantidadPersonas: true,
      canceladaEn: true,
      mesa: { select: { numero: true } },
    },
  });
  const reservasNuevas = reservas.filter((r) => nuevo(r.id));
  seccion(
    'Reservas creadas por la app',
    reservasNuevas.map(
      (r) =>
        `${cuando(r.id)} · para ${fechaBA(r.inicio.getTime())} · ${r.cantidadPersonas} p. · mesa ${r.mesa?.numero ?? '-'} · ${r.estado}`,
    ),
  );
  const canceladasDeSeed = reservas.filter((r) => !nuevo(r.id) && despues(r.canceladaEn));
  seccion(
    'Reservas de la seed canceladas a mano',
    canceladasDeSeed.map((r) => `para ${fechaBA(r.inicio.getTime())} · ${r.estado}`),
  );

  const cuentas = await prisma.cuentaMesa.findMany({
    where: { reserva: { sucursalId: S } },
    select: { id: true, estado: true, abiertaEn: true },
  });
  seccion(
    'Cuentas de mesa abiertas por la app',
    cuentas.filter((c) => nuevo(c.id)).map((c) => `${cuando(c.id)} · ${c.estado}`),
  );

  const pedidos = await prisma.pedido.findMany({
    where: { sucursalId: S },
    select: { id: true, estado: true, _count: { select: { lineas: true } } },
  });
  seccion(
    'Pedidos',
    pedidos
      .filter((p) => nuevo(p.id))
      .map((p) => `${cuando(p.id)} · ${p._count.lineas} líneas · ${p.estado}`),
  );

  const pagos = await prisma.pago.findMany({
    where: { cuentaMesa: { reserva: { sucursalId: S } } },
    select: { id: true, estado: true, monto: true, referenciaExterna: true },
  });
  seccion(
    'Pagos (incluye los de Mercado Pago de prueba)',
    pagos
      .filter((p) => nuevo(p.id))
      .map(
        (p) =>
          `${cuando(p.id)} · $${p.monto.toString()} · ${p.estado}${p.referenciaExterna ? ' · MP ' + p.referenciaExterna : ''}`,
      ),
  );

  const comprobantes = await prisma.comprobante.findMany({
    where: { sucursalId: S },
    select: { id: true },
  });
  seccion(
    'Comprobantes',
    comprobantes.filter((c) => nuevo(c.id)).map((c) => cuando(c.id)),
  );

  // ── Stock y producción ──
  const movimientos = await prisma.movimientoStock.findMany({
    where: { existencia: { sucursalId: S }, lineaPedidoId: null },
    select: {
      id: true,
      cantidad: true,
      motivoMerma: true,
      tandaId: true,
      existencia: { select: { componente: { select: { nombre: true } } } },
    },
  });
  seccion(
    'Movimientos de stock manuales (ingresos, mermas, conteos y tandas)',
    movimientos
      .filter((m) => nuevo(m.id))
      .map(
        (m) =>
          `${cuando(m.id)} · ${m.existencia.componente.nombre} · ${m.cantidad.toString()}${m.motivoMerma ? ' · merma ' + m.motivoMerma : ''}${m.tandaId ? ' · tanda' : ''}`,
      ),
  );
  const tandas = await prisma.tandaProduccion.findMany({
    where: { sucursalId: S },
    select: { id: true },
  });
  seccion(
    'Tandas de producción',
    tandas.filter((t) => nuevo(t.id)).map((t) => cuando(t.id)),
  );

  // ── Personal ──
  const planificaciones = await prisma.planificacionTurnos.findMany({
    where: { sucursalId: S },
    select: { semanaDesde: true, estado: true, confirmadaEn: true },
  });
  seccion(
    'Planificaciones confirmadas a mano',
    planificaciones
      .filter((p) => despues(p.confirmadaEn))
      .map((p) => `semana del ${p.semanaDesde.toISOString().slice(0, 10)} · ${p.estado}`),
  );
  const turnos = await prisma.turno.findMany({
    where: { sucursalId: S },
    select: { id: true, fecha: true, empleado: { select: { nombreCompleto: true } } },
  });
  seccion(
    'Turnos asignados por la app',
    turnos
      .filter((t) => nuevo(t.id))
      .map(
        (t) =>
          `${cuando(t.id)} · ${t.fecha.toISOString().slice(0, 10)} · ${t.empleado.nombreCompleto}`,
      ),
  );
  const empleados = await prisma.empleado.findMany({
    where: { restauranteId: R },
    select: {
      usuarioId: true,
      nombreCompleto: true,
      usuario: { select: { email: true } },
      rol: { select: { nombre: true } },
      sucursales: { select: { sucursalId: true } },
    },
  });
  seccion(
    'Empleados dados de alta (del restaurante)',
    empleados
      .filter((e) => nuevo(e.usuarioId))
      .map(
        (e) =>
          `${cuando(e.usuarioId)} · ${e.nombreCompleto} · ${e.usuario.email} · ${e.rol.nombre}${e.sucursales.some((s) => s.sucursalId === S) ? ' · trabaja en esta sucursal' : ''}`,
      ),
  );

  // ── Carta y realidad aumentada (del restaurante) ──
  const items = await prisma.itemMenu.findMany({
    where: { restauranteId: R },
    select: { id: true, nombre: true },
  });
  seccion(
    'Platos creados',
    items.filter((i) => nuevo(i.id)).map((i) => `${cuando(i.id)} · ${i.nombre}`),
  );
  const categorias = await prisma.categoria.findMany({
    where: { restauranteId: R },
    select: { id: true, nombre: true },
  });
  seccion(
    'Categorías creadas',
    categorias.filter((c) => nuevo(c.id)).map((c) => `${cuando(c.id)} · ${c.nombre}`),
  );
  const componentes = await prisma.componenteInventario.findMany({
    where: { restauranteId: R },
    select: { id: true, nombre: true },
  });
  seccion(
    'Insumos o intermedios creados',
    componentes.filter((c) => nuevo(c.id)).map((c) => `${cuando(c.id)} · ${c.nombre}`),
  );
  const escaneos = await prisma.escaneoPlato.findMany({
    where: { restauranteId: R },
    select: {
      id: true,
      estado: true,
      creadoEn: true,
      actualizadoEn: true,
      itemMenu: { select: { nombre: true } },
    },
  });
  seccion(
    'Escaneos de platos para RA',
    escaneos
      .filter((e) => nuevo(e.id) || despues(e.actualizadoEn))
      .map((e) => `${fechaBA(e.actualizadoEn.getTime())} · ${e.itemMenu.nombre} · ${e.estado}`),
  );

  const modelosRa = await prisma.modeloRA.findMany({
    where: { itemMenu: { restauranteId: R } },
    select: { id: true, urlModelo: true, itemMenu: { select: { nombre: true } } },
  });
  seccion(
    'Modelos RA cargados por la app (la seed solo recrea los suyos)',
    modelosRa
      .filter((m) => nuevo(m.id))
      .map((m) => `${cuando(m.id)} · ${m.itemMenu.nombre} · ${m.urlModelo}`),
  );
  const menus = await prisma.menu.findMany({
    where: { restauranteId: R },
    select: { id: true, nombre: true },
  });
  seccion(
    'Menús creados',
    menus.filter((m) => nuevo(m.id)).map((m) => `${cuando(m.id)} · ${m.nombre}`),
  );

  // ── Configuración de la sucursal ──
  const franjas = await prisma.franjaServicio.findMany({
    where: { sucursalId: S },
    select: { id: true, nombre: true, activa: true },
  });
  seccion(
    'Franjas de servicio creadas',
    franjas
      .filter((f) => nuevo(f.id))
      .map((f) => `${cuando(f.id)} · ${f.nombre}${f.activa ? '' : ' · dada de baja'}`),
  );
  const roles = await prisma.rol.findMany({
    where: { restauranteId: R },
    select: { id: true, nombre: true },
  });
  seccion(
    'Roles creados (del restaurante)',
    roles.filter((r) => nuevo(r.id)).map((r) => `${cuando(r.id)} · ${r.nombre}`),
  );

  // ── Fidelización (del restaurante) ──
  const visitas = await prisma.visita.findMany({
    where: { cuentaFidelidad: { restauranteId: R } },
    select: { id: true },
  });
  const puntos = await prisma.movimientoPuntos.findMany({
    where: { cuentaFidelidad: { restauranteId: R } },
    select: { id: true },
  });
  const cuentasFidelidad = await prisma.cuentaFidelidad.findMany({
    where: { restauranteId: R },
    select: { id: true },
  });
  const grupos = await prisma.grupoBeneficios.findMany({
    where: { restauranteId: R },
    select: { id: true, nombre: true },
  });
  const beneficios = await prisma.beneficio.findMany({
    where: { restauranteId: R },
    select: { id: true, nombre: true, activo: true },
  });
  seccion('Beneficios y grupos de beneficios creados', [
    ...grupos.filter((g) => nuevo(g.id)).map((g) => `${cuando(g.id)} · grupo ${g.nombre}`),
    ...beneficios
      .filter((b) => nuevo(b.id))
      .map((b) => `${cuando(b.id)} · ${b.nombre}${b.activo ? '' : ' · inactivo'}`),
  ]);
  console.log(
    `\nFidelización: ${visitas.filter((v) => nuevo(v.id)).length} visitas, ` +
      `${puntos.filter((p) => nuevo(p.id)).length} movimientos de puntos y ` +
      `${cuentasFidelidad.filter((c) => nuevo(c.id)).length} cuentas nuevas`,
  );

  // ── Cuentas de usuario (de toda la base) ──
  const usuarios = await prisma.usuario.findMany({
    select: { id: true, email: true, tipo: true, googleId: true },
  });
  seccion(
    'Usuarios registrados después de la seed (toda la base)',
    usuarios
      .filter((u) => nuevo(u.id))
      .map((u) => `${cuando(u.id)} · ${u.email} · ${u.tipo}${u.googleId ? ' · Google' : ''}`),
  );

  const sucursalesNuevas = await prisma.sucursal.findMany({
    select: { id: true, nombre: true, restaurante: { select: { id: true, nombre: true } } },
  });
  seccion(
    'Restaurantes o sucursales dados de alta desde la app (toda la base)',
    sucursalesNuevas
      .filter((x) => nuevo(x.id) || nuevo(x.restaurante.id))
      .map((x) => `${x.restaurante.nombre} ${x.nombre}`),
  );
  const medios = await prisma.medioPagoGuardado.findMany({
    select: { id: true, ultimos4: true },
  });
  seccion(
    'Medios de pago guardados (toda la base)',
    medios.filter((m) => nuevo(m.id)).map((m) => `${cuando(m.id)} · terminada en ${m.ultimos4}`),
  );

  // ── Salón ──
  const mesas = await prisma.mesa.findMany({
    where: { sucursalId: S },
    orderBy: { numero: 'asc' },
    select: { id: true, numero: true, capacidad: true, posX: true, posY: true, activa: true },
  });
  seccion(
    'Mesas actuales (la seed nueva las reemplaza por el salón repartido)',
    mesas.map(
      (m) =>
        `mesa ${m.numero} · ${m.capacidad} p. · (${m.posX.toString()}, ${m.posY.toString()})${m.activa ? '' : ' · dada de baja'}${nuevo(m.id) ? ' · creada a mano' : ''}`,
    ),
  );

  console.log(`\nSin nada creado después de la seed: ${sinCambios.join('; ')}.`);
  console.log(
    '\nNo se detectan, y también se pierden: ediciones sobre filas de la seed (precios, ' +
      'platos dados de baja, mesas movidas, datos de empleados, modelos RA reemplazados), ' +
      'cambios de estado de reservas o pedidos de la seed, empleados de la seed asignados a ' +
      'otra sucursal, permisos de roles y platos agregados a un menú de la seed.',
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
