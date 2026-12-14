// Reservas pendientes a futuro de la seed de producción: salen del mismo generador que el
// historial, entre mañana y dentro de 30 días, y quedan las que ya estarían tomadas y vigentes
// hoy. Nadie las activa, así que la tarea periódica las vence después.
//
// Con `corte` (el instante de la corrida) arrancan en ese momento, incluido el resto de hoy, y
// quedan las tomadas antes del corte. Los restaurantes de `semanaCompleta` tienen además la
// semana en curso con todo el volumen del generador, como si ya estuviera reservada: es para
// grabar la demo con movimiento en esos días.
import { DURACION_FRANJA_MIN } from '../domain/reserva/reserva';
import type { Prisma } from '../generated/prisma/client';
import { ANTICIPACION_MINIMA_MS, semillasDeAnticipacion, type CurvaTabulada } from './anticipacion';
import { crearAzar } from './azar';
import type { ComensalGenerado } from './personas';
import { generarOperativa } from './operativa';
import { fechaAMs, instanteBA, sumarDias } from './reloj';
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

export interface OpcionesFuturas {
  // Instante de la corrida, en ms. Sin él, el corte es la medianoche de hoy y hoy queda afuera.
  corte?: number;
  // Restaurantes con la semana en curso completa.
  semanaCompleta?: ReadonlySet<string>;
}

// Un minuto antes del corte: la hora de toma de las reservas de la semana completa que el
// generador ubicaría después. Nunca a menos de la anticipación mínima de su inicio.
const MARGEN_TOMA_MS = 60_000;

export function generarReservasFuturas(
  semilla: number,
  sucursales: EstructuraSucursal[],
  comensales: ComensalGenerado[],
  hoy: string,
  curva?: CurvaTabulada,
  opciones: OpcionesFuturas = {},
): Prisma.ReservaCreateManyInput[] {
  const semillas = semillasDeAnticipacion(semilla);
  const conCorte = opciones.corte !== undefined;
  const dias = Array.from({ length: DIAS_FUTUROS + (conCorte ? 1 : 0) }, (_, i) =>
    sumarDias(hoy, conCorte ? i : i + 1),
  );
  // De la salida solo se usan las reservas: ni cuentas, ni pedidos, ni pagos, ni alertas.
  const { filas } = generarOperativa(crearAzar(semillas.futuras), sucursales, comensales, dias, {
    curva,
    azarAnticipacion: crearAzar((semillas.futuras ^ 0x9e3779b9) >>> 0),
    tendenciaFinal: true,
  });
  const corte = opciones.corte ?? instanteBA(hoy, '00:00').getTime();
  const diaDeHoy = new Date(fechaAMs(hoy)).getUTCDay();
  const finDeSemana = instanteBA(sumarDias(hoy, 7 - ((diaDeHoy + 6) % 7)), '00:00').getTime();
  const restauranteDe = new Map(sucursales.map((s) => [s.id, s.restaurante]));
  const completa = (r: Prisma.ReservaCreateManyInput): boolean =>
    (opciones.semanaCompleta?.has(restauranteDe.get(r.sucursalId) ?? '') ?? false) &&
    (r.inicio as Date).getTime() < finDeSemana;
  const vigentes = filas.reserva
    // Empiezan después del corte; no se cancelaron antes de él; ya estaban tomadas, salvo en
    // la semana completa.
    .filter(
      (r) =>
        (r.inicio as Date).getTime() >= corte &&
        (r.canceladaEn == null || (r.canceladaEn as Date).getTime() >= corte) &&
        ((r.creadaEn as Date).getTime() < corte || completa(r)),
    )
    .map((r) => ({
      ...r,
      estado: 'PENDIENTE' as const,
      canceladaEn: null,
      creadaEn: new Date(
        Math.min(
          (r.creadaEn as Date).getTime(),
          corte - MARGEN_TOMA_MS,
          (r.inicio as Date).getTime() - ANTICIPACION_MINIMA_MS,
        ),
      ),
    }));
  return sinChoques(vigentes);
}
