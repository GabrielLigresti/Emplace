import type { Metricas } from '@pgim/shared';
import { cantidadDias, completarDias, type DiaConVenta } from './diasPeriodo';

export interface Serie {
  id: string;
  nombre: string;
  // Valor CSS del trazo: siempre un token (`var(--color-…)`).
  color: string;
  // Período anterior: punteada, no cuenta para el mejor día ni para la banda "sin ventas".
  referencia?: boolean;
  // Mismo largo que el período; `monto: null` en los días sin pagos.
  dias: DiaConVenta[];
}

// Sin segundo acento: la segunda sucursal va en `ink`; de la tercera en adelante, tonos neutros.
const COLORES_SUCURSAL = [
  'var(--color-accent)',
  'var(--color-ink)',
  'var(--color-meta)',
  'var(--color-control)',
];

// Una sucursal: el período y el anterior punteado. "Todas": una línea por sucursal, sin el anterior.
export function construirSeries(m: Metricas, sucursalId: string): Serie[] {
  const { desde, hasta } = m.periodo;
  if (!sucursalId && m.porSucursal) {
    return m.porSucursal.map((s, i) => ({
      id: s.sucursal.id,
      nombre: s.sucursal.nombre,
      color: COLORES_SUCURSAL[i % COLORES_SUCURSAL.length]!,
      dias: completarDias(desde, hasta, s.porDia),
    }));
  }
  return [
    {
      id: 'actual',
      nombre: 'Este período',
      color: COLORES_SUCURSAL[0]!,
      dias: completarDias(desde, hasta, m.ventas.porDia),
    },
    {
      id: 'anterior',
      nombre: `${cantidadDias(desde, hasta)} días anteriores`,
      color: 'var(--color-control)',
      referencia: true,
      dias: completarDias(
        m.periodoAnterior.desde,
        m.periodoAnterior.hasta,
        m.ventas.porDiaAnterior,
      ),
    },
  ];
}

export interface MejorPunto {
  serie: Serie;
  indice: number;
  fecha: string;
  monto: number;
}

// El día de mayor venta entre las series del período (no el anterior). En "Todas" es el mayor
// punto de cualquier sucursal.
export function mejorPunto(series: Serie[]): MejorPunto | null {
  let mejor: MejorPunto | null = null;
  for (const serie of series) {
    if (serie.referencia) continue;
    serie.dias.forEach((d, indice) => {
      if (d.monto !== null && (!mejor || d.monto > mejor.monto)) {
        mejor = { serie, indice, fecha: d.fecha, monto: d.monto };
      }
    });
  }
  return mejor;
}

// Hay días sin pagos en todas las series del período: el gráfico los marca con una banda.
export function hayDiasSinVentas(series: Serie[]): boolean {
  const principales = series.filter((s) => !s.referencia);
  return (principales[0]?.dias ?? []).some((_, i) =>
    principales.every((s) => s.dias[i]?.monto === null),
  );
}
