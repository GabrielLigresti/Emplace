import type { Sucursal, SucursalInput } from '@pgim/shared';
import type { BusEventos } from '../../domain/eventos/eventos';
import { AppError } from '../../lib/errors';
import type { FilaReservaPanel } from '../../repositories/reserva.repository';
import type { SucursalRepository } from '../../repositories/sucursal.repository';
import { createSucursalService } from './sucursal.service';

const R = 'restaurante';

const centro: Sucursal = {
  id: 'centro',
  nombre: 'Centro',
  direccion: 'Calle 1',
  barrio: 'SAN_NICOLAS',
  horarioApertura: '12:00',
  horarioCierre: '00:00',
  toleranciaNoShowMin: 15,
  activa: true,
  franjas: [
    { id: 'f1', nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00', orden: 0 },
    { id: 'f2', nombre: 'Cena', horaInicio: '20:00', horaFin: '00:00', orden: 1 },
  ],
  diasCierre: [],
  menuActivo: null,
};

const datos: SucursalInput = {
  nombre: centro.nombre,
  direccion: centro.direccion,
  barrio: centro.barrio,
  toleranciaNoShowMin: centro.toleranciaNoShowMin,
  franjas: centro.franjas.map(({ id, nombre, horaInicio, horaFin }) => ({
    id,
    nombre,
    horaInicio,
    horaFin,
  })),
  diasCierre: [],
};

function repoFalso(cambios: Partial<SucursalRepository> = {}): jest.Mocked<SucursalRepository> {
  return {
    listar: jest.fn(),
    buscar: jest.fn().mockResolvedValue(centro),
    existeNombre: jest.fn().mockResolvedValue(false),
    contarActivas: jest.fn().mockResolvedValue(2),
    existeMenu: jest.fn().mockResolvedValue(true),
    crear: jest.fn().mockResolvedValue(centro),
    actualizar: jest.fn().mockResolvedValue(centro),
    reservasPendientesFuturas: jest.fn().mockResolvedValue([]),
    actualizarCancelando: jest.fn(),
    desactivar: jest.fn(),
    ...cambios,
  } as jest.Mocked<SucursalRepository>;
}

describe('sucursalService', () => {
  it('quien administra sucursales ve todas', async () => {
    const repo = repoFalso();

    await createSucursalService(repo).listar(R, ['sucursal.ver', 'sucursal.editar'], ['centro']);

    expect(repo.listar).toHaveBeenCalledWith(R);
  });

  it('quien solo ve sucursales ve las que tiene asignadas', async () => {
    const repo = repoFalso();

    await createSucursalService(repo).listar(R, ['sucursal.ver'], ['centro']);

    expect(repo.listar).toHaveBeenCalledWith(R, ['centro']);
  });

  it('crea la sucursal asignándola a quien la da de alta', async () => {
    const repo = repoFalso();

    await createSucursalService(repo).crear(R, 'empleado', datos);

    expect(repo.crear).toHaveBeenCalledWith(R, datos, 'empleado');
  });

  it('rechaza un nombre repetido', async () => {
    const repo = repoFalso({ existeNombre: jest.fn().mockResolvedValue(true) });

    await expect(createSucursalService(repo).crear(R, 'empleado', datos)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('no deja dar de baja la única sucursal activa', async () => {
    const repo = repoFalso({ contarActivas: jest.fn().mockResolvedValue(1) });

    await expect(createSucursalService(repo).desactivar(R, 'centro')).rejects.toMatchObject({
      status: 409,
    });
    expect(repo.desactivar).not.toHaveBeenCalled();
  });

  it('tampoco por edición con activa en false', async () => {
    const repo = repoFalso({ contarActivas: jest.fn().mockResolvedValue(1) });

    await expect(
      createSucursalService(repo).actualizar(R, 'centro', { ...datos, activa: false }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('da de baja si quedan otras activas', async () => {
    const repo = repoFalso();

    await createSucursalService(repo).desactivar(R, 'centro');

    expect(repo.desactivar).toHaveBeenCalledWith(R, 'centro');
  });

  it('responde 404 con una sucursal de otro restaurante', async () => {
    const repo = repoFalso({ buscar: jest.fn().mockResolvedValue(null) });

    await expect(createSucursalService(repo).desactivar(R, 'ajena')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('rechaza un menú activo de otro restaurante', async () => {
    const repo = repoFalso({ existeMenu: jest.fn().mockResolvedValue(false) });
    const conMenu = { ...datos, menuActivoId: '01900000-0000-7000-8000-000000000099' };

    await expect(
      createSucursalService(repo).actualizar(R, 'centro', conMenu),
    ).rejects.toMatchObject({ status: 404 });
    expect(repo.actualizar).not.toHaveBeenCalled();
  });

  describe('cambios que afectan reservas', () => {
    // Hoy es lunes 2026-11-02 al mediodía; las reservas son del martes 3 (13:00 y 21:00).
    const AHORA = new Date('2026-11-02T15:00:00.000Z');
    const reservaDe = (id: string, inicio: string, comensal = 'Ana'): FilaReservaPanel => ({
      id,
      sucursalId: 'centro',
      sucursalNombre: 'Centro',
      restauranteId: R,
      restauranteNombre: 'Resto',
      comensalId: `c-${id}`,
      mesaId: 'm1',
      mesaNumero: 1,
      inicio: new Date(inicio),
      cantidadPersonas: 2,
      modoAsignacion: 'MANUAL',
      estado: 'PENDIENTE',
      motivoCancelacion: null,
      toleranciaNoShowMin: 15,
      comensalNombre: comensal,
      comensalTelefono: null,
      pagoEnCurso: false,
      llegadaEn: null,
    });
    const almuerzo = reservaDe('r1', '2026-11-03T16:00:00.000Z', 'Ana');
    const cena = reservaDe('r2', '2026-11-04T00:00:00.000Z', 'Beto');
    const cierraMartes: SucursalInput = { ...datos, diasCierre: ['MARTES'] };

    function armar(cambios: Partial<SucursalRepository> = {}) {
      const bus = { publicar: jest.fn(), suscribir: jest.fn() } as jest.Mocked<BusEventos>;
      const repo = repoFalso({
        reservasPendientesFuturas: jest.fn().mockResolvedValue([almuerzo, cena]),
        actualizarCancelando: jest
          .fn()
          .mockImplementation(async (_r, _i, _d, _desde, clasificar) => {
            const lista = clasificar([almuerzo, cena]);
            return {
              sucursal: centro,
              canceladas: lista.map((c: { id: string; motivo: string }) => ({
                fila: [almuerzo, cena].find((f) => f.id === c.id),
                motivo: c.motivo,
              })),
            };
          }),
        ...cambios,
      });
      return { repo, bus, service: createSucursalService(repo, bus, () => AHORA) };
    }

    it('un día de cierre nuevo con reservas responde 409 con la lista y no guarda nada', async () => {
      const { repo, bus, service } = armar();

      await expect(service.actualizar(R, 'centro', cierraMartes)).rejects.toMatchObject({
        status: 409,
        reservasAfectadas: [
          { id: 'r1', inicio: '2026-11-03T16:00:00.000Z', comensal: 'Ana', cantidadPersonas: 2 },
          { id: 'r2', inicio: '2026-11-04T00:00:00.000Z', comensal: 'Beto', cantidadPersonas: 2 },
        ],
      });
      expect(repo.actualizar).not.toHaveBeenCalled();
      expect(repo.actualizarCancelando).not.toHaveBeenCalled();
      expect(bus.publicar).not.toHaveBeenCalled();
    });

    it('sin reservas afectadas guarda con el camino de siempre', async () => {
      const { repo, service } = armar({
        reservasPendientesFuturas: jest.fn().mockResolvedValue([]),
      });

      await service.actualizar(R, 'centro', cierraMartes);

      expect(repo.actualizar).toHaveBeenCalledWith(R, 'centro', cierraMartes);
      expect(repo.actualizarCancelando).not.toHaveBeenCalled();
    });

    it('con cancelarReservas cancela en lote con el motivo y publica un evento por reserva', async () => {
      const { repo, bus, service } = armar();

      await service.actualizar(R, 'centro', { ...cierraMartes, cancelarReservas: true });

      expect(repo.actualizarCancelando).toHaveBeenCalledTimes(1);
      expect(repo.actualizar).not.toHaveBeenCalled();
      expect(bus.publicar).toHaveBeenCalledTimes(2);
      expect(bus.publicar).toHaveBeenCalledWith({
        tipo: 'RESERVA_CANCELADA',
        motivoCancelacion: 'El local cierra ese día',
        porRestaurante: true,
        reserva: {
          id: 'r1',
          sucursalId: 'centro',
          sucursalNombre: 'Centro',
          comensalId: 'c-r1',
          mesaId: 'm1',
          inicio: almuerzo.inicio,
          estado: 'CANCELADA',
        },
      });
      expect(repo.actualizarCancelando.mock.invocationCallOrder[0]).toBeLessThan(
        bus.publicar.mock.invocationCallOrder[0]!,
      );
    });

    it('si la transacción falla no publica ningún evento', async () => {
      const { bus, service } = armar({
        actualizarCancelando: jest.fn().mockRejectedValue(new AppError(409, 'recargá')),
      });

      await expect(
        service.actualizar(R, 'centro', { ...cierraMartes, cancelarReservas: true }),
      ).rejects.toMatchObject({ status: 409 });
      expect(bus.publicar).not.toHaveBeenCalled();
    });

    it('un horario acortado cancela las reservas que quedan afuera con el motivo del horario', async () => {
      const { repo, bus, service } = armar();
      const soloAlmuerzo: SucursalInput = {
        ...datos,
        franjas: [{ id: 'f1', nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00' }],
      };

      await expect(service.actualizar(R, 'centro', soloAlmuerzo)).rejects.toMatchObject({
        status: 409,
        reservasAfectadas: [expect.objectContaining({ id: 'r2' })],
      });

      await service.actualizar(R, 'centro', { ...soloAlmuerzo, cancelarReservas: true });
      expect(repo.actualizarCancelando).toHaveBeenCalledTimes(1);
      expect(bus.publicar).toHaveBeenCalledTimes(1);
      expect(bus.publicar).toHaveBeenCalledWith(
        expect.objectContaining({
          motivoCancelacion: 'Cambió el horario del servicio',
          porRestaurante: true,
          reserva: expect.objectContaining({ id: 'r2' }),
        }),
      );
    });
  });
});
