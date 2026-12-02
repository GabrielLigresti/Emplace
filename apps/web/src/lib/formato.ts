import { ETIQUETA_UNIDAD, type UnidadBase, type UnidadMedida } from '@pgim/shared';

const pesos = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 2,
});

const numero = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });

const lista = new Intl.ListFormat('es', { type: 'conjunction' });

export const formatoLista = (elementos: string[]) => lista.format(elementos);

export const formatoPesos = (valor: number) => pesos.format(valor);

const pesosFinos = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 4,
});

// Para costos por gramo o mililitro, que suelen ser fracciones de peso: con 2
// decimales $0,015 se leería $0,02.
export const formatoPesosUnitario = (valor: number) =>
  Math.abs(valor) < 1 ? pesosFinos.format(valor) : pesos.format(valor);

const pesosEnteros = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 0,
});

// Para totales y estimaciones, donde los centavos no aportan.
export const formatoPesosEnteros = (valor: number) => pesosEnteros.format(valor);

export const formatoCantidad = (valor: number, unidad?: UnidadMedida) =>
  unidad ? `${numero.format(valor)} ${ETIQUETA_UNIDAD[unidad]}` : numero.format(valor);

const decimales2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const enteros = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

// Cantidad en unidad base para leer: kg o l desde 1000 g o ml, con hasta 2 decimales.
export function formatoCantidadLegible(cantidad: number, unidadBase?: UnidadBase): string {
  if (unidadBase === 'UNIDAD' || unidadBase === undefined)
    return formatoCantidad(cantidad, unidadBase);
  if (Math.abs(cantidad) >= 1000) {
    return `${decimales2.format(cantidad / 1000)} ${unidadBase === 'GRAMO' ? 'kg' : 'l'}`;
  }
  return `${enteros.format(cantidad)} ${unidadBase === 'GRAMO' ? 'g' : 'ml'}`;
}

// Los inputs numéricos se manejan como texto; vacío o inválido es NaN y lo
// rechaza la validación de la API con su mensaje.
export const aNumero = (texto: string) =>
  texto.trim() === '' ? Number.NaN : Number(texto.replace(',', '.'));

export const NOMBRE_UNIDAD: Record<UnidadMedida, string> = {
  GRAMO: 'Gramos (g)',
  KILOGRAMO: 'Kilogramos (kg)',
  MILILITRO: 'Mililitros (ml)',
  LITRO: 'Litros (l)',
  UNIDAD: 'Unidades',
};

// Nombre completo en singular, para "Costo por litro": "l" se confunde con un 1.
export const UNIDAD_SINGULAR: Record<UnidadMedida, string> = {
  GRAMO: 'gramo',
  KILOGRAMO: 'kilogramo',
  MILILITRO: 'mililitro',
  LITRO: 'litro',
  UNIDAD: 'unidad',
};

// "AAAA-MM-DD" → "21/09/2026", sin pasar por Date para que la zona horaria no corra el día.
export const formatoFecha = (fecha: string) => fecha.split('-').reverse().join('/');

const ZONA_ARGENTINA = 'America/Argentina/Buenos_Aires';

const hora = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA_ARGENTINA,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const diaYHora = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA_ARGENTINA,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const diaLargo = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA_ARGENTINA,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

// "AAAA-MM-DD" → "Hoy, martes 3 de noviembre", "Mañana, …" o "Jueves 5 de noviembre".
export function formatoDiaRelativo(fecha: string, hoy: string): string {
  const dia = diaLargo.format(new Date(`${fecha}T12:00:00-03:00`)).replace(',', '');
  if (fecha === hoy) return `Hoy, ${dia}`;
  if (fecha === sumarDias(hoy, 1)) return `Mañana, ${dia}`;
  return dia.charAt(0).toUpperCase() + dia.slice(1);
}

// Instantes ISO (UTC) mostrados en hora de Argentina.
export const formatoHora = (instante: string) => hora.format(new Date(instante));
export const formatoDiaYHora = (instante: string) => diaYHora.format(new Date(instante));

// "AAAA-MM-DD" más n días, sin hora local.
export function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(anio, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

// Espera promedio de un plato, en minutos: "25 min".
export function formatoMinutos(minutos: number): string {
  return `${minutos} min`;
}

// Precio como en la carta: "$ 18.500", sin decimales si el monto es entero.
export function formatoPrecioCarta(monto: number): string {
  const decimales = Number.isInteger(monto) ? 0 : 2;
  return `$ ${monto.toLocaleString('es-AR', {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  })}`;
}

// Texto para buscar sin distinguir acentos ni mayúsculas: "Tiramisú" → "tiramisu".
export function sinAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

// Antigüedad de un instante para los avisos: "recién", "hace 5 min" o "hace 2 h".
export function formatoHace(iso: string, ahora: Date): string {
  const minutos = Math.floor((ahora.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutos < 1) return 'recién';
  if (minutos < 60) return `hace ${minutos} min`;
  return `hace ${Math.floor(minutos / 60)} h`;
}

const millones = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

// Montos grandes en millones, para titulares: 23_000_000 → "$ 23,0 M". Debajo del millón,
// "$ 1,0 M" no distingue nada: se muestra el importe en pesos enteros.
export const formatoMillones = (valor: number) =>
  Math.abs(valor) >= 1_000_000
    ? `$ ${millones.format(valor / 1_000_000)} M`
    : formatoPesosEnteros(valor);

// Cifras para espacios angostos (barras de un gráfico), sin "$" ni la letra "k": 594_000 →
// "594 mil", 1_300_000 → "1,3 M", 850 → "850". El importe exacto va aparte, en texto accesible.
export function formatoCifraCorta(valor: number): string {
  if (Math.abs(valor) < 1000) return String(Math.round(valor));
  const miles = Math.round(valor / 1000);
  return Math.abs(miles) >= 1000 ? `${millones.format(valor / 1_000_000)} M` : `${miles} mil`;
}
