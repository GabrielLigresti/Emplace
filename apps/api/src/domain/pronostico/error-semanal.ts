import { abreEl } from '@pgim/shared';
import { fechaDe, sumarDias } from '../franjas/franjas';
import type { ReservaPronostico } from './parametros';
import { pronosticarPorReservas, type ContextoPronostico } from './por-reservas';
import { diaSemana, servicioDeReserva } from './pronostico';

// Error del total semanal: se reconstruye lo que se sabía a las 00:00 del lunes
// (hora de Argentina), se pronostica la semana y se compara con lo que pasó.
// Función pura: `ahora` llega por parámetro.

const SEMANAS_A_EVALUAR = 4;
const SEMANAS_MINIMAS = 2;
const DIAS_HISTORIAL = 26 * 7;
const TOPE = 999.99;

const lunesDe = (fecha: string) => sumarDias(fecha, -((diaSemana(fecha) + 6) % 7));

// Las reservas tal como estaban en el corte `t`: lo anterior es historial; lo
// posterior solo entra si ya estaba tomado y, si se canceló, después del corte.
export function fotoA(reservas: ReservaPronostico[], t: Date): ReservaPronostico[] {
  const foto: ReservaPronostico[] = [];
  for (const r of reservas) {
    if (r.inicio.getTime() < t.getTime()) {
      foto.push(r);
      continue;
    }
    if (r.creadaEn === null || r.creadaEn.getTime() > t.getTime()) continue;
    if (
      r.estado === 'CANCELADA' &&
      (r.canceladaEn === null || r.canceladaEn.getTime() <= t.getTime())
    )
      continue;
    foto.push({ ...r, estado: 'PENDIENTE', canceladaEn: null, lineas: [] });
  }
  return foto;
}

// Porcentaje con 2 decimales, o null si hay menos de 2 semanas evaluables o lo
// real suma 0.
export function errorSemanal(c: ContextoPronostico, ahora: Date): number | null {
  const hoy = fechaDe(ahora);
  const desde = sumarDias(hoy, -DIAS_HISTORIAL);

  // Fecha de servicio de las finalizadas de la sucursal, y semanas sin fecha de alta.
  const finalizadas: { fecha: string; personas: number; sinAlta: boolean }[] = [];
  for (const r of c.reservas) {
    if (r.estado !== 'FINALIZADA') continue;
    const s = servicioDeReserva(r.inicio, c.horarios);
    if (!s || s.fecha < desde || s.fecha >= hoy) continue;
    finalizadas.push({
      fecha: s.fecha,
      personas: r.cantidadPersonas,
      sinAlta: r.creadaEn === null,
    });
  }
  if (finalizadas.length === 0) return null;
  const primera = finalizadas.reduce((m, f) => (f.fecha < m ? f.fecha : m), finalizadas[0]!.fecha);

  // Las últimas semanas completas (terminadas antes de hoy), desde la primera con datos.
  const lunesActual = lunesDe(hoy);
  let desvio = 0;
  let real = 0;
  let evaluadas = 0;
  for (let k = 1; k <= SEMANAS_A_EVALUAR; k++) {
    const lunes = sumarDias(lunesActual, -7 * k);
    if (lunes < primera) continue;
    const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
    const enSemana = finalizadas.filter((f) => f.fecha >= lunes && f.fecha <= fechas[6]!);
    // Sin fecha de alta el pronóstico no sabría que ya estaba tomada.
    if (enSemana.some((f) => f.sinAlta)) continue;

    const t = new Date(`${lunes}T00:00:00-03:00`);
    const foto: ContextoPronostico = {
      ...c,
      reservas: fotoA(c.reservas, t),
      reservasRestaurante: fotoA(c.reservasRestaurante, t),
      hermana: c.hermana ? { ...c.hermana, reservas: fotoA(c.hermana.reservas, t) } : null,
    };
    const estimadoSemana = pronosticarPorReservas(foto, fechas, t).reduce(
      (s, f) => s + f.cubiertosEstimados,
      0,
    );
    const realSemana = enSemana
      .filter((f) => abreEl(c.diasCierre, f.fecha))
      .reduce((s, f) => s + f.personas, 0);
    desvio += Math.abs(estimadoSemana - realSemana);
    real += realSemana;
    evaluadas++;
  }
  if (evaluadas < SEMANAS_MINIMAS || real <= 0) return null;
  return Math.round(Math.min(TOPE, (desvio / real) * 100) * 100) / 100;
}
