import type { Metricas } from '@pgim/shared';
import { cantidadDias, completarDias, type DiaConVenta } from './diasPeriodo';
import { formatoPesosEnteros } from '../../../lib/formato';

export interface Serie {
  id: string;
  nombre: string;
  // Valor CSS del trazo: siempre un token (`var(--color-…)`).
  color: string;
  // Período anterior: punteada, no cuenta para el mejor día ni para la banda "sin ventas".
  referencia?: boolean;
  // Mismo largo que el período; `monto: null` en los días sin pagos (`cerrado` si la sucursal no abría; la serie de referencia nunca lo marca).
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
      dias: completarDias(desde, hasta, s.porDia, s.diasCierre),
    }));
  }
  return [
    {
      id: 'actual',
      nombre: 'Este período',
      color: COLORES_SUCURSAL[0]!,
      dias: completarDias(desde, hasta, m.ventas.porDia, m.diasCierre),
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
        // Sin días de cierre: la serie se alinea por posición con el período actual, y sus
        // fechas caen en otro día de la semana; sus días sin pagos se leen "sin ventas".
        [],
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

// Un día es "sin ventas registradas" si ninguna serie del período tuvo pagos y al menos una abría:
// un día cerrado sin pagos no es una ausencia de ventas.
export function diaSinVentas(series: Serie[], i: number): boolean {
  const principales = series.filter((s) => !s.referencia);
  return (
    principales.length > 0 &&
    principales.every((s) => s.dias[i]?.monto === null) &&
    principales.some((s) => !s.dias[i]?.cerrado)
  );
}

// Hay días sin ventas registradas en todas las series del período: el gráfico los marca con una banda.
export function hayDiasSinVentas(series: Serie[]): boolean {
  return (series.find((s) => !s.referencia)?.dias ?? []).some((_, i) => diaSinVentas(series, i));
}

// Un día es "cerrado" si todas las series del período lo marcan así: ninguna sucursal abría ni
// vendió. El gráfico lo dibuja con una banda rayada, distinta de la de "sin ventas registradas".
export function diaCerrado(series: Serie[], i: number): boolean {
  const principales = series.filter((s) => !s.referencia);
  return principales.length > 0 && principales.every((s) => s.dias[i]?.cerrado === true);
}

export function hayDiasCerrados(series: Serie[]): boolean {
  return (series.find((s) => !s.referencia)?.dias ?? []).some((_, i) => diaCerrado(series, i));
}

// Lo que se dice de una serie en un día, para el aviso y el lector de pantalla: el monto, "sin
// ventas" o que la sucursal no abrió. Un día cerrado no lleva el nombre de la serie aparte
// ("Este período cerrado" se leería como que el período terminó).
export function descripcionDia(
  serie: Serie,
  dia: DiaConVenta | undefined,
): { nombre: string | null; valor: string } {
  if (dia?.monto == null && dia?.cerrado) {
    return {
      nombre: null,
      valor: serie.id === 'actual' ? 'Sucursal cerrada' : `${serie.nombre} cerrada`,
    };
  }
  return {
    nombre: serie.nombre,
    valor: dia?.monto != null ? formatoPesosEnteros(dia.monto) : 'sin ventas',
  };
}
