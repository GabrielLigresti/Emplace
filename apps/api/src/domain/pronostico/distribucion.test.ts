import { DistribucionDemanda } from './distribucion';

const cuantiles = (m: number, v: number) =>
  [0.1, 0.7, 0.85, 0.9].map((p) => new DistribucionDemanda(m, v).cuantil(p));

describe('DistribucionDemanda', () => {
  it('calcula cuantiles con binomial negativa cuando la varianza supera la media', () => {
    expect(cuantiles(11, 33)).toEqual([4, 13, 17, 19]);
    expect(cuantiles(5, 15)).toEqual([1, 6, 9, 10]);
  });

  it('usa la aproximación normal con medias grandes', () => {
    expect(cuantiles(154, 462)).toEqual([127, 165, 176, 182]);
  });

  it('devuelve cero cuando no hay demanda', () => {
    expect(cuantiles(0, 0)).toEqual([0, 0, 0, 0]);
  });

  it('devuelve la media redondeada cuando la varianza es cero', () => {
    expect(cuantiles(8, 0)).toEqual([8, 8, 8, 8]);
  });

  it('usa la normal redondeada, sin bajar de cero, si la varianza no supera la media', () => {
    const q = cuantiles(2, 1);
    expect(q.every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
    expect(cuantiles(1, 1)[0]).toBe(0);
  });

  it('da cuantiles finitos y crecientes con media 2000', () => {
    const q = cuantiles(2000, 6000);
    expect(q.every(Number.isFinite)).toBe(true);
    expect(q).toEqual([...q].sort((a, b) => a - b));
    expect(new Set(q).size).toBe(q.length);
  });

  it('suma medias y varianzas', () => {
    const suma = new DistribucionDemanda(11, 33).sumar(new DistribucionDemanda(5, 15));
    expect(suma.media).toBe(16);
    expect(suma.varianza).toBe(48);
  });
});
