import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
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
import { CuandoSeVende } from './metricas/CuandoSeVende';
import { cantidadDias, fechaConDia } from './metricas/diasPeriodo';
import { GraficoVentas, TablaVentas } from './metricas/GraficoVentas';
import { veredicto } from './metricas/lectura';
import { ParteDelPeriodo } from './metricas/ParteDelPeriodo';
import { PlatosPanel } from './metricas/PlatosPanel';
import { SemanaQueViene } from './metricas/SemanaQueViene';
import {
  construirSeries,
  hayDiasCerrados,
  hayDiasSinVentas,
  mejorPunto,
  type Serie,
} from './metricas/seriesVentas';
import { useMetricas } from './metricas/useMetricas';
import { useVerComoTabla } from './metricas/VerComoTabla';

type ModoPeriodo = '7' | '30' | '90' | 'fechas';
type Vista = 'sucursal' | 'todas';

const MODOS: ModoPeriodo[] = ['7', '30', '90', 'fechas'];
const MODO_INICIAL: ModoPeriodo = '30';

const OPCIONES_PERIODO: { valor: ModoPeriodo; texto: string }[] = [
  { valor: '7', texto: '7 días' },
  { valor: '30', texto: '30 días' },
  { valor: '90', texto: '90 días' },
  { valor: 'fechas', texto: 'Fechas' },
];

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Fecha de la URL: ausente o inválida vuelve a la predeterminada; vacía se respeta, para que
// el campo vacío muestre su validación ("Elegí las dos fechas") en lugar de reaparecer llena.
// Se valida con ida y vuelta para rechazar fechas que no existen ("2026-02-31").
const esFechaReal = (valor: string) =>
  FORMATO_FECHA.test(valor) &&
  !Number.isNaN(Date.parse(`${valor}T00:00:00Z`)) &&
  new Date(`${valor}T00:00:00Z`).toISOString().slice(0, 10) === valor;

function fechaDeUrl(valor: string | null, predeterminada: string): string {
  if (valor === null) return predeterminada;
  if (valor === '') return '';
  return esFechaReal(valor) ? valor : predeterminada;
}

function VacioMetrica({ texto }: { texto: string }) {
  return <p className="py-6 text-center text-sm text-meta">{texto}</p>;
}

// Métricas por sucursal y período: parte comparativo contra el período anterior, ventas,
// platos y proyección. Arranca en la sucursal de trabajo; la vista "Todas" y el período viven
// en la URL (?periodo=7|30|90|fechas&desde=&hasta=&vista=todas). Cambiar la sucursal de trabajo
// en el encabezado remonta la pantalla (ver PanelLayout).
export function MetricasPage() {
  const { sesion } = useSesion();
  const [params, setParams] = useSearchParams();
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  // El período por defecto termina ayer, y la ocupación solo cuenta días ya cerrados.
  const ayer = resolverPeriodo({}, hoyArgentina(new Date())).hasta;

  const modoUrl = params.get('periodo') as ModoPeriodo | null;
  const modo = modoUrl && MODOS.includes(modoUrl) ? modoUrl : MODO_INICIAL;
  const rango = (dias: number) => ({ desde: sumarDias(ayer, -(dias - 1)), hasta: ayer });
  const { desde, hasta } =
    modo === 'fechas'
      ? (() => {
          const base = rango(Number(MODO_INICIAL));
          return {
            desde: fechaDeUrl(params.get('desde'), base.desde),
            // Hoy no tiene el día cerrado: desde la URL, `hasta` no pasa de ayer.
            hasta: (() => {
              const h = fechaDeUrl(params.get('hasta'), base.hasta);
              return h > ayer ? ayer : h;
            })(),
          };
        })()
      : rango(Number(modo));
  const vista: Vista = params.get('vista') === 'todas' ? 'todas' : 'sucursal';
  const activa = sesion?.sucursalActiva ?? null;
  const sucursalId = vista === 'todas' ? '' : (activa?.id ?? '');

  const errorPeriodo = !desde || !hasta ? 'Elegí las dos fechas' : errorDePeriodo(desde, hasta);
  const q = new URLSearchParams({ desde, hasta });
  if (sucursalId) q.set('sucursalId', sucursalId);
  const { mostrado, actualizando, error, reintentar } = useMetricas(
    errorPeriodo ? null : `/metricas?${q}`,
    { vista },
    `${vista}|${q}`,
  );
  const m = mostrado?.datos ?? null;
  const etiquetaTotal = m?.alcance.etiquetaTotal ?? null;

  const cambiarUrl = (cambios: Record<string, string | null>) =>
    setParams(
      (previos) => {
        const nuevos = new URLSearchParams(previos);
        for (const [clave, valor] of Object.entries(cambios)) {
          if (valor === null) nuevos.delete(clave);
          else nuevos.set(clave, valor);
        }
        return nuevos;
      },
      { replace: true },
    );

  const elegirModo = (nuevo: ModoPeriodo) => {
    if (nuevo === 'fechas') {
      cambiarUrl({ periodo: 'fechas', desde, hasta });
      return;
    }
    cambiarUrl({
      periodo: nuevo === MODO_INICIAL ? null : nuevo,
      desde: null,
      hasta: null,
    });
    setFiltrosAbiertos(false);
  };
  const elegirVista = (nueva: Vista) => {
    cambiarUrl({ vista: nueva === 'todas' ? 'todas' : null });
    setFiltrosAbiertos(false);
  };

  // Título y subtítulo salen de la consulta que produjo lo que se muestra, no de la pedida:
  // mientras llega la respuesta nueva no cambian, y si falla no queda nada viejo debajo.
  const vistaTitulo = mostrado ? mostrado.consulta.vista : vista;
  const nombreSucursal =
    vistaTitulo === 'todas' && (!m || etiquetaTotal)
      ? null
      : (activa?.nombre ?? m?.alcance.sucursales[0]?.nombre ?? 'la sucursal');
  const nombreTotal = (etiquetaTotal ?? 'Todas las sucursales').toLowerCase();
  const periodoSubtitulo = m ? m.periodo : errorPeriodo ? null : { desde, hasta };
  const subtitulo = periodoSubtitulo
    ? `Del ${formatoFecha(periodoSubtitulo.desde)} al ${formatoFecha(periodoSubtitulo.hasta)}, comparado con los ${cantidadDias(periodoSubtitulo.desde, periodoSubtitulo.hasta)} días anteriores`
    : undefined;
  const resumenFiltros = `${
    modo === 'fechas'
      ? `Del ${formatoFecha(desde)} al ${formatoFecha(hasta)}`
      : `Últimos ${modo} días`
  }${vista === 'todas' ? ` · ${etiquetaTotal === 'Mis sucursales' ? 'Mis sucursales' : 'Todas'}` : ''}`;

  const filtros: ReactNode = (
    <div className="w-full sm:w-auto">
      <button
        type="button"
        aria-expanded={filtrosAbiertos}
        aria-controls="filtros-metricas"
        onClick={() => setFiltrosAbiertos((a) => !a)}
        className="flex min-h-11 w-full items-center justify-between rounded-control border border-control bg-surface px-3 text-base font-semibold text-ink sm:hidden"
      >
        {resumenFiltros}
        <ChevronDown
          aria-hidden
          className={`size-[18px] text-meta transition-transform ${filtrosAbiertos ? 'rotate-180' : ''}`}
        />
      </button>
      <div
        id="filtros-metricas"
        className={`mt-2 gap-2 sm:mt-0 sm:flex sm:items-center ${filtrosAbiertos ? 'grid' : 'hidden'}`}
      >
        <Segmentado
          etiqueta="Período"
          opciones={OPCIONES_PERIODO}
          valor={modo}
          onCambiar={elegirModo}
          completo
          alta
        />
        {etiquetaTotal && (
          <Segmentado
            etiqueta="Sucursales"
            opciones={[
              { valor: 'sucursal', texto: activa?.nombre ?? 'Mi sucursal' },
              { valor: 'todas', texto: etiquetaTotal },
            ]}
            valor={vista}
            onCambiar={elegirVista}
            completo
            alta
          />
        )}
      </div>
    </div>
  );

  // Las fechas se abren debajo del encabezado, no dentro de los filtros: así el título no salta.
  const fechas: ReactNode = modo === 'fechas' && (
    <div
      className={`mb-4 grid max-w-md grid-cols-2 items-start gap-2 ${filtrosAbiertos ? '' : 'max-sm:hidden'}`}
    >
      <Campo etiqueta="Desde">
        <input
          type="date"
          className={claseInput}
          value={desde}
          max={hasta || undefined}
          onChange={(e) => cambiarUrl({ desde: e.target.value })}
        />
      </Campo>
      <Campo etiqueta="Hasta" error={errorPeriodo ?? undefined}>
        <input
          type="date"
          className={claseInput}
          value={hasta}
          max={ayer}
          onChange={(e) => cambiarUrl({ hasta: e.target.value })}
        />
      </Campo>
    </div>
  );

  return (
    <section>
      <EncabezadoPagina
        titulo={`Métricas de ${nombreSucursal ?? nombreTotal}`}
        descripcion={subtitulo}
        accion={filtros}
        estado={m && actualizando ? 'Actualizando…' : ''}
      />
      {fechas}

      <EstadoCarga cargando={actualizando && !m} error={error} onReintentar={reintentar} />
      {m && mostrado && (
        <Contenido
          m={m}
          sucursalId={mostrado.consulta.vista === 'todas' ? '' : (activa?.id ?? '')}
          actualizando={actualizando || errorPeriodo !== null}
        />
      )}
    </section>
  );
}

// Frase principal: cómo le fue al período; debajo, el detalle (días sin ventas y primera alerta).
function Veredicto({ m, sucursalId }: { m: Metricas; sucursalId: string }) {
  const { principal, detalle } = veredicto(m, { sucursalId: sucursalId || null });
  const partes = (lista: typeof principal) =>
    lista.map((parte, i) =>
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
    );
  return (
    <div aria-live="polite" className="mb-1 mt-3 max-w-[60ch] sm:mt-5">
      <p className="text-pretty text-xl font-medium tracking-tight text-ink sm:text-2xl sm:leading-[34px]">
        {partes(principal)}
      </p>
      {detalle.length > 0 && (
        <p className="mt-2 text-pretty text-base text-meta">{partes(detalle)}</p>
      )}
    </div>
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

      {/* Con una sucursal, el parte entra como tabla al lado del gráfico; con el desglose
          (columnas por sucursal más Total) necesita la fila entera y el gráfico va debajo. */}
      <div
        className={`grid grid-cols-[minmax(0,1fr)] gap-4 ${m.porSucursal ? '' : 'min-[1200px]:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]'}`}
      >
        <ParteDelPeriodo m={m} sucursalId={sucursalId} className="min-w-0" />
        <Panel
          titulo="Ventas por día"
          accion={hayVentas ? tablaVentas.boton : undefined}
          className="flex min-w-0 flex-col"
        >
          {hayVentas ? (
            <>
              {!tablaVentas.tabular && (
                <Leyenda
                  series={series}
                  conBanda={hayDiasSinVentas(series)}
                  conCerrado={hayDiasCerrados(series)}
                />
              )}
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

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[1200px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <PlatosPanel platos={m.platos} className="min-w-0" />
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 min-[1200px]:grid-rows-[1fr_auto] md:max-[1199px]:grid-cols-2">
          <CuandoSeVende m={m} className="min-w-0 min-[1200px]:flex min-[1200px]:flex-col" />
          <SemanaQueViene m={m} className="min-w-0" />
        </div>
      </div>
    </div>
  );
}

// Qué es cada línea del gráfico, con su muestra de trazo (sólida o punteada), y la banda de los
// días sin ventas y la de los días cerrados, si hay alguno.
function Leyenda({
  series,
  conBanda,
  conCerrado,
}: {
  series: Serie[];
  conBanda: boolean;
  conCerrado: boolean;
}) {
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
      {conBanda && (
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-4 rounded-sm border border-line bg-panel" />
          Sin ventas registradas
        </li>
      )}
      {conCerrado && (
        <li className="flex items-center gap-1.5">
          {/* Misma trama que la banda del gráfico (la del SVG está a 45 grados). */}
          <span
            aria-hidden
            className="h-3 w-4 rounded-sm border border-line bg-panel"
            style={{
              backgroundImage:
                'repeating-linear-gradient(135deg, transparent 0 3px, var(--color-line-strong) 3px 4.5px)',
            }}
          />
          Cerrado
        </li>
      )}
    </ul>
  );
}
