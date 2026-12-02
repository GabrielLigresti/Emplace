import type { Metricas } from '@pgim/shared';
import { Panel } from '../../../components/ui';
import { formatoCifraCorta, formatoPesosEnteros } from '../../../lib/formato';
import { NOMBRE_FRANJA } from '../apertura/semana';
import { DIAS_SEMANA, DIAS_SEMANA_CORTO, cantidadDias } from './diasPeriodo';
import { promedioPorDiaSemana } from './lectura';

const ALTO_BARRAS = 72;
const decimal = (valor: number) =>
  valor.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Promedio de ventas por día de la semana (solo los días con ventas) y ocupación por servicio.
export function CuandoSeVende({ m, className = '' }: { m: Metricas; className?: string }) {
  const promedios = promedioPorDiaSemana(m.ventas.porDia);
  const maximo = Math.max(...promedios.map((p) => p ?? 0), 0);
  const indiceMejor = maximo > 0 ? promedios.indexOf(maximo) : -1;
  const { porFranja } = m.resumen.actual.ocupacion;
  const periodoCorto = cantidadDias(m.periodo.desde, m.periodo.hasta) <= 7;

  return (
    <Panel titulo="Cuándo se vende" className={className}>
      <p className="-mt-2 text-xs leading-[17px] text-meta">
        Promedio de ventas por día de la semana, en pesos y sin contar los días sin ventas
      </p>
      {periodoCorto && (
        <p className="mt-1 text-xs leading-[17px] text-meta">
          Con un período tan corto, cada día de la semana tiene una sola muestra.
        </p>
      )}
      <ul className="mt-3 grid grid-cols-7 gap-1.5">
        {promedios.map((promedio, i) => {
          const mejor = i === indiceMejor;
          const alto =
            promedio !== null && maximo > 0 ? Math.max((promedio / maximo) * ALTO_BARRAS, 2) : 0;
          const detalle = `${DIAS_SEMANA[i]}: ${promedio === null ? 'sin ventas' : `${formatoPesosEnteros(promedio)} de promedio`}`;
          return (
            <li
              key={DIAS_SEMANA[i]}
              title={detalle}
              className={`grid justify-items-center gap-1 text-xs ${mejor ? 'font-semibold text-ink' : 'text-meta'}`}
            >
              <span className="sr-only">{detalle}</span>
              <span
                aria-hidden
                className="flex w-full flex-col items-center justify-end"
                style={{ height: ALTO_BARRAS + 28 }}
              >
                <span
                  className={`mb-1 text-center tabular-nums ${promedio === null ? '' : 'whitespace-nowrap'}`}
                >
                  {promedio === null ? 'Sin ventas' : formatoCifraCorta(promedio)}
                </span>
                {alto > 0 && (
                  <span
                    className="block w-full max-w-7 rounded-t bg-accent"
                    style={{ height: alto }}
                  />
                )}
              </span>
              <span aria-hidden>{DIAS_SEMANA_CORTO[i]}</span>
            </li>
          );
        })}
      </ul>

      {porFranja.length > 0 && (
        <div className="mt-4 grid gap-2 border-t border-line pt-3">
          <p className="text-xs leading-[17px] text-meta">Ocupación por servicio</p>
          {porFranja.map((f) => (
            <div
              key={f.franja}
              className="grid grid-cols-[4rem_minmax(0,1fr)_3.5rem] items-center gap-2.5 text-sm"
            >
              <span>{NOMBRE_FRANJA[f.franja]}</span>
              <div className="h-2 overflow-hidden rounded-full bg-panel" aria-hidden>
                {f.porcentaje !== null && f.porcentaje > 0 && (
                  <div
                    className="h-full rounded-r-full bg-accent"
                    style={{ width: `${Math.min(Math.max(f.porcentaje, 2), 100)}%` }}
                  />
                )}
              </div>
              <span className="text-right font-semibold tabular-nums text-ink">
                {f.porcentaje === null ? 'Sin dato' : `${decimal(f.porcentaje)} %`}
              </span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
