import {
  administraModulo,
  type CodigoPermiso,
  type Sucursal,
  type SucursalInput,
} from '@pgim/shared';
import { busEventos, type BusEventos } from '../../domain/eventos/eventos';
import { motivoDeCancelacion } from '../../domain/reserva/cierre';
import { estadoDeReserva } from '../../domain/reserva/reserva';
import { AppError, ConflictoReservasError } from '../../lib/errors';
import type { FilaReservaPanel } from '../../repositories/reserva.repository';
import {
  sucursalRepository,
  type SucursalRepository,
} from '../../repositories/sucursal.repository';

export function createSucursalService(
  repo: SucursalRepository,
  bus: BusEventos = busEventos,
  ahora: () => Date = () => new Date(),
) {
  async function obtener(restauranteId: string, id: string): Promise<Sucursal> {
    const sucursal = await repo.buscar(restauranteId, id);
    if (!sucursal) throw new AppError(404, 'La sucursal no existe');
    return sucursal;
  }

  async function verificarNombre(restauranteId: string, nombre: string, excluirId?: string) {
    if (await repo.existeNombre(restauranteId, nombre, excluirId)) {
      throw new AppError(409, `Ya existe una sucursal llamada "${nombre}"`);
    }
  }

  async function verificarMenu(restauranteId: string, menuId: string | null | undefined) {
    if (menuId && !(await repo.existeMenu(restauranteId, menuId))) {
      throw new AppError(404, 'El menú no existe');
    }
  }

  async function verificarQueNoSeaLaUltima(restauranteId: string, sucursal: Sucursal) {
    if (sucursal.activa && (await repo.contarActivas(restauranteId)) <= 1) {
      throw new AppError(409, 'No se puede dar de baja la única sucursal activa');
    }
  }

  return {
    // Quien administra sucursales ve todas; quien solo las ve, las que tiene asignadas.
    listar(restauranteId: string, permisos: readonly CodigoPermiso[], asignadas: string[]) {
      return administraModulo(permisos, 'sucursal')
        ? repo.listar(restauranteId)
        : repo.listar(restauranteId, asignadas);
    },

    async crear(restauranteId: string, empleadoId: string, datos: SucursalInput) {
      await verificarNombre(restauranteId, datos.nombre);
      await verificarMenu(restauranteId, datos.menuActivoId);
      return repo.crear(restauranteId, datos, empleadoId);
    },

    async actualizar(restauranteId: string, id: string, datos: SucursalInput) {
      const actual = await obtener(restauranteId, id);
      await verificarNombre(restauranteId, datos.nombre, id);
      await verificarMenu(restauranteId, datos.menuActivoId);
      if (datos.activa === false) await verificarQueNoSeaLaUltima(restauranteId, actual);

      // Las pendientes futuras que el cambio deja sin servicio: un día de cierre
      // nuevo o un horario que ya no las contiene.
      const desde = ahora();
      const clasificar = (pendientes: FilaReservaPanel[]) =>
        pendientes.flatMap((fila) => {
          const motivo = motivoDeCancelacion(fila.inicio, actual, datos);
          if (!motivo) return [];
          // El State valida que todavía no haya empezado.
          estadoDeReserva(fila.estado).cancelarPorCierre({
            inicio: fila.inicio,
            toleranciaNoShowMin: fila.toleranciaNoShowMin,
            ahora: desde,
          });
          return [{ id: fila.id, motivo }];
        });
      const pendientes = await repo.reservasPendientesFuturas(restauranteId, id, desde);
      const afectadas = clasificar(pendientes);
      if (afectadas.length === 0) return repo.actualizar(restauranteId, id, datos);

      if (!datos.cancelarReservas) {
        const ids = new Set(afectadas.map((a) => a.id));
        throw new ConflictoReservasError(
          pendientes
            .filter((f) => ids.has(f.id))
            .map((f) => ({
              id: f.id,
              inicio: f.inicio.toISOString(),
              comensal: f.comensalNombre,
              cantidadPersonas: f.cantidadPersonas,
            })),
        );
      }

      const { sucursal, canceladas } = await repo.actualizarCancelando(
        restauranteId,
        id,
        datos,
        desde,
        clasificar,
      );
      // Después del commit: aviso en vivo al comensal y a la sucursal.
      for (const { fila, motivo } of canceladas) {
        bus.publicar({
          tipo: 'RESERVA_CANCELADA',
          motivoCancelacion: motivo,
          porRestaurante: true,
          reserva: {
            id: fila.id,
            sucursalId: fila.sucursalId,
            sucursalNombre: fila.sucursalNombre,
            comensalId: fila.comensalId,
            mesaId: fila.mesaId,
            inicio: fila.inicio,
            estado: 'CANCELADA',
          },
        });
      }
      return sucursal;
    },

    async desactivar(restauranteId: string, id: string) {
      const actual = await obtener(restauranteId, id);
      await verificarQueNoSeaLaUltima(restauranteId, actual);
      await repo.desactivar(restauranteId, id);
    },
  };
}

export const sucursalService = createSucursalService(sucursalRepository);
