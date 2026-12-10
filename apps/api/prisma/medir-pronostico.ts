// Mide el pronóstico por reservas contra los métodos anteriores sobre los datos de la base.
// Solo lee. Para cada sucursal y cada una de las últimas semanas completas reconstruye lo que se
// sabía el domingo anterior a las 12:00, pronostica la semana y la compara con lo que pasó.
//
//   npx tsx prisma/medir-pronostico.ts [--hoy=AAAA-MM-DD] [--semanas=17]
import { abreEl } from '@pgim/shared';
import { prisma } from '../src/lib/prisma';
import { aperturaRepository } from '../src/repositories/apertura.repository';
import { sumarDias } from '../src/domain/franjas/franjas';
import { fotoA } from '../src/domain/pronostico/error-semanal';
import { pronosticarSemana } from '../src/domain/pronostico/metodos-anteriores';
import type { ReservaPronostico } from '../src/domain/pronostico/parametros';
import {
  pronosticarPorReservas,
  type ContextoPronostico,
} from '../src/domain/pronostico/por-reservas';
import { lunesDeSemana, servicioDeReserva } from '../src/domain/pronostico/pronostico';

const DIA_MS = 86_400_000;

interface Estimado {
  cubiertosEstimados: number;
  limiteInferior: number;
  limiteSuperior: number;
}

// Acumula los errores de un método sobre todas las sucursales y semanas.
class Medida {
  private semana = { desvio: 0, real: 0, sesgo: 0, n: 0 };
  private servicio = { desvio: 0, real: 0, adentro: 0, n: 0 };
  private sinPronostico = 0;

  sumar(estimados: Map<string, Estimado>, reales: Map<string, number>): void {
    if (estimados.size === 0) {
      this.sinPronostico++;
      return;
    }
    let totalEstimado = 0;
    let totalReal = 0;
    for (const [clave, real] of reales) {
      const e = estimados.get(clave);
      const estimado = e?.cubiertosEstimados ?? 0;
      totalEstimado += estimado;
      totalReal += real;
      this.servicio.desvio += Math.abs(estimado - real);
      this.servicio.real += real;
      this.servicio.n++;
      if (e && real >= e.limiteInferior && real <= e.limiteSuperior) this.servicio.adentro++;
    }
    this.semana.desvio += Math.abs(totalEstimado - totalReal);
    this.semana.sesgo += totalEstimado - totalReal;
    this.semana.real += totalReal;
    this.semana.n++;
  }

  fila() {
    const pct = (x: number, total: number) =>
      total > 0 ? `${((x / total) * 100).toFixed(1)} %` : 's/d';
    return {
      'error semanal': pct(this.semana.desvio, this.semana.real),
      'sesgo semanal': pct(this.semana.sesgo, this.semana.real),
      'WAPE servicio': pct(this.servicio.desvio, this.servicio.real),
      'rango 10-90': pct(this.servicio.adentro, this.servicio.n),
      semanas: this.semana.n,
      'sin pronóstico': this.sinPronostico,
    };
  }
}

const clave = (fecha: string, franjaId: string) => `${fecha}|${franjaId}`;

// Cubiertos reales por servicio abierto de la semana (0 si no hubo ninguno).
function reales(c: ContextoPronostico, fechas: string[]): Map<string, number> {
  const total = new Map<string, number>();
  for (const f of fechas) {
    if (!abreEl(c.diasCierre, f)) continue;
    for (const h of c.horarios) total.set(clave(f, h.id), 0);
  }
  for (const r of c.reservas) {
    if (r.estado !== 'FINALIZADA') continue;
    const s = servicioDeReserva(r.inicio, c.horarios);
    const k = s && clave(s.fecha, s.franja.id);
    if (k && total.has(k)) total.set(k, total.get(k)! + r.cantidadPersonas);
  }
  return total;
}

// Deja solo las últimas `semanas` de historial antes del lunes pronosticado.
const recortar = (reservas: ReservaPronostico[], lunes: string, semanas: number) => {
  const desde = new Date(`${sumarDias(lunes, -7 * semanas)}T00:00:00-03:00`).getTime();
  return reservas.filter((r) => r.inicio.getTime() >= desde);
};

const porClave = (filas: ({ fecha: string; franja: { id: string } } & Estimado)[]) =>
  new Map(filas.map((f) => [clave(f.fecha, f.franja.id), f as Estimado]));

async function main(): Promise<void> {
  const valor = (n: string) =>
    process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const hoy = valor('hoy') ?? new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  const cuantas = Number(valor('semanas') ?? 17);
  const ahora = new Date(`${hoy}T12:00:00-03:00`);
  const lunesActual = lunesDeSemana(ahora);

  const medidas = new Map<string, Medida>();
  const anotar = (nombre: string, e: Map<string, Estimado>, r: Map<string, number>) => {
    if (!medidas.has(nombre)) medidas.set(nombre, new Medida());
    medidas.get(nombre)!.sumar(e, r);
  };

  const sucursales = await prisma.sucursal.findMany({
    where: { activa: true },
    select: { id: true, restauranteId: true },
    orderBy: { id: 'asc' },
  });
  for (const s of sucursales) {
    const c = await aperturaRepository.contextoPronostico(s.restauranteId, s.id, ahora);
    for (let k = 1; k <= cuantas; k++) {
      const lunes = sumarDias(lunesActual, -7 * k);
      const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
      const domingo = new Date(new Date(`${lunes}T12:00:00-03:00`).getTime() - DIA_MS);
      const real = reales(c, fechas);
      const foto = (rs: ReservaPronostico[], semanas: number) =>
        fotoA(recortar(rs, lunes, semanas), domingo);

      // Historial propio de `propias` semanas; el resto del restaurante, de `otras`.
      const nuevo = (propias: number, otras: number, conHermana: boolean) =>
        porClave(
          pronosticarPorReservas(
            {
              ...c,
              reservas: foto(c.reservas, propias),
              reservasRestaurante: foto(c.reservasRestaurante, otras),
              hermana:
                conHermana && c.hermana
                  ? { ...c.hermana, reservas: foto(c.hermana.reservas, otras) }
                  : null,
            },
            fechas,
            domingo,
          ),
        );
      const viejo = (semanas: number) => {
        const vistas = recortar(c.reservas, lunes, semanas).filter(
          (r) => r.estado === 'FINALIZADA' && r.inicio < domingo,
        );
        return porClave(pronosticarSemana({ ...c, reservas: vistas }, 0, domingo).filas);
      };

      anotar('8 semanas: por reservas', nuevo(8, 8, true), real);
      anotar('8 semanas: anteriores', viejo(8), real);
      anotar('26 semanas: por reservas', nuevo(26, 26, true), real);
      anotar('26 semanas: anteriores', viejo(26), real);
      anotar('2 semanas, restaurante nuevo', nuevo(2, 2, false), real);
      anotar('2 semanas, sucursal nueva', nuevo(2, 26, true), real);
    }
  }
  console.log(`hoy = ${hoy}, ${sucursales.length} sucursales, ${cuantas} semanas por sucursal`);
  console.table(Object.fromEntries([...medidas].map(([n, m]) => [n, m.fila()])));
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
