import { useState, type ReactNode } from 'react';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import { errorDePeriodo, hoyArgentina, resolverPeriodo, type Metricas } from '@pgim/shared';
import { useSesion } from '../../auth/SesionProvider';
import {
  Campo,
  EncabezadoPagina,
  EstadoCarga,
  Panel,
  Segmentado,
  claseInput,
} from '../../components/ui';
import { formatoFecha, formatoPesosEnteros, sumarDias } from '../../lib/formato';
import { useRecurso } from '../../lib/useRecurso';
import { CuandoSeVende } from './metricas/CuandoSeVende';
import { cantidadDias, fechaConDia } from './metricas/diasPeriodo';
import { GraficoVentas, TablaVentas } from './metricas/GraficoVentas';
import { veredicto } from './metricas/lectura';
import { ParteDelPeriodo } from './metricas/ParteDelPeriodo';
import { PlatosPanel } from './metricas/PlatosPanel';
import { SemanaQueViene } from './metricas/SemanaQueViene';
import { construirSeries, mejorPunto, type Serie } from './metricas/seriesVentas';
import { useVerComoTabla } from './metricas/VerComoTabla';

type ModoPeriodo = '7' | '30' | '90' | 'fechas';

const OPCIONES_PERIODO: { valor: ModoPeriodo; texto: string }[] = [
  { valor: '7', texto: '7 días' },
  { valor: '30', texto: '30 días' },
  { valor: '90', texto: '90 días' },
  { valor: 'fechas', texto: 'Fechas' },
];

function VacioMetrica({ texto }: { texto: string }) {
  return <p className="py-6 text-center text-sm text-meta">{texto}</p>;
}

// Métricas por sucursal y período: parte comparativo contra el período anterior, ventas,
// platos y proyección. Arranca en la sucursal de trabajo; cambiarla en el encabezado remonta
// la pantalla (ver PanelLayout), así que el selector de acá siempre parte de la misma.
export function MetricasPage() {
  const { sesion } = useSesion();
  const inicial = resolverPeriodo({}, hoyArgentina(new Date()));
  const [modo, setModo] = useState<ModoPeriodo>('30');
  const [desde, setDesde] = useState(inicial.desde);
  const [hasta, setHasta] = useState(inicial.hasta);
  const [sucursalId, setSucursalId] = useState(sesion?.sucursalActiva?.id ?? '');
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  // El período por defecto termina ayer, y la ocupación solo cuenta días ya cerrados.
  const ayer = inicial.hasta;

  const errorPeriodo = !desde || !hasta ? 'Elegí las dos fechas' : errorDePeriodo(desde, hasta);
  const q = new URLSearchParams({ desde, hasta });
  if (sucursalId) q.set('sucursalId', sucursalId);
  const recurso = useRecurso<Metricas>(errorPeriodo ? null : `/metricas?${q}`);
  const m = recurso.datos;
  const { etiquetaTotal, sucursales } = m?.alcance ?? { etiquetaTotal: null, sucursales: [] };

  const elegirModo = (nuevo: ModoPeriodo) => {
    setModo(nuevo);
    if (nuevo === 'fechas') return;
    setDesde(sumarDias(ayer, -(Number(nuevo) - 1)));
    setHasta(ayer);
  };

  const nombreSucursal = sucursalId
    ? (sucursales.find((s) => s.id === sucursalId)?.nombre ??
      sesion?.sucursales.find((s) => s.id === sucursalId)?.nombre ??
      'la sucursal')
    : null;
  const nombreTotal = (etiquetaTotal ?? 'Todas las sucursales').toLowerCase();
  const subtitulo = errorPeriodo
    ? undefined
    : `Del ${formatoFecha(desde)} al ${formatoFecha(hasta)}, comparado con los ${cantidadDias(desde, hasta)} días anteriores`;
  const resumenFiltros = `${
    modo === 'fechas'
      ? `Del ${formatoFecha(desde)} al ${formatoFecha(hasta)}`
      : `Últimos ${modo} días`
  } · ${nombreSucursal ?? (etiquetaTotal === 'Mis sucursales' ? 'Mis sucursales' : 'Todas')}`;

  const filtros: ReactNode = (
    <div className="w-full sm:w-auto">
      <button
        type="button"
        aria-expanded={filtrosAbiertos}
        aria-controls="filtros-metricas"
        onClick={() => setFiltrosAbiertos((a) => !a)}
        className="flex min-h-11 w-full items-center justify-between rounded-control border border-control bg-surface px-3 text-[15px] font-semibold text-ink sm:hidden"
      >
        {resumenFiltros}
        <ChevronDown
          aria-hidden
          className={`size-[18px] text-meta transition-transform ${filtrosAbiertos ? 'rotate-180' : ''}`}
        />
      </button>
      <div
        id="filtros-metricas"
        className={`mt-2 gap-2 sm:mt-0 sm:grid sm:justify-items-end ${filtrosAbiertos ? 'grid' : 'hidden'}`}
      >
        <div className="grid gap-2 sm:flex sm:items-center">
          <Segmentado
            etiqueta="Período"
            opciones={OPCIONES_PERIODO}
            valor={modo}
            onCambiar={elegirModo}
            completo
            alta
          />
          {etiquetaTotal && (
            <select
              aria-label="Sucursal"
              className={`${claseInput} font-medium sm:w-56`}
              value={sucursalId}
              onChange={(e) => setSucursalId(e.target.value)}
            >
              <option value="">{etiquetaTotal}</option>
              {sucursales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          )}
        </div>
        {modo === 'fechas' && (
          <div className="grid grid-cols-2 items-start gap-2">
            <Campo etiqueta="Desde">
              <input
                type="date"
                className={claseInput}
                value={desde}
                max={hasta || undefined}
                onChange={(e) => setDesde(e.target.value)}
              />
            </Campo>
            <Campo etiqueta="Hasta" error={errorPeriodo ?? undefined}>
              <input
                type="date"
                className={claseInput}
                value={hasta}
                max={ayer}
                onChange={(e) => setHasta(e.target.value)}
              />
            </Campo>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <section>
      <EncabezadoPagina
        titulo={`Métricas de ${nombreSucursal ?? nombreTotal}`}
        descripcion={subtitulo}
        accion={filtros}
      />

      <EstadoCarga cargando={recurso.cargando && !m} error={recurso.error} />
      {m && <Contenido m={m} sucursalId={sucursalId} actualizando={recurso.cargando} />}
    </section>
  );
}

// Frase principal: cómo le fue al período, con la primera alerta si la hay.
function Veredicto({ m, sucursalId }: { m: Metricas; sucursalId: string }) {
  return (
    <p
      aria-live="polite"
      className="mb-1 mt-3 max-w-[60ch] text-pretty text-[19px] font-medium leading-[27px] tracking-[-0.01em] text-ink sm:mt-5 sm:text-[25px] sm:leading-[34px]"
    >
      {veredicto(m, { sucursalId: sucursalId || null }).map((parte, i) =>
        parte.tono === 'warn' ? (
          <span key={i} className="text-warn">
            <TriangleAlert aria-hidden className="mr-1 inline size-[0.7em] align-[-0.05em]" />
            {parte.texto}
          </span>
        ) : parte.enfasis ? (
          <strong key={i} className="font-semibold">
            {parte.texto}
          </strong>
        ) : (
          <span key={i}>{parte.texto}</span>
        ),
      )}
    </p>
  );
}

function Contenido({
  m,
  sucursalId,
  actualizando,
}: {
  m: Metricas;
  sucursalId: string;
  actualizando: boolean;
}) {
  const { actual } = m.resumen;
  const hayVentas = actual.ventas > 0;
  const tablaVentas = useVerComoTabla();
  const series = construirSeries(m, sucursalId);
  const mejor = mejorPunto(series);
  const resumenVentas = `Ventas por día del ${formatoFecha(m.periodo.desde)} al ${formatoFecha(m.periodo.hasta)}: total ${formatoPesosEnteros(actual.ventas)}${
    mejor
      ? `, el mejor día fue el ${fechaConDia(mejor.fecha)} con ${formatoPesosEnteros(mejor.monto)}${series.filter((s) => !s.referencia).length > 1 ? ` en ${mejor.serie.nombre}` : ''}`
      : ''
  }.`;

  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)] gap-4 ${actualizando ? 'opacity-70' : ''}`}
      aria-busy={actualizando}
    >
      <Veredicto m={m} sucursalId={sucursalId} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <ParteDelPeriodo m={m} sucursalId={sucursalId} className="min-w-0" />
        <Panel
          titulo="Ventas por día"
          accion={hayVentas ? tablaVentas.boton : undefined}
          className="min-w-0"
        >
          {hayVentas ? (
            <>
              {!tablaVentas.tabular && <Leyenda series={series} />}
              {tablaVentas.tabular ? (
                <TablaVentas series={series} />
              ) : (
                <GraficoVentas series={series} resumen={resumenVentas} />
              )}
            </>
          ) : (
            <VacioMetrica texto="No hubo ventas en este período." />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[1100px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <PlatosPanel platos={m.platos} className="min-w-0" />
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 min-[1100px]:grid-rows-[auto_1fr] md:max-[1099px]:grid-cols-2">
          <CuandoSeVende m={m} className="min-w-0" />
          <SemanaQueViene m={m} className="min-w-0" />
        </div>
      </div>
    </div>
  );
}

// Qué es cada línea del gráfico, con su muestra de trazo (sólida o punteada).
function Leyenda({ series }: { series: Serie[] }) {
  return (
    <ul className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-meta">
      {series.map((s) => (
        <li key={s.id} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="w-4 border-t-2"
            style={{ borderColor: s.color, borderStyle: s.referencia ? 'dashed' : 'solid' }}
          />
          {s.nombre}
        </li>
      ))}
    </ul>
  );
}
