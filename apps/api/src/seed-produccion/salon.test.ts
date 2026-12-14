import { entraEnLienzo, rectanguloMesa, seSuperponen } from '@pgim/shared';
import { distribuirSalon } from './salon';

// Salones que cargan las seeds: el grande y el chico de producción (los mismos de la demo) y el
// de la sucursal suelta de la demo.
const SALONES = {
  grande: [2, 2, 4, 4, 4, 6, 6, 8, 2, 4],
  chico: [2, 4, 4, 6, 2, 8],
  suelto: [2, 4, 4, 6],
};

describe('distribuirSalon', () => {
  it.each(Object.entries(SALONES))(
    'reparte el salón %s dentro del lienzo y sin mesas pisadas',
    (_, capacidades) => {
      const rects = distribuirSalon(capacidades).map((p, i) =>
        rectanguloMesa({ capacidad: capacidades[i]!, vertical: false, ...p }),
      );
      expect(rects).toHaveLength(capacidades.length);
      for (const r of rects) expect(entraEnLienzo(r)).toBe(true);
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          expect(seSuperponen(rects[i]!, rects[j]!)).toBe(false);
        }
      }
    },
  );

  it('ocupa todo el lienzo en vez de juntar las mesas en una esquina', () => {
    const posiciones = distribuirSalon(SALONES.chico);
    const xs = posiciones.map((p) => p.posX);
    const ys = posiciones.map((p) => p.posY);
    expect(Math.min(...xs)).toBeLessThan(25);
    expect(Math.max(...xs)).toBeGreaterThan(75);
    expect(Math.min(...ys)).toBeLessThan(20);
    expect(Math.max(...ys)).toBeGreaterThan(40);
  });

  it('numera de izquierda a derecha y de arriba abajo', () => {
    const [m1, m2, m3, m4] = distribuirSalon(SALONES.chico);
    expect(m1!.posX).toBeLessThan(m2!.posX);
    expect(m2!.posX).toBeLessThan(m3!.posX);
    expect(m4!.posY).toBeGreaterThan(m3!.posY);
  });
});
