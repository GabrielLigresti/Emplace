// Distribución de las mesas de un salón de las seeds: filas con el espacio repartido parejo en el
// lienzo, numeradas de izquierda a derecha y de arriba abajo. Reemplaza al primer lugar libre,
// que dejaba todas las mesas juntas en la esquina superior izquierda.
import { LIENZO_SALON, dimensionesMesa } from '@pgim/shared';

// Espacio mínimo entre mesas y contra el borde del lienzo.
const HUECO_MINIMO = 2;
const MESAS_POR_FILA = 4;

const redondear = (n: number): number => Math.round(n * 10) / 10;

// Cuántas mesas van en cada fila: al menos dos filas, hasta 4 mesas por fila, y las primeras
// filas se llevan las que sobran.
function mesasPorFila(total: number): number[] {
  const filas = Math.max(Math.min(total, 2), Math.ceil(total / MESAS_POR_FILA));
  const base = Math.floor(total / filas);
  const sobran = total % filas;
  return Array.from({ length: filas }, (_, i) => base + (i < sobran ? 1 : 0));
}

// Centro de cada mesa (posX/posY), en el mismo orden que las capacidades.
export function distribuirSalon(capacidades: number[]): { posX: number; posY: number }[] {
  const tamanos = capacidades.map((c) => dimensionesMesa(c, false));
  const filas: (typeof tamanos)[] = [];
  let desde = 0;
  for (const n of mesasPorFila(capacidades.length)) {
    filas.push(tamanos.slice(desde, desde + n));
    desde += n;
  }

  const altos = filas.map((f) => Math.max(...f.map((t) => t.alto)));
  const huecoVertical = (LIENZO_SALON.alto - altos.reduce((a, b) => a + b, 0)) / (filas.length + 1);
  if (huecoVertical < HUECO_MINIMO) throw new Error('Las filas de mesas no entran en el salón.');

  const posiciones: { posX: number; posY: number }[] = [];
  let y = huecoVertical;
  filas.forEach((fila, i) => {
    const posY = y + altos[i]! / 2;
    const ancho = fila.reduce((a, t) => a + t.ancho, 0);
    const huecoHorizontal = (LIENZO_SALON.ancho - ancho) / (fila.length + 1);
    if (huecoHorizontal < HUECO_MINIMO) {
      throw new Error(`Las mesas de la fila ${i + 1} no entran en el ancho del salón.`);
    }
    let x = huecoHorizontal;
    for (const t of fila) {
      posiciones.push({ posX: redondear(x + t.ancho / 2), posY: redondear(posY) });
      x += t.ancho + huecoHorizontal;
    }
    y += altos[i]! + huecoVertical;
  });
  return posiciones;
}
