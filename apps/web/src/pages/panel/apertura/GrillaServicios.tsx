import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import { abreEl, type DiaSemana, type FranjaRef } from '@pgim/shared';
import { Panel } from '../../../components/ui';
import { CeldaCerrada } from './CeldaCerrada';
import { diaCorto, diaLargo, diaMes, nombreDia } from './semana';
import { servicioInicial, textoFaltante, textoReservados, type ServicioVista } from './servicios';

const plural = (n: number, singular: string, varios: string) => (n === 1 ? singular : varios);

// Elección del servicio en la grilla de escritorio y fila abierta en el celular.
export function useSeleccion(servicios: ServicioVista[], vista: 'siguiente' | 'actual') {
  const [elegida, setElegida] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [foco, setFoco] = useState<string | null>(null);
  const clave =
    elegida && servicios.some((s) => s.clave === elegida)
      ? elegida
      : servicioInicial(servicios, vista);

  // Después de recargar, el foco vuelve al servicio: a su celda en escritorio o a su fila en el
  // celular (la otra está oculta y no se puede enfocar).
  useEffect(() => {
    if (!foco) return;
    const visible = [`celda-${foco}`, `fila-${foco}`]
      .map((id) => document.getElementById(id))
      .find((el) => el && el.offsetParent !== null);
    visible?.focus();
    setFoco(null);
  }, [foco]);

  return {
    servicio: servicios.find((s) => s.clave === clave) ?? null,
    elegida: clave,
    elegir: setElegida,
    abierta,
    abrir: (k: string) => setAbierta((a) => (a === k ? null : k)),
    // Deja un servicio elegido y abierto (no alterna, como `abrir`).
    fijar: (k: string) => {
      setElegida(k);
      setAbierta(k);
    },
    enfocar: setFoco,
  };
}

// Fila de la pantalla con el selector de semana a la izquierda y los totales a la derecha.
export function BarraSemana({ selector, children }: { selector: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
      <div className="w-full md:w-auto">{selector}</div>
      {children && <p className="text-sm text-meta">{children}</p>}
    </div>
  );
}

export function Cifra({ children }: { children: ReactNode }) {
  return <b className="font-semibold text-ink tabular-nums">{children}</b>;
}

export interface Faltante {
  tono: 'bad' | 'warn';
  texto: string;
}

// Lo que le falta a un servicio, en el orden en que se lee: personal, stock y mesas.
export function faltantesDe(s: ServicioVista): Faltante[] {
  const filas: Faltante[] = [];
  for (const p of s.personal.filter((x) => x.falta > 0)) {
    filas.push({ tono: 'bad', texto: textoFaltante(p.arquetipo, p.falta) });
  }
  if (s.faltaStock) filas.push({ tono: 'warn', texto: 'Ver stock' });
  if (s.faltanMesas) filas.push({ tono: 'warn', texto: 'Faltan mesas' });
  return filas;
}

function Faltantes({ servicio, abajo }: { servicio: ServicioVista; abajo?: boolean }) {
  return (
    <>
      {faltantesDe(servicio).map((f) => (
        <span
          key={f.texto}
          className={`flex items-start gap-0.5 text-xs leading-4 font-semibold ${
            f.tono === 'bad' ? 'text-bad' : 'text-warn'
          } ${abajo ? 'mt-auto pt-1' : 'pt-0.5'}`}
        >
          <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          {f.texto}
        </span>
      ))}
    </>
  );
}

// Las dos líneas de texto bajo el número de un servicio.
function lineasDe(s: ServicioVista): {
  enCurso: boolean;
  primera: string | null;
  segunda: string | null;
} {
  if (s.estado === 'POR_VENIR') {
    return {
      enCurso: false,
      primera:
        s.limiteInferior !== null && s.limiteSuperior !== null
          ? `entre ${s.limiteInferior} y ${s.limiteSuperior}`
          : null,
      segunda: textoReservados(s.reservados),
    };
  }
  return {
    enCurso: s.estado === 'EN_CURSO',
    primera: s.estado === 'EN_CURSO' ? 'hasta ahora' : plural(s.cubiertos, 'atendido', 'atendidos'),
    segunda: s.previsto !== null ? `se preveían ${s.previsto}` : null,
  };
}

// Reservados (o atendidos) sobre el total estimado (o previsto), en la escala de toda la semana.
function Barra({
  servicio,
  maximo,
  pasado,
  elegida,
}: {
  servicio: ServicioVista;
  maximo: number;
  pasado: boolean;
  elegida: boolean;
}) {
  const porVenir = servicio.estado === 'POR_VENIR';
  const total = porVenir ? servicio.cubiertos : (servicio.previsto ?? 0);
  const frente = porVenir ? servicio.reservados : servicio.cubiertos;
  const ancho = (n: number) => `${Math.min(100, maximo > 0 ? (n / maximo) * 100 : 0)}%`;
  return (
    <span
      aria-hidden
      className={`relative mt-2 mb-0.5 block h-1.5 shrink-0 overflow-hidden rounded-full ${
        elegida ? 'bg-surface' : 'bg-panel'
      }`}
    >
      <span
        className="absolute inset-y-0 left-0 rounded-full bg-line-strong"
        style={{ width: ancho(total) }}
      />
      <span
        className={`absolute inset-y-0 left-0 rounded-full ${pasado ? 'bg-meta' : 'bg-ink'}`}
        style={{ width: ancho(frente) }}
      />
    </span>
  );
}

function Celda({
  servicio,
  maximo,
  elegida,
  onElegir,
  onTecla,
  registrar,
}: {
  servicio: ServicioVista;
  maximo: number;
  elegida: boolean;
  onElegir(): void;
  onTecla(e: KeyboardEvent<HTMLButtonElement>): void;
  registrar(el: HTMLButtonElement | null): void;
}) {
  const pasado = servicio.estado === 'TERMINADO';
  const { enCurso, primera, segunda } = lineasDe(servicio);
  const estado = elegida
    ? 'border-accent bg-accent-soft ring-1 ring-inset ring-accent'
    : `border-line hover:border-control ${pasado ? 'bg-bg' : 'bg-surface'}`;
  const texto = `text-xs leading-4 ${elegida ? 'text-text' : 'text-meta'}`;
  return (
    <button
      ref={registrar}
      id={`celda-${servicio.clave}`}
      type="button"
      aria-pressed={elegida}
      tabIndex={elegida ? 0 : -1}
      onClick={onElegir}
      onKeyDown={onTecla}
      className={`flex h-full min-h-[124px] w-full min-w-0 flex-col rounded-control border px-1.5 py-2 text-left ${estado}`}
    >
      <span className="sr-only">
        {diaLargo(servicio.fecha)}, {servicio.franja.nombre}:{' '}
      </span>
      <span
        className={`text-[22px] leading-7 font-semibold tabular-nums ${pasado ? 'text-meta' : 'text-ink'}`}
      >
        {servicio.cubiertos}
        {servicio.estado === 'POR_VENIR' && (
          <span className="sr-only">
            {' '}
            {plural(servicio.cubiertos, 'cubierto estimado', 'cubiertos estimados')}
          </span>
        )}
      </span>
      {enCurso && <span className="text-xs leading-4 font-semibold text-ink">En curso</span>}
      {primera && <span className={texto}>{primera}</span>}
      {segunda && <span className={texto}>{segunda}</span>}
      <Barra servicio={servicio} maximo={maximo} pasado={pasado} elegida={elegida} />
      <Faltantes servicio={servicio} abajo />
    </button>
  );
}

function FilaMovil({
  servicio,
  abierta,
  onAbrir,
}: {
  servicio: ServicioVista;
  abierta: boolean;
  onAbrir(): void;
}) {
  const pasado = servicio.estado === 'TERMINADO';
  const { enCurso, primera, segunda } = lineasDe(servicio);
  return (
    <button
      id={`fila-${servicio.clave}`}
      type="button"
      aria-expanded={abierta}
      aria-controls={`detalle-${servicio.clave}`}
      onClick={onAbrir}
      className={`grid min-h-14 w-full grid-cols-[4.25rem_2.75rem_minmax(0,1fr)_1rem] items-center gap-2 rounded-control border px-2.5 py-2 text-left ${
        abierta
          ? 'border-accent bg-accent-soft ring-1 ring-inset ring-accent'
          : `border-line hover:border-control ${pasado ? 'bg-bg' : 'bg-surface'}`
      }`}
    >
      <span className="text-[13px] leading-5 font-medium text-ink">{servicio.franja.nombre}</span>
      <span
        className={`text-[22px] leading-7 font-semibold tabular-nums ${pasado ? 'text-meta' : 'text-ink'}`}
      >
        {servicio.cubiertos}
        {servicio.estado === 'POR_VENIR' && (
          <span className="sr-only">
            {' '}
            {plural(servicio.cubiertos, 'cubierto estimado', 'cubiertos estimados')}
          </span>
        )}
      </span>
      <span className="grid min-w-0">
        <span className={`text-xs leading-4 ${abierta ? 'text-text' : 'text-meta'}`}>
          {enCurso && <b className="font-semibold text-ink">En curso, </b>}
          {primera}
        </span>
        {segunda && (
          <span className={`text-xs leading-4 ${abierta ? 'text-text' : 'text-meta'}`}>
            {segunda}
          </span>
        )}
        <Faltantes servicio={servicio} />
      </span>
      <ChevronDown
        aria-hidden
        className={`size-4 text-meta transition-transform duration-[180ms] motion-reduce:transition-none ${
          abierta ? 'rotate-180' : ''
        }`}
      />
    </button>
  );
}

// Los 7 días por servicio: la planilla de la semana. En el celular, una lista por día cuyo
// detalle se abre debajo de la fila.
export function GrillaServicios({
  servicios,
  fechas,
  franjas,
  diasCierre,
  hoy,
  elegida,
  onElegir,
  abierta,
  onAbrir,
  detalleMovil,
  leyenda,
  pie,
}: {
  servicios: ServicioVista[];
  fechas: string[];
  franjas: FranjaRef[];
  diasCierre: DiaSemana[];
  // Fecha de hoy si la semana la contiene; null en la semana que viene.
  hoy: string | null;
  elegida: string | null;
  onElegir(clave: string): void;
  abierta: string | null;
  onAbrir(clave: string): void;
  detalleMovil(servicio: ServicioVista): ReactNode;
  // [reservados o atendidos, total estimado o previsto]
  leyenda: [string, string];
  pie: ReactNode;
}) {
  const botones = useRef(new Map<string, HTMLButtonElement>());
  const delDia = (fecha: string, franja: FranjaRef) =>
    servicios.find((s) => s.fecha === fecha && s.franja.id === franja.id);
  const maximo = Math.max(1, ...servicios.flatMap((s) => [s.cubiertos, s.previsto ?? 0]));

  // Flechas: entre días del mismo servicio y entre servicios del mismo día, saltando los cierres.
  function alPresionar(e: KeyboardEvent<HTMLButtonElement>, s: ServicioVista) {
    const paso =
      e.key === 'ArrowRight'
        ? [1, 0]
        : e.key === 'ArrowLeft'
          ? [-1, 0]
          : e.key === 'ArrowDown'
            ? [0, 1]
            : e.key === 'ArrowUp'
              ? [0, -1]
              : null;
    if (!paso) return;
    e.preventDefault();
    let d = fechas.indexOf(s.fecha) + paso[0]!;
    let f = franjas.findIndex((x) => x.id === s.franja.id) + paso[1]!;
    while (d >= 0 && d < fechas.length && f >= 0 && f < franjas.length) {
      const destino = delDia(fechas[d]!, franjas[f]!);
      if (destino) {
        onElegir(destino.clave);
        botones.current.get(destino.clave)?.focus();
        return;
      }
      d += paso[0]!;
      f += paso[1]!;
    }
  }

  const abre = (fecha: string) => abreEl(diasCierre, fecha);
  const tituloDia = (fecha: string) =>
    fecha === hoy ? `Hoy, ${nombreDia(fecha).toLowerCase()} ${diaMes(fecha)}` : diaLargo(fecha);

  function dia(fecha: string) {
    return (
      <li key={fecha} className="grid gap-1.5">
        <h3 className="text-[13px] leading-5 font-semibold text-ink">{tituloDia(fecha)}</h3>
        {!abre(fecha) ? (
          <CeldaCerrada />
        ) : (
          franjas.map((franja) => {
            const s = delDia(fecha, franja);
            if (!s) return null;
            const abierto = abierta === s.clave;
            return (
              <div key={s.clave}>
                <FilaMovil servicio={s} abierta={abierto} onAbrir={() => onAbrir(s.clave)} />
                {abierto && (
                  <div id={`detalle-${s.clave}`} className="px-[11px] pt-3 pb-2">
                    {detalleMovil(s)}
                  </div>
                )}
              </div>
            );
          })
        )}
      </li>
    );
  }

  const anteriores = hoy ? fechas.filter((f) => f < hoy) : [];
  const siguientes = fechas.filter((f) => !anteriores.includes(f));

  return (
    <Panel titulo="Servicios de la semana">
      <div className="hidden md:block">
        <table className="w-full table-fixed border-separate border-spacing-1 text-left">
          <colgroup>
            <col className="w-16" />
            {fechas.map((f) => (
              <col key={f} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <td />
              {fechas.map((f) =>
                f === hoy ? (
                  <th
                    key={f}
                    scope="col"
                    aria-current="date"
                    className="px-1.5 pb-0.5 text-[13px] font-semibold text-ink"
                  >
                    Hoy {diaMes(f)}
                  </th>
                ) : (
                  <th
                    key={f}
                    scope="col"
                    className="px-1.5 pb-0.5 text-[13px] font-medium text-meta"
                  >
                    {diaCorto(f)}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {franjas.map((franja) => (
              <tr key={franja.id}>
                <th
                  scope="row"
                  className="pt-2.5 pl-1 align-top text-[13px] font-medium text-ink [overflow-wrap:anywhere]"
                >
                  {franja.nombre}
                </th>
                {fechas.map((f) => {
                  const s = delDia(f, franja);
                  return (
                    <td key={f} className="h-px p-0 align-top">
                      {!abre(f) ? (
                        <CeldaCerrada />
                      ) : (
                        s && (
                          <Celda
                            servicio={s}
                            maximo={maximo}
                            elegida={s.clave === elegida}
                            onElegir={() => onElegir(s.clave)}
                            onTecla={(e) => alPresionar(e, s)}
                            registrar={(el) => {
                              if (el) botones.current.set(s.clave, el);
                              else botones.current.delete(s.clave);
                            }}
                          />
                        )
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-meta">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-1.5 w-4 rounded-full bg-ink" />
            {leyenda[0]}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-1.5 w-4 rounded-full bg-line-strong" />
            {leyenda[1]}
          </span>
        </p>
      </div>

      <div className="md:hidden">
        <ul className="grid gap-3.5">{siguientes.map(dia)}</ul>
        {anteriores.length > 0 && (
          <details className="group mt-3.5 border-t border-line pt-1">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-2.5 text-[13px] font-semibold text-accent-ink">
              Días anteriores ({anteriores.length})
              <ChevronDown
                aria-hidden
                className="size-4 text-meta transition-transform duration-[180ms] group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <ul className="mt-1 grid gap-3.5">{anteriores.map(dia)}</ul>
          </details>
        )}
      </div>

      <div className="mt-3 text-xs leading-4 text-meta">{pie}</div>
    </Panel>
  );
}
