import type { Metricas, PlatoVendido, ResumenPeriodo, VentaDia } from '@pgim/shared';
import { formatoPesosEnteros } from '../../../lib/formato';

// Reglas de lectura de las métricas: funciones puras, sin JSX.

const MS_DIA = 86_400_000;

const decimal = (valor: number, decimales: number) =>
  valor.toLocaleString('es-AR', {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });

const redondear = (valor: number, decimales: number) => {
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
};

// --- Cambio entre dos períodos ---

export type Tono = 'ok' | 'warn' | 'igual';
export type Direccion = 'sube' | 'baja' | 'igual';

export interface Cambio {
  texto: string;
  tono: Tono;
  direccion: Direccion;
}

export interface OpcionesCambio {
  // Subir es mejor (ventas, margen, ocupación) o peor (merma sobre ventas).
  masEsMejor: boolean;
  // 'porcentaje': variación relativa. 'puntos': diferencia entre dos porcentajes.
  unidad: 'porcentaje' | 'puntos';
  decimales: number;
}

// cambio(120, 100, { masEsMejor: true, unidad: 'porcentaje', decimales: 1 })
//   → { texto: '+20,0 %', tono: 'ok', direccion: 'sube' }
// cambio(8, 10, { masEsMejor: false, unidad: 'puntos', decimales: 0 })
//   → { texto: '−2 puntos', tono: 'ok', direccion: 'baja' }   (menos merma es mejor)
// cambio(100.2, 100, { masEsMejor: true, unidad: 'porcentaje', decimales: 0 })
//   → { texto: 'Sin cambios', tono: 'igual', direccion: 'igual' }  (0,2 % se muestra como 0)
// cambio(50, 0, …) o cambio(50, null, …) → null: sin base no hay variación relativa.
export function cambio(
  actual: number,
  anterior: number | null,
  { masEsMejor, unidad, decimales }: OpcionesCambio,
): Cambio | null {
  if (anterior === null) return null;
  if (unidad === 'porcentaje' && anterior === 0) return null;
  const diferencia =
    unidad === 'porcentaje' ? ((actual - anterior) / anterior) * 100 : actual - anterior;
  const mostrado = redondear(diferencia, decimales);
  if (mostrado === 0) return { texto: 'Sin cambios', tono: 'igual', direccion: 'igual' };
  const sube = mostrado > 0;
  const signo = sube ? '+' : '−';
  const magnitud = decimal(Math.abs(mostrado), decimales);
  const texto =
    unidad === 'porcentaje'
      ? `${signo}${magnitud} %`
      : `${signo}${magnitud} ${Math.abs(mostrado) === 1 ? 'punto' : 'puntos'}`;
  return { texto, tono: sube === masEsMejor ? 'ok' : 'warn', direccion: sube ? 'sube' : 'baja' };
}

// --- Alertas de un resumen contra su período anterior ---

export interface Alerta {
  tipo: 'merma' | 'ocupacion' | 'margen';
  // Oración completa: "La merma subió a 4,0 % de las ventas (era 3,0 %)."
  completa: string;
  // Para anteponer una sucursal: "subió la merma" → "en Flores subió la merma".
  corta: string;
}

const sobreVentas = (valor: number, ventas: number) => (ventas > 0 ? (valor / ventas) * 100 : null);

// Primera alerta que aplica, en este orden: merma, ocupación, margen. Compara el valor
// redondeado a lo que se muestra, así que un cambio invisible no alerta.
export function primeraAlerta(
  actual: ResumenPeriodo,
  anterior: ResumenPeriodo | null,
): Alerta | null {
  if (!anterior) return null;

  const mermaActual = sobreVentas(actual.merma, actual.ventas);
  const mermaAnterior = sobreVentas(anterior.merma, anterior.ventas);
  if (
    mermaActual !== null &&
    mermaAnterior !== null &&
    redondear(mermaActual, 2) > redondear(mermaAnterior, 2)
  ) {
    return {
      tipo: 'merma',
      completa: `La merma subió a ${decimal(mermaActual, 2)} % de las ventas (era ${decimal(mermaAnterior, 2)} %).`,
      corta: 'subió la merma',
    };
  }

  const ocupacionActual = actual.ocupacion.porcentaje;
  const ocupacionAnterior = anterior.ocupacion.porcentaje;
  if (ocupacionActual !== null && ocupacionAnterior !== null) {
    const puntos = redondear(ocupacionAnterior - ocupacionActual, 1);
    if (puntos > 0) {
      return {
        tipo: 'ocupacion',
        completa: `La ocupación bajó ${decimal(puntos, 1)} ${puntos === 1 ? 'punto' : 'puntos'}.`,
        corta: 'bajó la ocupación',
      };
    }
  }

  const margenActual = actual.margen === null ? null : sobreVentas(actual.margen, actual.ventas);
  const margenAnterior =
    anterior.margen === null ? null : sobreVentas(anterior.margen, anterior.ventas);
  if (
    margenActual !== null &&
    margenAnterior !== null &&
    redondear(margenActual, 1) < redondear(margenAnterior, 1)
  ) {
    return {
      tipo: 'margen',
      completa: `El margen sobre las ventas bajó a ${decimal(margenActual, 1)} % (era ${decimal(margenAnterior, 1)} %).`,
      corta: 'bajó el margen',
    };
  }

  return null;
}

// --- Veredicto ---

// Parte de una oración: `enfasis` se muestra en negrita; `tono: 'warn'` es una alerta
// (siempre con texto, nunca solo color).
export interface ParteVeredicto {
  texto: string;
  enfasis?: boolean;
  tono?: 'warn';
}

export interface VistaVeredicto {
  // Sucursal elegida, o null para el total del alcance.
  sucursalId: string | null;
}

const diasDelPeriodo = (periodo: { desde: string; hasta: string }) =>
  Math.round(
    (Date.parse(`${periodo.hasta}T00:00:00Z`) - Date.parse(`${periodo.desde}T00:00:00Z`)) / MS_DIA,
  ) + 1;

const SIN_ALERTAS: ParteVeredicto = { texto: 'Sin alertas en margen, merma ni ocupación.' };

// Frase principal de la pantalla, en partes para armar el JSX sin HTML en strings.
// Una sucursal, con ventas y comparación:
//   [{ texto: 'Barracas vendió ' }, { texto: '$ 1.200.000', enfasis: true }, { texto: ', un ' },
//    { texto: '20 % más', enfasis: true }, { texto: ' que los 30 días anteriores.' },
//    { texto: ' ' }, { texto: 'La ocupación bajó 3 puntos.', tono: 'warn' }]
// Sin período anterior: "Barracas vendió $ 1.200.000. No hay un período anterior para comparar."
// Sin ventas: "Barracas no registró ventas en este período."
export function veredicto(m: Metricas, vista: VistaVeredicto): ParteVeredicto[] {
  const todas = vista.sucursalId === null && m.porSucursal !== null;
  const { actual, anterior } = m.resumen;
  const dias = diasDelPeriodo(m.periodoAnterior);
  const comparacion = anterior
    ? cambio(actual.ventas, anterior.ventas, {
        masEsMejor: true,
        unidad: 'porcentaje',
        decimales: 0,
      })
    : null;

  const sujeto = todas
    ? `Las ${m.porSucursal!.length} sucursales`
    : (m.alcance.sucursales.find((s) => s.id === vista.sucursalId)?.nombre ??
      m.alcance.sucursales[0]?.nombre ??
      'La sucursal');

  if (actual.ventas <= 0) {
    return [
      { texto: `${sujeto} no ${todas ? 'registraron' : 'registró'} ventas en este período.` },
    ];
  }

  const verbo = todas ? ' vendieron ' : ' vendió ';
  const partes: ParteVeredicto[] = [
    { texto: sujeto + verbo },
    { texto: formatoPesosEnteros(actual.ventas), enfasis: true },
  ];

  // Sin período anterior no hay alertas que dar: no se agrega la segunda oración.
  if (!comparacion) {
    partes.push({ texto: '. No hay un período anterior para comparar.' });
    return partes;
  } else if (comparacion.direccion === 'igual') {
    partes.push({ texto: `, igual que los ${dias} días anteriores.` });
  } else {
    const magnitud = comparacion.texto.slice(1);
    partes.push(
      { texto: ', un ' },
      { texto: `${magnitud} ${comparacion.direccion === 'sube' ? 'más' : 'menos'}`, enfasis: true },
    );
    if (todas) {
      const lider = sucursalQueMasCrecio(m);
      if (lider) {
        partes.push(
          { texto: ` que los ${dias} días anteriores; ${lider.nombre} creció más (` },
          { texto: `${decimal(lider.crecimiento, 0)} %`, enfasis: true },
          { texto: `) y aporta el ${decimal(lider.aporte, 0)} %.` },
        );
      } else {
        partes.push({ texto: ` que los ${dias} días anteriores.` });
      }
    } else {
      partes.push({ texto: ` que los ${dias} días anteriores.` });
    }
  }

  partes.push({ texto: ' ' }, segundaOracion(m, todas));
  return partes;
}

function segundaOracion(m: Metricas, todas: boolean): ParteVeredicto {
  const { actual, anterior } = m.resumen;
  if (todas) {
    for (const s of m.porSucursal ?? []) {
      const alerta = primeraAlerta(s.actual, s.anterior);
      if (alerta) {
        return { texto: `En ${s.sucursal.nombre} ${alerta.corta}.`, tono: 'warn' };
      }
    }
  }
  const alerta = primeraAlerta(actual, anterior);
  return alerta ? { texto: alerta.completa, tono: 'warn' } : SIN_ALERTAS;
}

// Sucursal con mayor crecimiento de ventas (solo si creció) y su aporte al total.
function sucursalQueMasCrecio(
  m: Metricas,
): { nombre: string; crecimiento: number; aporte: number } | null {
  let mejor: { nombre: string; crecimiento: number; aporte: number } | null = null;
  for (const s of m.porSucursal ?? []) {
    if (!s.anterior || s.anterior.ventas <= 0) continue;
    const crecimiento = ((s.actual.ventas - s.anterior.ventas) / s.anterior.ventas) * 100;
    if (crecimiento <= 0 || (mejor && crecimiento <= mejor.crecimiento)) continue;
    const aporte =
      m.resumen.actual.ventas > 0 ? (s.actual.ventas / m.resumen.actual.ventas) * 100 : 0;
    mejor = { nombre: s.sucursal.nombre, crecimiento, aporte };
  }
  return mejor;
}

// --- Platos ---

function mediana(valores: number[]): number {
  const orden = [...valores].sort((a, b) => a - b);
  const medio = Math.floor(orden.length / 2);
  return orden.length % 2 ? orden[medio]! : (orden[medio - 1]! + orden[medio]!) / 2;
}

// Ids de los platos entre los 3 con más unidades cuyo margen por unidad queda por debajo de
// la mediana de los platos con costo. Los platos sin costo no se marcan.
// Unidades 50/40/30/5, márgenes 100/400/500/900 → mediana 450 → marca los de margen 100 y 400.
export function vendeMuchoDejaPoco(platos: PlatoVendido[]): string[] {
  const conCosto = platos.flatMap((p) => (p.margenUnitario === null ? [] : [p.margenUnitario]));
  if (conCosto.length === 0) return [];
  const corte = mediana(conCosto);
  return [...platos]
    .sort((a, b) => b.unidades - a.unidades)
    .slice(0, 3)
    .filter((p) => p.margenUnitario !== null && p.margenUnitario < corte)
    .map((p) => p.itemMenuId);
}

// --- Día de la semana ---

// Promedio de ventas por día de la semana, lunes a domingo. Solo cuenta los días con ventas
// (un día sin pagos es "sin ventas registradas", no un cero); `null` si ese día de la semana
// no tuvo ninguno. Funciona igual si `porDia` trae o no los días en cero.
// [{ fecha: '2026-11-02', monto: 100 }, { fecha: '2026-11-09', monto: 300 },
//  { fecha: '2026-11-16', monto: 0 }] (lunes) → [200, null, null, null, null, null, null]
export function promedioPorDiaSemana(porDia: VentaDia[]): (number | null)[] {
  const sumas = Array.from({ length: 7 }, () => 0);
  const cuentas = Array.from({ length: 7 }, () => 0);
  for (const { fecha, monto } of porDia) {
    if (monto <= 0) continue;
    const indice = (new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7;
    sumas[indice]! += monto;
    cuentas[indice]! += 1;
  }
  return sumas.map((suma, i) => (cuentas[i]! > 0 ? suma / cuentas[i]! : null));
}
