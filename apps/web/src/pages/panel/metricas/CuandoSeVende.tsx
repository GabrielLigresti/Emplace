import type { Metricas } from '@pgim/shared';
import { Panel } from '../../../components/ui';
import { formatoCifraCorta, formatoPesosEnteros } from '../../../lib/formato';
import { DIAS_SEMANA, DIAS_SEMANA_CORTO, cantidadDias } from './diasPeriodo';
import { diasSemanaCerrados, promedioPorDiaSemana } from './lectura';

const ALTO_BARRAS = 72;
const decimal = (valor: number) =>
  valor.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Promedio de ventas por día de la semana (solo los días con ventas) y ocupación por servicio.
export function CuandoSeVende({ m, className = '' }: { m: Metricas; className?: string }) {
  const promedios = promedioPorDiaSemana(m.ventas.porDia);
  const cerrados = diasSemanaCerrados(promedios, m.diasCierre);
  const maximo = Math.max(...promedios.map((p) => p ?? 0), 0);
  const indiceMejor = maximo > 0 ? promedios.indexOf(maximo) : -1;
  const { porFranja } = m.resumen.actual.ocupacion;
  const periodoCorto = cantidadDias(m.periodo.desde, m.periodo.hasta) <= 7;

  return (
    <Panel titulo="Cuándo se vende" className={className}>
      <p className="-mt-2 text-xs leading-[17px] text-meta">
        Promedio de ventas por día de la semana, en pesos y sin contar los días sin ventas ni los de
        cierre
      </p>
      {periodoCorto && (
        <p className="mt-1 text-xs leading-[17px] text-meta">
          Con un período tan corto, cada día de la semana tiene una sola muestra.
        </p>
      )}
      <ul className="mt-3 grid flex-1 grid-cols-7 gap-1 sm:gap-1.5">
        {promedios.map((promedio, i) => {
          const mejor = i === indiceMejor;
          const alto = promedio !== null && maximo > 0 ? Math.max((promedio / maximo) * 100, 2) : 0;
          const cerrado = cerrados[i]!;
          const detalle = `${DIAS_SEMANA[i]}: ${cerrado ? 'cerrado' : promedio === null ? 'sin ventas' : `${formatoPesosEnteros(promedio)} de promedio`}`;
          return (
            <li
              key={DIAS_SEMANA[i]}
              title={detalle}
              className={`grid grid-rows-[1fr_auto] justify-items-center gap-1 text-xs ${mejor ? 'font-semibold text-ink' : 'text-meta'}`}
            >
              <span className="sr-only">{detalle}</span>
              {/* El alto de las barras sigue al de la tarjeta: son un porcentaje del área libre. */}
              <span
                aria-hidden
                className="flex w-full flex-col justify-end pt-6"
                style={{ minHeight: ALTO_BARRAS + 28 }}
              >
                <span className="relative block w-full flex-1">
                  <span
                    className={`absolute left-1/2 w-max -translate-x-1/2 text-center tabular-nums ${promedio === null ? 'bottom-0' : 'whitespace-nowrap'}`}
                    style={promedio === null ? undefined : { bottom: `calc(${alto}% + 4px)` }}
                  >
                    {cerrado ? (
                      <span className="rounded-control bg-panel px-0.5 text-[11px] font-medium tracking-tight text-meta sm:px-1 sm:text-xs sm:tracking-normal">
                        Cerrado
                      </span>
                    ) : promedio === null ? (
                      '—'
                    ) : (
                      formatoCifraCorta(promedio)
                    )}
                  </span>
                  {alto > 0 && (
                    <span
                      className="absolute bottom-0 left-1/2 block w-full max-w-7 -translate-x-1/2 rounded-t bg-accent"
                      style={{ height: `${alto}%` }}
                    />
                  )}
                </span>
              </span>
              <span aria-hidden>{DIAS_SEMANA_CORTO[i]}</span>
            </li>
          );
        })}
      </ul>

      {porFranja.length > 0 && (
        <div className="mt-4 grid grid-cols-[minmax(4rem,max-content)_minmax(0,1fr)_3.5rem] items-center gap-x-2.5 gap-y-2 border-t border-line pt-3">
          <p className="col-span-3 text-xs leading-[17px] text-meta">Ocupación por servicio</p>
          {porFranja.map((f) => (
            <div
              key={f.franja.id}
              className="col-span-3 grid grid-cols-subgrid items-center text-sm"
            >
              <span className="max-w-36 truncate" title={f.franja.nombre}>
                {f.franja.nombre}
              </span>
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
