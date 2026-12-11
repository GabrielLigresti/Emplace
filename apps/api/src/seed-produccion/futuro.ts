// Reservas pendientes a futuro de la seed de producción: salen del mismo generador que el
// historial, entre mañana y dentro de 30 días, y quedan las que ya estarían tomadas y vigentes
// hoy. Nadie las activa, así que la tarea periódica las vence después.
import { DURACION_FRANJA_MIN } from '../domain/reserva/reserva';
import type { Prisma } from '../generated/prisma/client';
import { semillasDeAnticipacion, type CurvaTabulada } from './anticipacion';
import { crearAzar } from './azar';
import type { ComensalGenerado } from './personas';
import { generarOperativa } from './operativa';
import { instanteBA, sumarDias } from './reloj';
import type { EstructuraSucursal } from './tipos';

export const DIAS_FUTUROS = 30;
const DURACION_MS = DURACION_FRANJA_MIN * 60_000;

// Descarta, en orden de `creadaEn`, la reserva que choca por mesa o por comensal con una ya
// aceptada (la más nueva pierde). Se mira en todas las sucursales a la vez.
function sinChoques(reservas: Prisma.ReservaCreateManyInput[]): Prisma.ReservaCreateManyInput[] {
  const ms = (r: Prisma.ReservaCreateManyInput): number => (r.inicio as Date).getTime();
  const ordenadas = [...reservas].sort(
    (a, b) => (a.creadaEn as Date).getTime() - (b.creadaEn as Date).getTime() || ms(a) - ms(b),
  );
  const tomados = new Map<string, number[]>();
  const choca = (clave: string, inicio: number): boolean =>
    (tomados.get(clave) ?? []).some((otro) => Math.abs(otro - inicio) < DURACION_MS);
  const anotar = (clave: string, inicio: number): void => {
    const lista = tomados.get(clave);
    if (lista) lista.push(inicio);
    else tomados.set(clave, [inicio]);
  };
  const aceptadas = new Set<Prisma.ReservaCreateManyInput>();
  for (const r of ordenadas) {
    const mesa = `m|${r.mesaId}`;
    const comensal = `c|${r.comensalId}`;
    if (choca(mesa, ms(r)) || choca(comensal, ms(r))) continue;
    anotar(mesa, ms(r));
    anotar(comensal, ms(r));
    aceptadas.add(r);
  }
  // Se devuelven en el orden original del generador.
  return reservas.filter((r) => aceptadas.has(r));
}

export function generarReservasFuturas(
  semilla: number,
  sucursales: EstructuraSucursal[],
  comensales: ComensalGenerado[],
  hoy: string,
  curva?: CurvaTabulada,
): Prisma.ReservaCreateManyInput[] {
  const semillas = semillasDeAnticipacion(semilla);
  const dias = Array.from({ length: DIAS_FUTUROS }, (_, i) => sumarDias(hoy, i + 1));
  // De la salida solo se usan las reservas: ni cuentas, ni pedidos, ni pagos, ni alertas.
  const { filas } = generarOperativa(crearAzar(semillas.futuras), sucursales, comensales, dias, {
    curva,
    azarAnticipacion: crearAzar((semillas.futuras ^ 0x9e3779b9) >>> 0),
    tendenciaFinal: true,
  });
  const hoyMs = instanteBA(hoy, '00:00').getTime();
  const vigentes = filas.reserva
    // Ya estarían tomadas hoy, y las canceladas, no antes de hoy.
    .filter(
      (r) =>
        (r.creadaEn as Date).getTime() < hoyMs &&
        (r.canceladaEn == null || (r.canceladaEn as Date).getTime() >= hoyMs),
    )
    .map((r) => ({ ...r, estado: 'PENDIENTE' as const, canceladaEn: null }));
  return sinChoques(vigentes);
}
