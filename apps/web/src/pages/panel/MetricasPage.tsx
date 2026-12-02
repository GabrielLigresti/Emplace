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
import {
  formatoFecha,
  formatoLista,
  formatoPesos,
  formatoPesosEnteros,
  sumarDias,
} from '../../lib/formato';
import { useRecurso } from '../../lib/useRecurso';
import { BarrasHorizontales } from './metricas/BarrasHorizontales';
import { cantidadDias, completarDias } from './metricas/diasPeriodo';
import { GraficoVentas } from './metricas/GraficoVentas';
import { veredicto } from './metricas/lectura';
import { ParteDelPeriodo } from './metricas/ParteDelPeriodo';
import { VerComoTabla, useVerComoTabla } from './metricas/VerComoTabla';

const SIN_DATO = 'Sin dato';
const celda = 'px-2 py-2 text-right tabular-nums';
const encabezado = 'px-2 py-2 text-right text-xs font-semibold text-meta';

const unidades = (n: number) => n.toLocaleString('es-AR');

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
  const dias = completarDias(m.periodo.desde, m.periodo.hasta, m.ventas.porDia);
  const { actual } = m.resumen;
  const hayVentas = actual.ventas > 0;
  const tablaVentas = useVerComoTabla();
  const tablaPlatos = useVerComoTabla();
  const mejorDia = dias.reduce((a, d) => (d.monto > a.monto ? d : a), dias[0]!);

  const platos = m.platos.slice(0, 10);
  const ranking = [...m.platos].sort(
    (a, b) => (b.margenTotal ?? -Infinity) - (a.margenTotal ?? -Infinity),
  );
  const { excluidas, sinPronostico } = m.proyeccion;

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
            <VerComoTabla
              tabular={tablaVentas.tabular}
              resumen={`Ventas por día del ${formatoFecha(m.periodo.desde)} al ${formatoFecha(m.periodo.hasta)}: total ${formatoPesosEnteros(actual.ventas)}, el mejor día fue el ${formatoFecha(mejorDia.fecha)} con ${formatoPesosEnteros(mejorDia.monto)}.`}
              grafico={<GraficoVentas dias={dias} />}
              tabla={
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-surface">
                      <tr>
                        <th className={`${encabezado} !text-left`}>Día</th>
                        <th className={encabezado}>Ventas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {dias.map((d) => (
                        <tr key={d.fecha}>
                          <td className="px-2 py-1.5 tabular-nums">{formatoFecha(d.fecha)}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatoPesosEnteros(d.monto)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              }
            />
          ) : (
            <VacioMetrica texto="No hubo ventas en este período." />
          )}
        </Panel>
      </div>

      <Panel
        titulo="Platos más pedidos"
        accion={platos.length > 0 ? tablaPlatos.boton : undefined}
        className="min-w-0"
      >
        {platos.length > 0 ? (
          <VerComoTabla
            tabular={tablaPlatos.tabular}
            resumen={`Platos más pedidos: ${platos.map((p) => `${p.nombre}, ${unidades(p.unidades)} unidades`).join('; ')}.`}
            grafico={
              <BarrasHorizontales
                barras={platos.map((p) => ({
                  id: p.itemMenuId,
                  etiqueta: p.nombre,
                  valor: p.unidades,
                  texto: unidades(p.unidades),
                  aviso: `${p.nombre}: ${unidades(p.unidades)} unidades`,
                }))}
              />
            }
            tabla={
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={`${encabezado} !text-left`}>Plato</th>
                    <th className={encabezado}>Unidades</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {platos.map((p) => (
                    <tr key={p.itemMenuId}>
                      <td className="px-2 py-1.5">{p.nombre}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {unidades(p.unidades)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          />
        ) : (
          <VacioMetrica texto="No se pidieron platos en este período." />
        )}
      </Panel>

      <Panel titulo="Proyección de la semana" className="min-w-0">
        <p className="text-xl font-semibold text-ink">{formatoPesosEnteros(m.proyeccion.total)}</p>
        <p className="text-sm text-meta">Semana del {formatoFecha(m.proyeccion.semanaDesde)}</p>
        {(excluidas.length > 0 || sinPronostico.length > 0) && (
          <p className="mt-2 text-sm text-meta">
            La proyección no incluye
            {excluidas.length > 0 &&
              ` ${formatoLista(excluidas.map((e) => e.sucursal))}: no tiene historial suficiente (${formatoLista(excluidas.map((e) => `${e.semanas} de ${e.minimo} semanas`))})`}
            {excluidas.length > 0 && sinPronostico.length > 0 && ' ni'}
            {sinPronostico.length > 0 &&
              ` ${formatoLista(sinPronostico)}: todavía no tiene pronóstico`}
            .
          </p>
        )}
      </Panel>

      <Panel titulo="Ranking por margen" className="min-w-0">
        <p className="-mt-2 mb-3 text-sm text-meta">
          Según el costo actual de cada receta, no el de cuando se vendió.
        </p>
        {ranking.length > 0 ? (
          <>
            <table className="hidden w-full text-sm md:table">
              <thead>
                <tr className="border-b border-line">
                  <th className={`${encabezado} !text-left`}>Plato</th>
                  <th className={encabezado}>Unidades</th>
                  <th className={encabezado}>Precio promedio</th>
                  <th className={encabezado}>Costo</th>
                  <th className={encabezado}>Margen por unidad</th>
                  <th className={encabezado}>Margen total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ranking.map((p) => (
                  <tr key={p.itemMenuId}>
                    <td className="px-2 py-2 text-ink">{p.nombre}</td>
                    <td className={celda}>{unidades(p.unidades)}</td>
                    <td className={celda}>{formatoPesos(p.precioPromedio)}</td>
                    <td className={celda}>{p.costo === null ? SIN_DATO : formatoPesos(p.costo)}</td>
                    <td className={celda}>
                      {p.margenUnitario === null ? SIN_DATO : formatoPesos(p.margenUnitario)}
                    </td>
                    <td className={`${celda} font-medium text-ink`}>
                      {p.margenTotal === null ? SIN_DATO : formatoPesosEnteros(p.margenTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="divide-y divide-line md:hidden">
              {ranking.map((p) => (
                <li key={p.itemMenuId} className="grid gap-0.5 py-2.5">
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 font-medium text-ink">{p.nombre}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-ink">
                      {p.margenTotal === null ? SIN_DATO : formatoPesosEnteros(p.margenTotal)}
                    </span>
                  </p>
                  <p className="text-xs tabular-nums text-meta">
                    {unidades(p.unidades)} u. · precio {formatoPesos(p.precioPromedio)} · costo{' '}
                    {p.costo === null ? SIN_DATO.toLowerCase() : formatoPesos(p.costo)}
                  </p>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <VacioMetrica texto="No hay platos vendidos para calcular el margen." />
        )}
      </Panel>
    </div>
  );
}
