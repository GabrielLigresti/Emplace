// Reservas pendientes a futuro de la seed de producción: unas pocas por sucursal, entre mañana y
// dentro de una semana. Nadie las activa, así que la tarea periódica las vence después.
import type { Franja } from '@pgim/shared';
import type { Prisma } from '../generated/prisma/client';
import { uuidDesde, type Azar } from './azar';
import type { ComensalGenerado } from './personas';
import { fechaAMs, sumarDias } from './reloj';
import type { EstructuraSucursal } from './tipos';

const MIN_FUTURAS = 2;
const MAX_FUTURAS = 6;
const HORA_MS = 3_600_000;
const OFFSET_BA_HORAS = 3;

const PERSONAS: [number, number][] = [
  [2, 40],
  [3, 20],
  [4, 25],
  [5, 5],
  [6, 10],
];

function horasDe(horario: { horaInicio: string; horaFin: string }): number[] {
  const ini = Number(horario.horaInicio.split(':')[0]);
  let fin = Number(horario.horaFin.split(':')[0]);
  if (fin <= ini) fin = 24;
  return Array.from({ length: fin - ini }, (_, i) => ini + i);
}

export function claveOcupado(comensalId: string, inicio: Date): string {
  return `${comensalId}|${inicio.toISOString()}`;
}

// `ocupados` se comparte entre las llamadas (una por sucursal): un comensal no queda con dos
// reservas al mismo `inicio` aunque sea en sucursales distintas. La función lo actualiza.
export function generarReservasFuturas(
  azar: Azar,
  sucursal: EstructuraSucursal,
  comensales: ComensalGenerado[],
  hoy: string,
  ocupados: Set<string> = new Set(),
): Prisma.ReservaCreateManyInput[] {
  const candidatos = comensales.filter((c) => c.perfil === 'HABITUAL' || c.perfil === 'OCASIONAL');
  const preferidos = candidatos.filter((c) => c.preferidos.includes(sucursal.restaurante));
  const pool = preferidos.length > 0 ? preferidos : candidatos;
  const capacidadMaxima = Math.max(...sucursal.mesas.map((m) => m.capacidad));

  // Todos los días y franjas posibles; cada reserva toma uno distinto.
  const huecos: { fecha: string; franja: Franja }[] = [];
  for (let d = 1; d <= 7; d++) {
    for (const h of sucursal.horarios) huecos.push({ fecha: sumarDias(hoy, d), franja: h.franja });
  }
  const cuantas = Math.min(azar.entero(MIN_FUTURAS, MAX_FUTURAS), huecos.length);
  const reservas: Prisma.ReservaCreateManyInput[] = [];
  const mesasUsadas = new Set<string>();

  for (let k = 0; k < cuantas; k++) {
    const hueco = huecos.splice(azar.entero(0, huecos.length - 1), 1)[0]!;
    const horario = sucursal.horarios.find((h) => h.franja === hueco.franja)!;
    const hora = azar.elegir(horasDe(horario));
    const inicio = new Date(fechaAMs(hueco.fecha) + (hora + OFFSET_BA_HORAS) * HORA_MS);
    const personas = Math.min(azar.ponderado(PERSONAS), capacidadMaxima);

    const libres = sucursal.mesas.filter(
      (m) => m.capacidad >= personas && !mesasUsadas.has(`${m.id}|${inicio.toISOString()}`),
    );
    const comensal = pool.filter((c) => !ocupados.has(claveOcupado(c.id, inicio)));
    if (libres.length === 0 || comensal.length === 0) continue;
    // La mesa más justa para el grupo.
    const mesa = [...libres].sort((a, b) => a.capacidad - b.capacidad || a.numero - b.numero)[0]!;
    const elegido = azar.elegir(comensal);
    mesasUsadas.add(`${mesa.id}|${inicio.toISOString()}`);
    ocupados.add(claveOcupado(elegido.id, inicio));
    reservas.push({
      id: uuidDesde(azar),
      sucursalId: sucursal.id,
      mesaId: mesa.id,
      comensalId: elegido.id,
      inicio,
      cantidadPersonas: personas,
      modoAsignacion: azar() < 0.1 ? 'MANUAL' : 'AUTOMATICA',
      estado: 'PENDIENTE',
    });
  }
  return reservas;
}
