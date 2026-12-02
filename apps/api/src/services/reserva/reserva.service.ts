import {
  abreEl,
  type ConsultaReservasPanel,
  type EstadoReserva,
  type PaginaReservasPanel,
  type ReservaPanel,
  type FranjaDisponible,
  type MapaDeFranja,
  type ReservaComensal,
  type ReservaInput,
} from '@pgim/shared';
import { busEventos, type BusEventos, type TipoEventoReserva } from '../../domain/eventos/eventos';
import {
  elegirMesa,
  esFechaReservable,
  fechaDe,
  iniciosDelDia,
  iniciosDelServicio,
  sumarDias,
} from '../../domain/franjas/franjas';
import { estadoDeReserva, limiteDeLlegada, puedeCancelarse } from '../../domain/reserva/reserva';
import { AppError, esClaveDuplicada } from '../../lib/errors';
import { horaArgentina } from '../../lib/hora';
import {
  reservaRepository,
  type FilaReserva,
  type FilaReservaPanel,
  type ReservaRepository,
  type SucursalReservable,
} from '../../repositories/reserva.repository';

import { aReservaPanel as aReservaPanelEn } from './reserva-panel';

const MESA_NO_DISPONIBLE = 'La mesa ya no está disponible';

// Mesas ocupadas por inicio de franja. Las fechas se comparan por su ISO,
// nunca como objetos Date.
function ocupadasPorInicio(filas: { mesaId: string; inicio: Date }[]): Map<string, Set<string>> {
  const porInicio = new Map<string, Set<string>>();
  for (const { mesaId, inicio } of filas) {
    const clave = inicio.toISOString();
    porInicio.set(clave, (porInicio.get(clave) ?? new Set()).add(mesaId));
  }
  return porInicio;
}

// CU-03 Reservar mesa (secuencia CU-03 v1), con la cancelación del comensal.
export function createReservaService(
  repo: ReservaRepository,
  bus: BusEventos,
  ahora: () => Date = () => new Date(),
) {
  async function sucursalReservable(sucursalId: string): Promise<SucursalReservable> {
    const sucursal = await repo.buscarSucursalReservable(sucursalId);
    if (!sucursal) throw new AppError(404, 'La sucursal no existe');
    return sucursal;
  }

  // Inicios de reserva de la fecha con los servicios activos de la sucursal;
  // un día de cierre no tiene ninguno.
  const iniciosDe = (sucursal: SucursalReservable, fecha: string) =>
    iniciosDelServicio(fecha, sucursal.franjas, sucursal.diasCierre);

  // El inicio tiene que ser una franja de la sucursal, dentro del rango
  // reservable y que todavía no empezó.
  function validarInicio(sucursal: SucursalReservable, inicio: Date) {
    const fecha = fechaDe(inicio);
    // Se chequea antes que la franja para dar el motivo real.
    if (esFechaReservable(fecha, ahora()) && !abreEl(sucursal.diasCierre, fecha)) {
      throw new AppError(400, 'La sucursal no abre ese día');
    }
    const esFranja = iniciosDe(sucursal, fecha).some((f) => f.getTime() === inicio.getTime());
    if (!esFechaReservable(fecha, ahora()) || !esFranja || inicio <= ahora()) {
      throw new AppError(400, 'Elegí una franja disponible');
    }
  }

  function aReservaComensal(fila: FilaReserva): ReservaComensal {
    const ctx = { inicio: fila.inicio, toleranciaNoShowMin: fila.toleranciaNoShowMin };
    return {
      id: fila.id,
      restaurante: { id: fila.restauranteId, nombre: fila.restauranteNombre },
      sucursal: { id: fila.sucursalId, nombre: fila.sucursalNombre },
      mesa: { id: fila.mesaId, numero: fila.mesaNumero },
      inicio: fila.inicio.toISOString(),
      cantidadPersonas: fila.cantidadPersonas,
      modoAsignacion: fila.modoAsignacion,
      estado: fila.estado,
      motivoCancelacion: fila.motivoCancelacion,
      limiteLlegada: limiteDeLlegada(ctx).toISOString(),
      cancelable: fila.estado === 'PENDIENTE' && puedeCancelarse({ ...ctx, ahora: ahora() }),
    };
  }

  const aReservaPanel = (fila: FilaReservaPanel) => aReservaPanelEn(fila, ahora());

  // Se publica después de la escritura, ya confirmada en la base.
  function publicar(
    tipo: TipoEventoReserva,
    fila: FilaReserva,
    estado: EstadoReserva,
    cancelacion?: { porRestaurante: boolean },
  ) {
    bus.publicar({
      tipo,
      ...(cancelacion && { motivoCancelacion: null, porRestaurante: cancelacion.porRestaurante }),
      reserva: {
        id: fila.id,
        sucursalId: fila.sucursalId,
        sucursalNombre: fila.sucursalNombre,
        comensalId: fila.comensalId,
        mesaId: fila.mesaId,
        inicio: fila.inicio,
        estado,
      },
    });
  }

  return {
    async franjasDisponibles(
      sucursalId: string,
      fecha: string,
      personas: number,
    ): Promise<FranjaDisponible[]> {
      const sucursal = await sucursalReservable(sucursalId);
      if (!esFechaReservable(fecha, ahora())) {
        throw new AppError(400, 'Elegí una fecha entre hoy y los próximos 30 días');
      }
      const inicios = iniciosDe(sucursal, fecha).filter((inicio) => inicio > ahora());
      if (inicios.length === 0) return [];
      const [mesas, ocupadas] = await Promise.all([
        repo.listarMesasActivas(sucursalId),
        repo.mesasOcupadas(sucursalId, inicios),
      ]);
      const porInicio = ocupadasPorInicio(ocupadas);
      return inicios.flatMap((inicio) => {
        const tomadas = porInicio.get(inicio.toISOString()) ?? new Set<string>();
        const libres = mesas.filter((m) => m.capacidad >= personas && !tomadas.has(m.id));
        return libres.length === 0
          ? []
          : [
              {
                inicio: inicio.toISOString(),
                hora: horaArgentina(inicio),
                mesasLibres: libres.length,
              },
            ];
      });
    },

    async mapa(sucursalId: string, inicio: Date, personas: number): Promise<MapaDeFranja> {
      const sucursal = await sucursalReservable(sucursalId);
      validarInicio(sucursal, inicio);
      const [mesas, ocupadas] = await Promise.all([
        repo.listarMesasActivas(sucursalId),
        repo.mesasOcupadas(sucursalId, [inicio]),
      ]);
      const tomadas = new Set(ocupadas.map((o) => o.mesaId));
      return {
        inicio: inicio.toISOString(),
        mesas: mesas.map(({ id, numero, capacidad, posX, posY, vertical }) => ({
          id,
          numero,
          capacidad,
          posX,
          posY,
          vertical,
          estado: tomadas.has(id) ? 'RESERVADA' : capacidad < personas ? 'CHICA' : 'LIBRE',
        })),
      };
    },

    async reservar(comensalId: string, datos: ReservaInput): Promise<ReservaComensal> {
      const sucursal = await sucursalReservable(datos.sucursalId);
      const inicio = new Date(datos.inicio);
      validarInicio(sucursal, inicio);
      if (await repo.comensalTieneReservaEn(comensalId, inicio)) {
        throw new AppError(409, 'Ya tenés una reserva a esa hora');
      }

      const [mesas, ocupadas] = await Promise.all([
        repo.listarMesasActivas(sucursal.id),
        repo.mesasOcupadas(sucursal.id, [inicio]),
      ]);
      const tomadas = new Set(ocupadas.map((o) => o.mesaId));
      let mesaId: string;
      if (datos.mesaId) {
        const mesa = mesas.find((m) => m.id === datos.mesaId);
        if (!mesa) throw new AppError(404, 'La mesa no existe');
        if (mesa.capacidad < datos.personas) {
          throw new AppError(409, `La mesa ${mesa.numero} es para ${mesa.capacidad} personas`);
        }
        if (tomadas.has(mesa.id)) throw new AppError(409, MESA_NO_DISPONIBLE);
        mesaId = mesa.id;
      } else {
        const mesa = elegirMesa(mesas, tomadas, datos.personas);
        if (!mesa) throw new AppError(409, 'No hay mesas disponibles para esa franja');
        mesaId = mesa.id;
      }

      let fila: FilaReserva | null;
      try {
        fila = await repo.crear(
          {
            sucursalId: sucursal.id,
            mesaId,
            comensalId,
            inicio,
            cantidadPersonas: datos.personas,
            modoAsignacion: datos.mesaId ? 'MANUAL' : 'AUTOMATICA',
          },
          // Se vuelve a validar dentro de la transacción de alta, con la sucursal
          // releída bajo lock: un cierre guardado entre tanto la rechaza.
          (actual) => validarInicio(actual, inicio),
        );
      } catch (err) {
        // E2: otra reserva tomó la mesa entre el control y el alta; la
        // rechazó el índice único parcial de la base.
        if (esClaveDuplicada(err)) throw new AppError(409, MESA_NO_DISPONIBLE);
        throw err;
      }
      if (!fila) throw new AppError(409, 'Ya tenés una reserva a esa hora');
      publicar('RESERVA_CREADA', fila, fila.estado);
      return aReservaComensal(fila);
    },

    async misReservas(comensalId: string): Promise<ReservaComensal[]> {
      return (await repo.listarDelComensal(comensalId)).map(aReservaComensal);
    },

    async cancelar(comensalId: string, id: string): Promise<ReservaComensal> {
      const fila = await repo.buscarDelComensal(comensalId, id);
      if (!fila) throw new AppError(404, 'La reserva no existe');
      const hacia = estadoDeReserva(fila.estado).cancelar({
        inicio: fila.inicio,
        toleranciaNoShowMin: fila.toleranciaNoShowMin,
        ahora: ahora(),
      });
      if (!(await repo.cambiarEstado({ comensalId }, id, fila.estado, hacia))) {
        throw new AppError(409, 'La reserva cambió de estado; recargá la pantalla');
      }
      publicar('RESERVA_CANCELADA', fila, hacia, { porRestaurante: false });
      return aReservaComensal({ ...fila, estado: hacia });
    },

    // CU-21: la tarea programada vence las pendientes pasada la tolerancia.
    // Devuelve cuántas venció.
    async vencerPendientes(): Promise<number> {
      const momento = ahora();
      let vencidas = 0;
      for (const fila of await repo.pendientesIniciadas(momento)) {
        const ctx = {
          inicio: fila.inicio,
          toleranciaNoShowMin: fila.toleranciaNoShowMin,
          ahora: momento,
        };
        if (momento <= limiteDeLlegada(ctx)) continue;
        const hacia = estadoDeReserva(fila.estado).vencer(ctx);
        // Si mientras tanto la activaron o la cancelaron, no se toca.
        if (await repo.cambiarEstado({ sistema: true }, fila.id, fila.estado, hacia)) {
          publicar('RESERVA_VENCIDA', fila, hacia);
          vencidas++;
        }
      }
      return vencidas;
    },

    // CU-12: reservas de hoy en adelante de la sucursal de trabajo.
    async listado(
      restauranteId: string,
      sucursalId: string,
      { pagina, desde, hasta, estado }: ConsultaReservasPanel,
    ): Promise<PaginaReservasPanel> {
      const hoy = fechaDe(ahora());
      const inicioDe = (fecha: string) => iniciosDelDia(fecha, '00:00', '00:00')[0]!;
      const resultado = await repo.listarPanel(restauranteId, sucursalId, {
        pagina,
        // Solo de hoy en adelante: el filtro acota, no abre el historial.
        desde: inicioDe(desde && desde > hoy ? desde : hoy),
        hasta: hasta ? inicioDe(sumarDias(hasta, 1)) : undefined,
        estado,
      });
      return { ...resultado, filas: resultado.filas.map(aReservaPanel) };
    },

    // CU-12 Activar reserva: el comensal llegó; se abre la cuenta de mesa.
    async activar(
      restauranteId: string,
      sucursalId: string,
      id: string,
      antesDeHora = false,
    ): Promise<ReservaPanel> {
      const fila = await repo.buscarEnSucursal(restauranteId, sucursalId, id);
      if (!fila) throw new AppError(404, 'La reserva no existe');
      const momento = ahora();
      const hacia = estadoDeReserva(fila.estado).activar(
        {
          inicio: fila.inicio,
          toleranciaNoShowMin: fila.toleranciaNoShowMin,
          ahora: momento,
        },
        antesDeHora,
      );
      const activacion = await repo.activar(
        restauranteId,
        sucursalId,
        id,
        fila.estado,
        hacia,
        momento,
      );
      if (activacion.resultado === 'MESA_OCUPADA') {
        throw new AppError(
          409,
          `La mesa ${fila.mesaNumero} está ocupada. Cerrala antes de marcar la llegada de esta reserva.`,
        );
      }
      if (activacion.resultado === 'RESERVA_ANTERIOR') {
        throw new AppError(
          409,
          `La mesa ${fila.mesaNumero} tiene una reserva de las ${horaArgentina(activacion.inicio)} que todavía puede llegar.`,
        );
      }
      if (activacion.resultado === 'OTRA_MESA_ABIERTA') {
        throw new AppError(
          409,
          'El comensal tiene otra mesa abierta. Cerrala antes de marcar la llegada de esta reserva.',
        );
      }
      if (activacion.resultado === 'CAMBIO') {
        throw new AppError(409, 'La reserva cambió de estado; recargá la pantalla');
      }
      publicar('RESERVA_ACTIVADA', fila, hacia);
      return aReservaPanel({ ...fila, estado: hacia, llegadaEn: activacion.abiertaEn });
    },

    // CU-18 Cerrar mesa: sin pedidos sin entregar y, si queda saldo, con
    // confirmación. La visita la registra RegistroVisitas con el evento.
    async cerrar(
      restauranteId: string,
      sucursalId: string,
      id: string,
      confirmarSaldo: boolean,
    ): Promise<ReservaPanel> {
      const fila = await repo.buscarEnSucursal(restauranteId, sucursalId, id);
      if (!fila) throw new AppError(404, 'La reserva no existe');
      const hacia = estadoDeReserva(fila.estado).cerrar();
      const cierre = await repo.cerrar(restauranteId, sucursalId, id, confirmarSaldo);
      if (cierre.resultado === 'CAMBIO') {
        throw new AppError(409, 'La reserva cambió de estado; recargá la pantalla');
      }
      if (cierre.resultado === 'BLOQUEADA') {
        const { pedidosSinEntregar, saldoPendiente, pagoEnCurso, pagoEnRevision } = cierre.bloqueo;
        const mensaje = pedidosSinEntregar
          ? `Hay ${pedidosSinEntregar} ${pedidosSinEntregar === 1 ? 'pedido' : 'pedidos'} sin entregar. Esperá a que se entreguen antes de cerrar la mesa.`
          : pagoEnCurso
            ? 'Hay un pago en curso. Esperá a que se confirme o venza (unos 15 minutos).'
            : pagoEnRevision
              ? 'Mercado Pago todavía está revisando un pago de esta mesa.'
              : `Queda un saldo de ${formatoPesos(saldoPendiente ?? 0)} sin pagar.`;
        throw new AppError(409, mensaje, cierre.bloqueo);
      }
      publicar('RESERVA_FINALIZADA', fila, hacia);
      bus.publicar({
        tipo: 'CUENTA_MESA_CERRADA',
        cuentaMesaId: cierre.cuentaMesaId,
        restauranteId,
        comensalId: cierre.comensalId,
      });
      return aReservaPanel({ ...fila, estado: hacia });
    },

    // El staff cancela una pendiente hasta el fin de la tolerancia.
    async cancelarDesdePanel(
      restauranteId: string,
      sucursalId: string,
      id: string,
    ): Promise<ReservaPanel> {
      const fila = await repo.buscarEnSucursal(restauranteId, sucursalId, id);
      if (!fila) throw new AppError(404, 'La reserva no existe');
      const hacia = estadoDeReserva(fila.estado).cancelarPorStaff({
        inicio: fila.inicio,
        toleranciaNoShowMin: fila.toleranciaNoShowMin,
        ahora: ahora(),
      });
      if (!(await repo.cambiarEstado({ restauranteId, sucursalId }, id, fila.estado, hacia))) {
        throw new AppError(409, 'La reserva cambió de estado; recargá la pantalla');
      }
      publicar('RESERVA_CANCELADA', fila, hacia, { porRestaurante: true });
      return aReservaPanel({ ...fila, estado: hacia });
    },
  };
}

const formatoPesos = (monto: number) =>
  monto.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });

export const reservaService = createReservaService(reservaRepository, busEventos);
