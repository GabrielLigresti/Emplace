import type { EstadoReserva } from '@pgim/shared';
import { diaSemana, diasEntre, type Observacion } from './pronostico';

// Parámetros del pronóstico por reservas: asistencia, curva de anticipación y
// patrón habitual. Funciones puras, sin Prisma ni reloj: "hoy" llega por parámetro.

const DIA_MS = 86_400_000;
const VIDA_MEDIA_DIAS = 56; // 8 semanas

const ASISTENCIA_INICIAL = 0.88;
const PESO_ASISTENCIA = 30;
const PESO_CURVA = 50;
const PESO_NIVEL = 3;
const PESO_FACTOR = 4;
const PESO_DISPERSION = 14;
const DISPERSION_INICIAL = 3;

export interface ReservaPronostico {
  inicio: Date;
  cantidadPersonas: number;
  estado: EstadoReserva;
  creadaEn: Date | null;
  canceladaEn: Date | null;
  lineas: { itemMenuId: string; cantidad: number }[];
}

export type Curva = (dias: number) => number; // decreciente, de 1 a 0

export interface Patron {
  nivel: Map<string, { media: number; varianza: number }>; // por id de franja
  factorDia: number[]; // 0 = domingo
  dispersion: number;
}

// Fracción de las reservas ya tomadas a [días] de anticipación. Fuente: Toast,
// "Restaurant Reservation Trends 2026" (40 % el mismo día, 18 % el día anterior,
// 27 % entre 2 y 7 días, 7 % entre 8 y 14, 6 % entre 15 y 30); los tramos dentro
// del día son estimación propia.
export const CURVA_GENERICA: [dias: number, fraccion: number][] = [
  [0, 1],
  [0.125, 0.85],
  [1, 0.55],
  [2, 0.42],
  [3, 0.33],
  [5, 0.22],
  [7, 0.15],
  [14, 0.06],
  [30, 0],
];

// Valor propio, sin fuente pública: peso relativo de cada día (0 = domingo).
export const FACTOR_DIA_GENERICO = [1, 0.7, 0.75, 0.85, 1, 1.3, 1.4];

const momento = (r: ReservaPronostico, dias: number) => r.inicio.getTime() - dias * DIA_MS;

// Probabilidad de que una reserva vigente a [dias] de anticipación se concrete.
// Las reservas sin `creadaEn` (anteriores a la migración) no entran.
export function estimarAsistencia(reservas: ReservaPronostico[], dias: number): number {
  let finalizadas = 0;
  let otras = 0; // canceladas después de ese momento y vencidas
  for (const r of reservas) {
    if (r.creadaEn === null) continue;
    const limite = momento(r, dias);
    if (r.creadaEn.getTime() > limite) continue;
    if (r.estado === 'FINALIZADA') finalizadas++;
    else if (r.estado === 'VENCIDA') otras++;
    else if (r.estado === 'CANCELADA' && r.canceladaEn !== null && r.canceladaEn.getTime() > limite)
      otras++;
  }
  return (
    (PESO_ASISTENCIA * ASISTENCIA_INICIAL + finalizadas) / (PESO_ASISTENCIA + finalizadas + otras)
  );
}

function interpolar(tabla: [number, number][], x: number): number {
  if (x <= tabla[0]![0]) return tabla[0]![1];
  for (let i = 1; i < tabla.length; i++) {
    const [x1, y1] = tabla[i]!;
    if (x <= x1) {
      const [x0, y0] = tabla[i - 1]!;
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return tabla.at(-1)![1];
}

// Mezcla la curva genérica con lo observado en las reservas finalizadas.
export function estimarCurva(reservas: ReservaPronostico[]): Curva {
  const finalizadas = reservas.filter((r) => r.estado === 'FINALIZADA' && r.creadaEn !== null);
  const n = finalizadas.length;
  const total = finalizadas.reduce((s, r) => s + r.cantidadPersonas, 0);
  return (dias) => {
    const generica = interpolar(CURVA_GENERICA, dias);
    if (n === 0 || total <= 0) return generica;
    const tomados = finalizadas
      .filter((r) => r.creadaEn!.getTime() <= momento(r, dias))
      .reduce((s, r) => s + r.cantidadPersonas, 0);
    return (PESO_CURVA * generica + n * (tomados / total)) / (PESO_CURVA + n);
  };
}

const peso = (fecha: string, hoy: string) =>
  Math.pow(0.5, Math.max(0, diasEntre(fecha, hoy)) / VIDA_MEDIA_DIAS);

// Nivel por franja, factor por día de la semana y dispersión, con peso
// exponencial a favor de lo reciente. Donde no hay datos vale el inicial.
export function estimarPatron(e: {
  series: Map<string, Observacion[]>; // por franja, sin días cerrados
  inicial: { nivel: Map<string, number>; factorDia: number[] };
  hoy: string;
}): Patron {
  const { series, inicial, hoy } = e;
  const franjas = new Set([...inicial.nivel.keys(), ...series.keys()]);
  const pesadas = new Map(
    [...series].map(([id, obs]) => [
      id,
      obs.map((o) => ({ dia: diaSemana(o.fecha), y: o.valor, w: peso(o.fecha, hoy) })),
    ]),
  );

  // Nivel de una franja dado un juego de factores.
  const nivelCon = (id: string, factores: number[]) => {
    const ini = inicial.nivel.get(id) ?? 0;
    let sy = 0;
    let swf = 0;
    for (const o of pesadas.get(id) ?? []) {
      sy += o.w * o.y;
      swf += o.w * factores[o.dia]!;
    }
    const divisor = PESO_NIVEL + swf;
    return { nivel: divisor > 0 ? (PESO_NIVEL * ini + sy) / divisor : ini, swf };
  };

  // Factor por día: observado contra el nivel previo (con los factores iniciales).
  const nivelPrevio = new Map(
    [...franjas].map((id) => [id, nivelCon(id, inicial.factorDia).nivel]),
  );
  const factorDia = inicial.factorDia.map((ini, d) => {
    let suma = 0;
    let pesos = 0;
    for (const [id, obs] of pesadas) {
      const previo = nivelPrevio.get(id)!;
      if (previo <= 0) continue;
      for (const o of obs) {
        if (o.dia !== d) continue;
        suma += (o.w * o.y) / previo;
        pesos += o.w;
      }
    }
    return (PESO_FACTOR * ini + suma) / (PESO_FACTOR + pesos);
  });

  const niveles = new Map([...franjas].map((id) => [id, nivelCon(id, factorDia)]));

  // Dispersión: cociente entre varianza y media de los residuos.
  let residuos = 0;
  let cantidad = 0;
  for (const [id, obs] of pesadas) {
    const nivel = niveles.get(id)!.nivel;
    for (const o of obs) {
      cantidad++;
      const m = nivel * factorDia[o.dia]!;
      if (m > 0) residuos += (o.y - m) ** 2 / m;
    }
  }
  const dispersion = Math.max(
    1,
    (PESO_DISPERSION * DISPERSION_INICIAL + residuos) / (PESO_DISPERSION + cantidad),
  );

  const nivel = new Map<string, { media: number; varianza: number }>();
  for (const [id, { nivel: media, swf }] of niveles) {
    nivel.set(id, { media, varianza: (dispersion * media) / (PESO_NIVEL + swf) });
  }
  return { nivel, factorDia, dispersion };
}
