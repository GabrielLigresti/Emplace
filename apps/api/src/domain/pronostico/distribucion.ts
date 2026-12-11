// Distribución de la demanda de un ítem o una franja: media y varianza.
// Con sobredispersión (varianza > media) se modela con binomial negativa.

const MEDIA_NORMAL = 500;

// Coeficientes de mayor a menor grado.
const polinomio = (coeficientes: number[], x: number) =>
  coeficientes.reduce((suma, c) => suma * x + c, 0);

// Inversa de la normal estándar (Acklam), suficiente para redondear a enteros.
function zNormal(p: number): number {
  const a = [
    -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
    2.506628277459239,
  ];
  const b = [
    -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972,
    -13.28068155288572,
  ];
  const c = [
    -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const bajo = 0.02425;
  const cola = (q: number) => polinomio(c, q) / polinomio([...d, 1], q);
  if (p < bajo) return cola(Math.sqrt(-2 * Math.log(p)));
  if (p > 1 - bajo) return -cola(Math.sqrt(-2 * Math.log(1 - p)));
  const q = p - 0.5;
  const r = q * q;
  return (polinomio(a, r) * q) / polinomio([...b, 1], r);
}

export class DistribucionDemanda {
  static readonly CERO = new DistribucionDemanda(0, 0);

  constructor(
    readonly media: number,
    readonly varianza: number,
  ) {}

  // Menor entero k >= 0 tal que P(X <= k) >= p.
  cuantil(p: number): number {
    const { media, varianza } = this;
    if (media <= 0) return 0;
    if (varianza <= 0) return Math.round(media);
    if (varianza <= media || media > MEDIA_NORMAL) {
      return Math.max(0, Math.round(media + zNormal(p) * Math.sqrt(varianza)));
    }
    const r = (media * media) / (varianza - media);
    const exito = media / varianza;
    let pmf = Math.pow(exito, r); // P(0)
    let acumulada = pmf;
    let k = 0;
    while (acumulada < p && k < 100000) {
      pmf *= ((k + r) / (k + 1)) * (1 - exito);
      k += 1;
      acumulada += pmf;
    }
    return k;
  }

  sumar(otra: DistribucionDemanda): DistribucionDemanda {
    return new DistribucionDemanda(this.media + otra.media, this.varianza + otra.varianza);
  }
}
