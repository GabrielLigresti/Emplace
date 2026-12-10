import { CURVA_GENERICA } from '../domain/pronostico/parametros';
import {
  ANTICIPACION_MINIMA_MS,
  escalarCurva,
  semillasDeAnticipacion,
  sortearAnticipacion,
} from './anticipacion';
import { crearAzar } from './azar';

const N = 10_000;

describe('sortearAnticipacion', () => {
  it('la fracción con 3 días o más difiere menos de 0,02 de la curva', () => {
    const azar = crearAzar(11);
    const dias = Array.from({ length: N }, () => sortearAnticipacion(azar));
    for (const [corte, esperado] of [
      [3, 0.33],
      [7, 0.15],
      [14, 0.06],
    ] as const) {
      const parte = dias.filter((d) => d >= corte).length / N;
      expect(Math.abs(parte - esperado)).toBeLessThan(0.02);
    }
  });

  it('nunca baja del mínimo ni pasa del último punto de la curva', () => {
    const azar = crearAzar(3);
    for (let i = 0; i < N; i++) {
      const d = sortearAnticipacion(azar);
      expect(d * 86_400_000).toBeGreaterThanOrEqual(ANTICIPACION_MINIMA_MS);
      expect(d).toBeLessThanOrEqual(30);
    }
  });

  it('con la curva a la mitad, las anticipaciones son más cortas', () => {
    const media = (curva: typeof CURVA_GENERICA) => {
      const azar = crearAzar(5);
      return Array.from({ length: N }, () => sortearAnticipacion(azar, curva)).reduce(
        (a, b) => a + b,
        0,
      );
    };
    expect(media(escalarCurva(CURVA_GENERICA, 0.5))).toBeLessThan(media(CURVA_GENERICA));
    expect(media(escalarCurva(CURVA_GENERICA, 2))).toBeGreaterThan(media(CURVA_GENERICA));
  });

  it('misma semilla, misma salida', () => {
    const una = () => {
      const azar = crearAzar(9);
      return Array.from({ length: 50 }, () => sortearAnticipacion(azar));
    };
    expect(una()).toEqual(una());
  });
});

describe('semillasDeAnticipacion', () => {
  it('da semillas distintas entre sí y de la principal', () => {
    const s = semillasDeAnticipacion(20261127);
    expect(new Set([20261127, s.historial, s.futuras]).size).toBe(3);
  });
});
