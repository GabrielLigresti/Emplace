import { abreEl, minutosFin, minutosInicio, type DiaSemana, type FranjaRef } from '@pgim/shared';
import { horaArgentina } from '../../lib/hora';
import { fechaDe, sumarDias } from '../franjas/franjas';

// Dominio del pronóstico de la semana siguiente: funciones puras, sin Prisma.
// Las fechas son AAAA-MM-DD de Argentina y se comparan como texto.

export interface HorarioServicioDatos {
  id: string;
  nombre: string;
  orden: number;
  horaInicio: string;
  horaFin: string;
}

export interface ItemPronostico {
  id: string;
  nombre: string;
  precio: number;
  // Categoría con receta (`requiereReceta`): lo prepara la cocina.
  deCocina: boolean;
}

export interface Observacion {
  fecha: string;
  valor: number;
}

const redondear2 = (n: number) => Math.round(n * 100) / 100;

// --- Fechas ------------------------------------------------------------

export function diasEntre(desde: string, hasta: string): number {
  return Math.round(
    (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000,
  );
}

export function diaSemana(fecha: string): number {
  return new Date(`${fecha}T00:00:00Z`).getUTCDay();
}

// --- Fecha de servicio y franja ---------------------------------------

export const refDe = (h: HorarioServicioDatos): FranjaRef => ({
  id: h.id,
  nombre: h.nombre,
  orden: h.orden,
});

// Fecha de servicio y franja de una reserva, o null si cae fuera de todo
// horario. Con un horario que cruza la medianoche (horaFin <= horaInicio, salvo
// 00:00, que es 24:00), las horas de después de la medianoche son del servicio
// del día anterior.
export function servicioDeReserva(
  inicio: Date,
  horarios: HorarioServicioDatos[],
): { fecha: string; franja: FranjaRef } | null {
  const fecha = fechaDe(inicio);
  const minuto = minutosInicio(horaArgentina(inicio));
  for (const h of horarios) {
    const desde = minutosInicio(h.horaInicio);
    const hasta = minutosFin(h.horaFin);
    if (hasta > desde) {
      if (minuto >= desde && minuto < hasta) return { fecha, franja: refDe(h) };
    } else if (minuto >= desde) {
      return { fecha, franja: refDe(h) };
    } else if (minuto < hasta) {
      return { fecha: sumarDias(fecha, -1), franja: refDe(h) };
    }
  }
  return null;
}

// --- Semanas y semana siguiente --------------------------------------

// `inicio` es la fecha de servicio de la primera reserva válida (null si no hay)
// y `fin` es ayer; ambos días cuentan.
export function semanasCompletas(inicio: string | null, fin: string): number {
  const dias = inicio === null || inicio > fin ? 0 : diasEntre(inicio, fin) + 1;
  return Math.floor(dias / 7);
}

// El lunes de la semana en la que cae `ahora` (hora de Argentina): un domingo
// a las 23:30 sigue siendo de la semana que termina.
export function lunesDeSemana(ahora: Date): string {
  const hoy = fechaDe(ahora);
  return sumarDias(hoy, -((diaSemana(hoy) + 6) % 7));
}

// El lunes posterior a hoy (si hoy es lunes, el de la semana próxima) y los
// seis días siguientes, sin los días en que la sucursal no abre.
export function semanaSiguiente(
  hoy: Date,
  diasCierre: readonly DiaSemana[] = [],
): { desde: string; fechas: string[] } {
  const hoyLocal = fechaDe(hoy);
  const desde = sumarDias(hoyLocal, (8 - diaSemana(hoyLocal)) % 7 || 7);
  return {
    desde,
    fechas: Array.from({ length: 7 }, (_, i) => sumarDias(desde, i)).filter((f) =>
      abreEl(diasCierre, f),
    ),
  };
}

// --- Ingreso ----------------------------------------------------------

export function ingresoEstimado(
  demanda: { itemMenuId: string; cantidad: number }[],
  items: ItemPronostico[],
): number {
  const precios = new Map(items.map((i) => [i.id, i.precio]));
  return redondear2(demanda.reduce((s, d) => s + d.cantidad * (precios.get(d.itemMenuId) ?? 0), 0));
}
