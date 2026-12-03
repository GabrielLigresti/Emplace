import {
  CONFIGURACION_APERTURA_POR_DEFECTO,
  rangoDeServicio,
  type FranjaServicioInput,
  type Sucursal,
  type SucursalInput,
} from '@pgim/shared';
import type { Prisma } from '../generated/prisma/client';
import { AppError } from '../lib/errors';
import { aHora, deHora } from '../lib/hora';
import { prisma } from '../lib/prisma';
import { reservaRepository, type FilaReservaPanel } from './reserva.repository';

// Reserva pendiente que se cancela junto con el cambio de la sucursal.
export interface CancelacionReserva {
  id: string;
  motivo: string;
}

export interface SucursalActualizada {
  sucursal: Sucursal;
  canceladas: { fila: FilaReservaPanel; motivo: string }[];
}

export interface SucursalRepository {
  // Con sucursalIds, solo esas (alcance de quien solo ve sus sucursales).
  listar(restauranteId: string, sucursalIds?: string[]): Promise<Sucursal[]>;
  buscar(restauranteId: string, id: string): Promise<Sucursal | null>;
  existeNombre(restauranteId: string, nombre: string, excluirId?: string): Promise<boolean>;
  contarActivas(restauranteId: string): Promise<number>;
  existeMenu(restauranteId: string, menuId: string): Promise<boolean>;
  // La sucursal nueva queda asignada a quien la crea, para que pueda elegirla.
  crear(restauranteId: string, datos: SucursalInput, empleadoId: string): Promise<Sucursal>;
  actualizar(restauranteId: string, id: string, datos: SucursalInput): Promise<Sucursal>;
  // PENDIENTE con inicio desde `desde` en adelante: las que un cierre o un cambio
  // de servicios puede afectar.
  reservasPendientesFuturas(
    restauranteId: string,
    id: string,
    desde: Date,
  ): Promise<FilaReservaPanel[]>;
  // Guarda la sucursal y cancela las reservas en UNA transacción. `clasificar`
  // recibe las pendientes futuras leídas dentro de la transacción y devuelve las
  // que se cancelan, cada una con su motivo. Si alguna ya cambió de estado,
  // revierte todo y responde 409.
  actualizarCancelando(
    restauranteId: string,
    id: string,
    datos: SucursalInput,
    desde: Date,
    clasificar: (pendientes: FilaReservaPanel[]) => CancelacionReserva[],
  ): Promise<SucursalActualizada>;
  desactivar(restauranteId: string, id: string): Promise<void>;
}

const seleccion = {
  id: true,
  nombre: true,
  direccion: true,
  barrio: true,
  toleranciaNoShowMin: true,
  activa: true,
  diasCierre: true,
  franjasServicio: {
    where: { activa: true },
    select: { id: true, nombre: true, horaInicio: true, horaFin: true, orden: true },
    orderBy: { orden: 'asc' },
  },
  menuActivo: { select: { id: true, nombre: true } },
} satisfies Prisma.SucursalSelect;

type Fila = Prisma.SucursalGetPayload<{ select: typeof seleccion }>;

function aSucursal({ franjasServicio: filas, ...fila }: Fila): Sucursal {
  const franjas = filas.map((f) => ({
    ...f,
    horaInicio: aHora(f.horaInicio),
    horaFin: aHora(f.horaFin),
  }));
  const rango = rangoDeServicio(franjas);
  return {
    ...fila,
    franjas,
    horarioApertura: rango?.apertura ?? null,
    horarioCierre: rango?.cierre ?? null,
  };
}

export function columnas(
  datos: Pick<
    SucursalInput,
    'nombre' | 'direccion' | 'barrio' | 'toleranciaNoShowMin' | 'menuActivoId' | 'diasCierre'
  >,
) {
  return {
    nombre: datos.nombre,
    direccion: datos.direccion,
    barrio: datos.barrio,
    toleranciaNoShowMin: datos.toleranciaNoShowMin,
    diasCierre: datos.diasCierre,
    // Sin el campo, el menú activo queda como estaba.
    ...(datos.menuActivoId !== undefined && { menuActivoId: datos.menuActivoId }),
  };
}

const claveNombre = (nombre: string) => nombre.trim().toLocaleLowerCase('es');

// Deja las franjas de la sucursal como vienen (el orden es el del arreglo):
// las que traen id se actualizan, las que no se reactivan por nombre si hubo una
// dada de baja o se crean, y las ausentes pasan a baja lógica porque las
// referencian turnos, pronósticos y alertas. Va dentro de la transacción de la
// sucursal; el restauranteId acota todas las consultas.
export async function guardarFranjas(
  tx: Prisma.TransactionClient,
  restauranteId: string,
  sucursalId: string,
  franjas: FranjaServicioInput[],
): Promise<void> {
  const donde = { sucursalId, sucursal: { restauranteId } };
  const existentes = await tx.franjaServicio.findMany({ where: donde });
  const reclamadas = new Map<string, FranjaServicioInput & { orden: number }>();
  const nuevas: (FranjaServicioInput & { orden: number })[] = [];

  // Primero las que traen un id de esta sucursal; después, por nombre.
  franjas.forEach((f, orden) => {
    const propia = f.id && existentes.find((e) => e.id === f.id && !reclamadas.has(e.id));
    if (propia) reclamadas.set(propia.id, { ...f, orden });
  });
  franjas.forEach((f, orden) => {
    if (f.id && reclamadas.has(f.id)) return;
    const igual = existentes.find(
      (e) => !reclamadas.has(e.id) && claveNombre(e.nombre) === claveNombre(f.nombre),
    );
    if (igual) reclamadas.set(igual.id, { ...f, orden });
    else nuevas.push({ ...f, orden });
  });

  // Fase 1: libera nombres (cruces entre franjas y bajas que chocan con un nombre
  // que pasa a otra) antes de escribir los definitivos, por la UK sucursal + nombre.
  const nombresFinales = new Set(
    [...reclamadas.values(), ...nuevas].map((f) => claveNombre(f.nombre)),
  );
  // Nombres que no puede tomar una baja renombrada: los finales y los que ya existen.
  const ocupados = new Set([...nombresFinales, ...existentes.map((e) => claveNombre(e.nombre))]);
  const nombreDeBaja = (nombre: string) => {
    let candidato = `${nombre} (anterior)`;
    for (let n = 2; ocupados.has(claveNombre(candidato)); n++) {
      candidato = `${nombre} (anterior ${n})`;
    }
    ocupados.add(claveNombre(candidato));
    return candidato;
  };
  for (const e of existentes) {
    const destino = reclamadas.get(e.id);
    if (destino && destino.nombre.trim() !== e.nombre) {
      await tx.franjaServicio.updateMany({
        where: { id: e.id, ...donde },
        data: { nombre: `__${e.id}` },
      });
    } else if (!destino && nombresFinales.has(claveNombre(e.nombre))) {
      await tx.franjaServicio.updateMany({
        where: { id: e.id, ...donde },
        data: { nombre: nombreDeBaja(e.nombre) },
      });
    }
  }

  // Fase 2: bajas, actualizaciones y altas.
  const ausentes = existentes.filter((e) => !reclamadas.has(e.id)).map((e) => e.id);
  if (ausentes.length > 0) {
    await tx.franjaServicio.updateMany({
      where: { id: { in: ausentes }, ...donde },
      data: { activa: false },
    });
  }
  for (const [id, f] of reclamadas) {
    await tx.franjaServicio.updateMany({
      where: { id, ...donde },
      data: {
        nombre: f.nombre.trim(),
        horaInicio: deHora(f.horaInicio),
        horaFin: deHora(f.horaFin),
        orden: f.orden,
        activa: true,
      },
    });
  }
  if (nuevas.length > 0) {
    await tx.franjaServicio.createMany({
      data: nuevas.map((f) => ({
        sucursalId,
        nombre: f.nombre.trim(),
        horaInicio: deHora(f.horaInicio),
        horaFin: deHora(f.horaFin),
        orden: f.orden,
      })),
    });
  }
}

async function guardar(
  tx: Prisma.TransactionClient,
  restauranteId: string,
  id: string,
  datos: SucursalInput,
): Promise<Sucursal> {
  // Lock de la fila de la sucursal antes de tocar nada: serializa el guardado con
  // las reservas nuevas (que toman FOR SHARE) y con otros guardados. Así las
  // reservas pendientes que lee actualizarCancelando incluyen las ya confirmadas,
  // y las que llegan después releen los días de cierre nuevos. NO KEY UPDATE (y no
  // UPDATE) para no frenar las altas de otras tablas con FK a la sucursal.
  await tx.$queryRaw`SELECT id FROM sucursal WHERE id = ${id}::uuid AND restaurante_id = ${restauranteId}::uuid FOR NO KEY UPDATE`;
  await tx.sucursal.update({
    where: { id, restauranteId },
    data: {
      ...columnas(datos),
      ...(datos.activa !== undefined && { activa: datos.activa }),
    },
  });
  await guardarFranjas(tx, restauranteId, id, datos.franjas);
  const fila = await tx.sucursal.findFirstOrThrow({
    where: { id, restauranteId },
    select: seleccion,
  });
  return aSucursal(fila);
}

export const sucursalRepository: SucursalRepository = {
  async listar(restauranteId, sucursalIds) {
    const filas = await prisma.sucursal.findMany({
      where: { restauranteId, ...(sucursalIds && { id: { in: sucursalIds } }) },
      select: seleccion,
      orderBy: [{ activa: 'desc' }, { nombre: 'asc' }],
    });
    return filas.map(aSucursal);
  },

  async buscar(restauranteId, id) {
    const fila = await prisma.sucursal.findFirst({
      where: { id, restauranteId },
      select: seleccion,
    });
    return fila && aSucursal(fila);
  },

  async existeNombre(restauranteId, nombre, excluirId) {
    const cantidad = await prisma.sucursal.count({
      where: {
        restauranteId,
        nombre: { equals: nombre, mode: 'insensitive' },
        ...(excluirId && { id: { not: excluirId } }),
      },
    });
    return cantidad > 0;
  },

  contarActivas(restauranteId) {
    return prisma.sucursal.count({ where: { restauranteId, activa: true } });
  },

  async existeMenu(restauranteId, menuId) {
    return (await prisma.menu.count({ where: { id: menuId, restauranteId } })) > 0;
  },

  crear(restauranteId, datos, empleadoId) {
    return prisma.$transaction(async (tx) => {
      const { id } = await tx.sucursal.create({
        data: {
          restauranteId,
          ...columnas(datos),
          // El asistente de apertura necesita una configuración desde el primer día.
          configuracionApertura: { create: CONFIGURACION_APERTURA_POR_DEFECTO },
          empleados: { create: { empleadoId } },
        },
        select: { id: true },
      });
      await guardarFranjas(tx, restauranteId, id, datos.franjas);
      const fila = await tx.sucursal.findFirstOrThrow({
        where: { id, restauranteId },
        select: seleccion,
      });
      return aSucursal(fila);
    });
  },

  actualizar(restauranteId, id, datos) {
    return prisma.$transaction((tx) => guardar(tx, restauranteId, id, datos));
  },

  reservasPendientesFuturas(restauranteId, id, desde) {
    return reservaRepository.pendientesFuturas(restauranteId, id, desde);
  },

  actualizarCancelando(restauranteId, id, datos, desde, clasificar) {
    return prisma.$transaction(async (tx) => {
      const sucursal = await guardar(tx, restauranteId, id, datos);
      const pendientes = await reservaRepository.pendientesFuturas(restauranteId, id, desde, tx);
      const canceladas: SucursalActualizada['canceladas'] = [];
      for (const { id: reservaId, motivo } of clasificar(pendientes)) {
        const ok = await reservaRepository.cambiarEstado(
          { restauranteId, sucursalId: id },
          reservaId,
          'PENDIENTE',
          'CANCELADA',
          motivo,
          tx,
        );
        // Otra operación la cambió entre la lectura y la baja: se revierte todo.
        if (!ok) throw new AppError(409, 'Una reserva cambió de estado; recargá la pantalla');
        canceladas.push({ fila: pendientes.find((f) => f.id === reservaId)!, motivo });
      }
      return { sucursal, canceladas };
    });
  },

  async desactivar(restauranteId, id) {
    await prisma.sucursal.update({ where: { id, restauranteId }, data: { activa: false } });
  },
};
