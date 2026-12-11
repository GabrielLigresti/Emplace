// Anticipación de las reservas de la seed: cuántos días antes del turno se tomó cada una.
import { CURVA_GENERICA } from '../domain/pronostico/parametros';

const DIA_MS = 86_400_000;
const MIN_MS = 60_000;
// Ninguna reserva se toma en el mismo instante del turno: `creadaEn < inicio` es estricto.
export const ANTICIPACION_MINIMA_MS = 5 * MIN_MS;

export type CurvaTabulada = [dias: number, fraccion: number][];

// Días de anticipación de una reserva. La curva da la fracción ya tomada a N días (baja con los
// días), así que se sortea por inversa: un número entre 0 y 1 se busca en la curva interpolando.
export function sortearAnticipacion(
  azar: () => number,
  curva: CurvaTabulada = CURVA_GENERICA,
): number {
  const u = azar();
  const primero = curva[0]!;
  const ultimo = curva[curva.length - 1]!;
  let dias: number;
  if (u >= primero[1]) dias = primero[0];
  else if (u <= ultimo[1]) dias = ultimo[0];
  else {
    dias = ultimo[0];
    for (let i = 1; i < curva.length; i++) {
      const [d0, f0] = curva[i - 1]!;
      const [d1, f1] = curva[i]!;
      if (u <= f0 && u >= f1) {
        dias = f0 === f1 ? d1 : d0 + ((u - f0) * (d1 - d0)) / (f1 - f0);
        break;
      }
    }
  }
  return Math.max(dias, ANTICIPACION_MINIMA_MS / DIA_MS);
}

// La misma curva con los días multiplicados (0,5 = la mitad de anticipación, 2 = el doble).
export function escalarCurva(curva: CurvaTabulada, factor: number): CurvaTabulada {
  return curva.map(([dias, fraccion]) => [dias * factor, fraccion]);
}

// Semillas propias del historial y de las futuras, derivadas de la principal: sortear la
// anticipación no corre el azar del resto de los datos.
export function semillasDeAnticipacion(semilla: number): { historial: number; futuras: number } {
  return { historial: (semilla ^ 0x41c10a5e) >>> 0, futuras: (semilla ^ 0x0f07a5e1) >>> 0 };
}
