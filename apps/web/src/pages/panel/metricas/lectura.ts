import {
  abreEl,
  DIAS_SEMANA as DIAS_DE_LA_SEMANA,
  type DiaSemana,
  type Metricas,
  type PlatoVendido,
  type ResumenPeriodo,
  type VentaDia,
} from '@pgim/shared';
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
  // Cambio mínimo (en la unidad elegida) para que no sea "Sin cambios".
  umbral?: number;
}

// Umbrales prácticos de "Sin cambios" (decisión 13): ventas y margen por día, en %; merma sobre
// ventas y ocupación, en puntos.
export const UMBRAL = { ventas: 1, margen: 1, merma: 0.05, ocupacion: 0.3 } as const;

// Caída de las ventas por día con ventas desde la que se avisa (decisión 12).
const CAIDA_VENTAS_ALERTA = 10;

// cambio(120, 100, { masEsMejor: true, unidad: 'porcentaje', decimales: 1 })
//   → { texto: '+20,0 %', tono: 'ok', direccion: 'sube' }
// cambio(8, 10, { masEsMejor: false, unidad: 'puntos', decimales: 0 })
//   → { texto: '−2 puntos', tono: 'ok', direccion: 'baja' }   (menos merma es mejor)
// cambio(100.2, 100, { masEsMejor: true, unidad: 'porcentaje', decimales: 0 })
//   → { texto: 'Sin cambios', tono: 'igual', direccion: 'igual' }  (0,2 % se muestra como 0)
// cambio(100.8, 100, { …, decimales: 1, umbral: UMBRAL.ventas }) → 'Sin cambios' (0,8 < 1 %)
// cambio(50, 0, …) o cambio(50, null, …) → null: sin base no hay variación relativa.
export function cambio(
  actual: number,
  anterior: number | null,
  { masEsMejor, unidad, decimales, umbral = 0 }: OpcionesCambio,
): Cambio | null {
  if (anterior === null) return null;
  if (unidad === 'porcentaje' && anterior === 0) return null;
  const diferencia =
    unidad === 'porcentaje' ? ((actual - anterior) / anterior) * 100 : actual - anterior;
  const mostrado = redondear(diferencia, decimales);
  if (mostrado === 0 || Math.abs(diferencia) < umbral) {
    return { texto: 'Sin cambios', tono: 'igual', direccion: 'igual' };
  }
  const sube = mostrado > 0;
  const signo = sube ? '+' : '−';
  const magnitud = decimal(Math.abs(mostrado), decimales);
  const texto =
    unidad === 'porcentaje'
      ? `${signo}${magnitud} %`
      : `${signo}${magnitud} ${Math.abs(mostrado) === 1 ? 'punto' : 'puntos'}`;
  return { texto, tono: sube === masEsMejor ? 'ok' : 'warn', direccion: sube ? 'sube' : 'baja' };
}

// --- Promedio por día con ventas (decisión 10) ---

// Ventas y margen divididos por los días con pagos aprobados: es lo que se compara entre
// períodos, para que un día sin ventas registradas no parezca una caída. `null` sin días con
// ventas. El margen es null si ningún plato vendido tiene costo.
// { ventas: 700, margen: 300, diasConVentas: 5, … } → { ventas: 140, margen: 60 }
export function porDiaConVentas(
  resumen: Pick<ResumenPeriodo, 'ventas' | 'margen' | 'diasConVentas'>,
): { ventas: number; margen: number | null } | null {
  if (resumen.diasConVentas <= 0) return null;
  return {
    ventas: resumen.ventas / resumen.diasConVentas,
    margen: resumen.margen === null ? null : resumen.margen / resumen.diasConVentas,
  };
}

// Variación de las ventas por día con ventas; null si algún período no tiene días con ventas.
function cambioVentasPorDia(actual: ResumenPeriodo, anterior: ResumenPeriodo): Cambio | null {
  const ahora = porDiaConVentas(actual);
  const antes = porDiaConVentas(anterior);
  if (!ahora || !antes) return null;
  return cambio(ahora.ventas, antes.ventas, {
    masEsMejor: true,
    unidad: 'porcentaje',
    decimales: 0,
    umbral: UMBRAL.ventas,
  });
}

// --- Alertas de un resumen contra su período anterior ---

export interface Alerta {
  tipo: 'ventas' | 'merma' | 'margen' | 'ocupacion';
  // Oración completa, con la magnitud: "La merma subió 1,00 punto: 4,00 % de las ventas (era 3,00 %)."
  completa: string;
  // Para armar frases con sucursal: "subió la merma" + "+1,00 punto".
  accion: string;
  magnitud: string;
  // "subió la merma (+1,00 punto)", para anteponer una sucursal: "En Flores …".
  corta: string;
  // Para ordenar: pesos en juego (ventas y merma/margen) o puntos (ocupación).
  impacto: number;
}

const sobreVentas = (valor: number, ventas: number) => (ventas > 0 ? (valor / ventas) * 100 : null);

const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

// Orden de importancia: caída de ventas, después merma y margen por impacto en pesos, y al
// final la ocupación.
const RANGO: Record<Alerta['tipo'], number> = { ventas: 0, merma: 1, margen: 1, ocupacion: 2 };

const porImportancia = (a: { tipo: Alerta['tipo']; impacto: number }, b: typeof a) =>
  RANGO[a.tipo] - RANGO[b.tipo] || b.impacto - a.impacto;

// Todas las alertas que aplican, ordenadas por importancia (decisión 12). Cada una lleva su
// magnitud. `ventasDelPeriodo` convierte los puntos de merma y margen en pesos para ordenarlas.
// Compara los valores redondeados a lo que se muestra, así que un cambio invisible no alerta.
// Ventas por día 100 → 80 (−20 %), merma 3 % → 4 % de $ 1.000.000, ocupación 50 → 45:
//   [ventas "Las ventas por día con ventas bajaron 20 %.", merma "La merma subió 1,00 punto: …",
//    ocupación "La ocupación bajó 5,0 puntos."]
export function alertas(
  actual: ResumenPeriodo,
  anterior: ResumenPeriodo | null,
  ventasDelPeriodo: number,
): Alerta[] {
  if (!anterior) return [];
  const lista: Alerta[] = [];

  const ventas = cambioVentasPorDia(actual, anterior);
  const ahora = porDiaConVentas(actual);
  const antes = porDiaConVentas(anterior);
  if (ventas && ahora && antes && ventas.direccion === 'baja') {
    const caida = ((antes.ventas - ahora.ventas) / antes.ventas) * 100;
    if (caida >= CAIDA_VENTAS_ALERTA) {
      const magnitud = ventas.texto;
      lista.push({
        tipo: 'ventas',
        completa: `Las ventas por día con ventas bajaron ${decimal(redondear(caida, 0), 0)} %.`,
        accion: 'bajaron las ventas por día',
        magnitud,
        corta: `bajaron las ventas por día (${magnitud})`,
        impacto: (antes.ventas - ahora.ventas) * actual.diasConVentas,
      });
    }
  }

  const mermaActual = sobreVentas(actual.merma, actual.ventas);
  const mermaAnterior = sobreVentas(anterior.merma, anterior.ventas);
  if (mermaActual !== null && mermaAnterior !== null) {
    const c = cambio(mermaActual, mermaAnterior, {
      masEsMejor: false,
      unidad: 'puntos',
      decimales: 2,
      umbral: UMBRAL.merma,
    });
    if (c?.direccion === 'sube') {
      lista.push({
        tipo: 'merma',
        completa: `La merma subió ${c.texto.slice(1)}: ${decimal(mermaActual, 2)} % de las ventas (era ${decimal(mermaAnterior, 2)} %).`,
        accion: 'subió la merma',
        magnitud: c.texto,
        corta: `subió la merma (${c.texto})`,
        impacto: ((mermaActual - mermaAnterior) * ventasDelPeriodo) / 100,
      });
    }
  }

  // El margen se compara en puntos enteros, como se muestra.
  const margenActual = actual.margen === null ? null : sobreVentas(actual.margen, actual.ventas);
  const margenAnterior =
    anterior.margen === null ? null : sobreVentas(anterior.margen, anterior.ventas);
  if (margenActual !== null && margenAnterior !== null) {
    const mostradoActual = redondear(margenActual, 0);
    const mostradoAnterior = redondear(margenAnterior, 0);
    const c = cambio(mostradoActual, mostradoAnterior, {
      masEsMejor: true,
      unidad: 'puntos',
      decimales: 0,
    });
    if (c?.direccion === 'baja') {
      lista.push({
        tipo: 'margen',
        completa: `El margen sobre las ventas bajó ${c.texto.slice(1)}: ${decimal(mostradoActual, 0)} % (era ${decimal(mostradoAnterior, 0)} %).`,
        accion: 'bajó el margen',
        magnitud: c.texto,
        corta: `bajó el margen (${c.texto})`,
        impacto: ((mostradoAnterior - mostradoActual) * ventasDelPeriodo) / 100,
      });
    }
  }

  const ocupacionActual = actual.ocupacion.porcentaje;
  const ocupacionAnterior = anterior.ocupacion.porcentaje;
  if (ocupacionActual !== null && ocupacionAnterior !== null) {
    const c = cambio(ocupacionActual, ocupacionAnterior, {
      masEsMejor: true,
      unidad: 'puntos',
      decimales: 1,
      umbral: UMBRAL.ocupacion,
    });
    if (c?.direccion === 'baja') {
      lista.push({
        tipo: 'ocupacion',
        completa: `La ocupación bajó ${c.texto.slice(1)}.`,
        accion: 'bajó la ocupación',
        magnitud: c.texto,
        corta: `bajó la ocupación (${c.texto})`,
        impacto: ocupacionAnterior - ocupacionActual,
      });
    }
  }

  return lista.sort(porImportancia);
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

// Días abiertos del período y cuántos de ellos no tuvieron pagos. Un día cerrado sin pagos no es
// "sin ventas"; uno con pagos cuenta como abierto aunque su día de la semana figure como cerrado.
// Período lun 02 a dom 08, cierra los lunes, pagos el martes y el miércoles → { abiertos: 6, sinVentas: 4 }
export function diasSinVentas(
  periodo: { desde: string; hasta: string },
  porDia: VentaDia[],
  diasCierre: readonly DiaSemana[],
): { abiertos: number; sinVentas: number } {
  const conPagos = new Set(porDia.filter((d) => d.monto > 0).map((d) => d.fecha));
  let abiertos = 0;
  let sinVentas = 0;
  for (let t = Date.parse(`${periodo.desde}T00:00:00Z`); ; t += MS_DIA) {
    const fecha = new Date(t).toISOString().slice(0, 10);
    if (fecha > periodo.hasta) break;
    if (conPagos.has(fecha)) abiertos += 1;
    else if (abreEl(diasCierre, fecha)) {
      abiertos += 1;
      sinVentas += 1;
    }
  }
  return { abiertos, sinVentas };
}

const SIN_ALERTAS: ParteVeredicto = { texto: 'Sin alertas en margen, merma ni ocupación.' };

export interface Veredicto {
  // Ventas y comparación; en "Todas", también quién creció más y cuánto aporta.
  principal: ParteVeredicto[];
  // Línea aparte: días sin ventas registradas y la primera alerta. Vacía si no hay nada que decir.
  detalle: ParteVeredicto[];
}

// Veredicto de la pantalla en dos partes, en partes de texto para armar el JSX sin HTML en strings.
// Las ventas se comparan por día con ventas (decisión 10).
// Una sucursal, con ventas y comparación:
//   principal: "Barracas vendió $ 1.200.000, un 20 % más que los 30 días anteriores."
//   (en partes: [{ texto: 'Barracas vendió ' }, { texto: '$ 1.200.000', enfasis: true }, { texto: ', un ' },
//    { texto: '20 % más', enfasis: true }, { texto: ' que los 30 días anteriores.' }])
//   detalle: "2 de 7 días sin ventas registradas. La ocupación bajó 3,0 puntos." (la alerta con tono warn)
// Con días sin ventas: principal "… un 12 % menos por día con ventas que los 7 días anteriores."
// Sin período anterior: principal "Barracas vendió $ 1.200.000. No hay un período anterior para comparar."
// Período anterior sin ventas: "Barracas vendió $ 1.200.000. En los 30 días anteriores no hubo ventas
//   registradas." (la ocupación se evalúa igual)
// Sin ventas: principal "Barracas no registró ventas en este período." y detalle vacío.
// Todas: principal "Las 2 sucursales vendieron $ 8.384.195, un 25 % menos …; Palermo creció más (…) y aporta el …"
//   detalle: "Bajó la ocupación en las dos (−2,2 puntos)." (o "En San Telmo bajó la ocupación (−3,0 puntos).")
export function veredicto(m: Metricas, vista: VistaVeredicto): Veredicto {
  const todas = vista.sucursalId === null && m.porSucursal !== null;
  const { actual, anterior } = m.resumen;
  const dias = diasDelPeriodo(m.periodoAnterior);
  const comparacion = anterior ? cambioVentasPorDia(actual, anterior) : null;

  const sujeto = todas
    ? `Las ${m.porSucursal!.length} sucursales`
    : (m.alcance.sucursales.find((s) => s.id === vista.sucursalId)?.nombre ??
      m.alcance.sucursales[0]?.nombre ??
      'La sucursal');

  if (actual.ventas <= 0) {
    return {
      principal: [
        { texto: `${sujeto} no ${todas ? 'registraron' : 'registró'} ventas en este período.` },
      ],
      detalle: [],
    };
  }

  const verbo = todas ? ' vendieron ' : ' vendió ';
  const principal: ParteVeredicto[] = [
    { texto: sujeto + verbo },
    { texto: formatoPesosEnteros(actual.ventas), enfasis: true },
  ];

  const detalle: ParteVeredicto[] = [];
  const sinPagos = diasSinVentas(m.periodo, m.ventas.porDia, m.diasCierre);
  if (sinPagos.sinVentas > 0) {
    detalle.push({
      texto: `${sinPagos.sinVentas} de ${sinPagos.abiertos} días sin ventas registradas.`,
    });
  }

  // Sin período anterior no hay alertas que dar. Si el anterior existe pero no tuvo ventas, no hay
  // variación de ventas, pero la ocupación se evalúa igual.
  if (!anterior) {
    principal.push({ texto: '. No hay un período anterior para comparar.' });
    return { principal, detalle };
  }
  if (!comparacion) {
    principal.push({ texto: `. En los ${dias} días anteriores no hubo ventas registradas.` });
  } else {
    // El total real y la variación por día coinciden cuando ambos períodos tienen los mismos días
    // con ventas; si no, se aclara que la comparación es por día.
    const porDia = anterior.diasConVentas !== actual.diasConVentas ? ' por día con ventas' : '';
    if (comparacion.direccion === 'igual') {
      principal.push({ texto: `, igual${porDia} que los ${dias} días anteriores.` });
    } else {
      const magnitud = comparacion.texto.slice(1);
      principal.push(
        { texto: ', un ' },
        {
          texto: `${magnitud} ${comparacion.direccion === 'sube' ? 'más' : 'menos'}`,
          enfasis: true,
        },
      );
      const lider = todas ? sucursalQueMasCrecio(m) : null;
      if (lider) {
        principal.push(
          { texto: `${porDia} que los ${dias} días anteriores; ${lider.nombre} creció más (` },
          { texto: `${decimal(lider.crecimiento, 0)} %`, enfasis: true },
          { texto: `) y aporta el ${decimal(lider.aporte, 0)} %.` },
        );
      } else {
        principal.push({ texto: `${porDia} que los ${dias} días anteriores.` });
      }
    }
  }

  if (detalle.length) detalle.push({ texto: ' ' });
  detalle.push(segundaOracion(m, todas));
  return { principal, detalle };
}

function segundaOracion(m: Metricas, todas: boolean): ParteVeredicto {
  const { actual, anterior } = m.resumen;
  // La caída de ventas del total ya es la primera oración: acá solo entran las demás.
  const deTotal = alertas(actual, anterior, actual.ventas).filter((a) => a.tipo !== 'ventas');
  if (!todas) {
    return deTotal[0] ? { texto: deTotal[0].completa, tono: 'warn' } : SIN_ALERTAS;
  }

  const sucursales = m.porSucursal ?? [];
  const porSucursal = sucursales.map((s) => ({
    nombre: s.sucursal.nombre,
    lista: alertas(s.actual, s.anterior, s.actual.ventas),
  }));

  // Candidatas: una por tipo que aplica a todas las sucursales ("en las dos") y, del resto, las
  // de cada sucursal. Gana la más importante. Las ventas nunca arman "en las dos": la caída del
  // total ya está en la primera oración y su magnitud no es la de ninguna sucursal; solo entra la
  // de una sucursal puntual, con su magnitud.
  const candidatas: { tipo: Alerta['tipo']; impacto: number; texto: string }[] = [];
  const tipos = new Set(porSucursal.flatMap((s) => s.lista.map((a) => a.tipo)));
  for (const tipo of tipos) {
    const delTipo = porSucursal.flatMap((s) => {
      const a = s.lista.find((x) => x.tipo === tipo);
      return a ? [{ nombre: s.nombre, alerta: a }] : [];
    });
    if (tipo !== 'ventas' && delTipo.length === sucursales.length && sucursales.length >= 2) {
      const referencia = deTotal.find((a) => a.tipo === tipo) ?? delTipo[0]!.alerta;
      const cuantas = sucursales.length === 2 ? 'las dos' : 'todas';
      const impactos = delTipo.map((a) => a.alerta.impacto);
      candidatas.push({
        tipo,
        // Pesos se suman; la ocupación (puntos) se ordena por el máximo, no por la suma.
        impacto: tipo === 'ocupacion' ? Math.max(...impactos) : impactos.reduce((x, y) => x + y, 0),
        texto: `${mayuscula(referencia.accion)} en ${cuantas} (${referencia.magnitud}).`,
      });
    } else {
      for (const d of delTipo) {
        candidatas.push({
          tipo,
          impacto: d.alerta.impacto,
          texto: `En ${d.nombre} ${d.alerta.corta}.`,
        });
      }
    }
  }
  candidatas.sort(porImportancia);
  if (candidatas[0]) return { texto: candidatas[0].texto, tono: 'warn' };
  return deTotal[0] ? { texto: deTotal[0].completa, tono: 'warn' } : SIN_ALERTAS;
}

// Sucursal con mayor crecimiento de ventas por día con ventas (solo si creció) y su aporte
// al total.
function sucursalQueMasCrecio(
  m: Metricas,
): { nombre: string; crecimiento: number; aporte: number } | null {
  let mejor: { nombre: string; crecimiento: number; aporte: number } | null = null;
  for (const s of m.porSucursal ?? []) {
    if (!s.anterior) continue;
    const ahora = porDiaConVentas(s.actual);
    const antes = porDiaConVentas(s.anterior);
    if (!ahora || !antes || antes.ventas <= 0) continue;
    const crecimiento = ((ahora.ventas - antes.ventas) / antes.ventas) * 100;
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

export interface PlatoMarcado {
  itemMenuId: string;
  // Criterio visible: "Deja $ 4.016 por unidad; la mediana de Bebidas es $ 5.200".
  margenUnitario: number;
  mediana: number;
  categoria: string;
}

// Platos entre los 3 con más unidades que dejan por unidad menos que la mediana de su categoría
// (decisión 15). Solo cuenta con al menos 3 platos con costo en la categoría; los platos sin
// costo o sin categoría no se marcan.
// Bebidas con margen 100/400/500/900 (50/40/30/5 unidades) → mediana 450 → marca los de 100 y 400,
// con { margenUnitario: 100, mediana: 450, categoria: 'Bebidas' }.
export function vendeMuchoDejaPoco(platos: PlatoVendido[]): PlatoMarcado[] {
  const porCategoria = new Map<string, number[]>();
  for (const p of platos) {
    if (!p.categoria || p.margenUnitario === null) continue;
    porCategoria.set(p.categoria.id, [
      ...(porCategoria.get(p.categoria.id) ?? []),
      p.margenUnitario,
    ]);
  }
  return [...platos]
    .sort((a, b) => b.unidades - a.unidades)
    .slice(0, 3)
    .flatMap((p) => {
      const margenes = p.categoria ? porCategoria.get(p.categoria.id) : undefined;
      if (!p.categoria || p.margenUnitario === null || !margenes || margenes.length < 3) return [];
      const corte = mediana(margenes);
      return p.margenUnitario < corte
        ? [
            {
              itemMenuId: p.itemMenuId,
              margenUnitario: p.margenUnitario,
              mediana: corte,
              categoria: p.categoria.nombre,
            },
          ]
        : [];
    });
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

// Qué días de la semana (lunes a domingo) se muestran como "Cerrado": los de cierre sin ventas
// en el período. Si un día de cierre tiene pagos (historial reclasificado), la venta gana.
export function diasSemanaCerrados(
  promedios: (number | null)[],
  diasCierre: readonly DiaSemana[],
): boolean[] {
  return promedios.map((p, i) => p === null && diasCierre.includes(DIAS_DE_LA_SEMANA[i]!));
}
