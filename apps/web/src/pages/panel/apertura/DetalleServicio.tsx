import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { DemandaPlato } from '@pgim/shared';
import { Panel } from '../../../components/ui';
import { formatoPesosEnteros } from '../../../lib/formato';
import { diaLargo } from './semana';
import type { PersonalVista, ServicioVista } from './servicios';

const ROL = {
  MOZO: { titulo: 'Mozos', singular: 'mozo', plural: 'mozos' },
  COCINERO: { titulo: 'Cocineros', singular: 'cocinero', plural: 'cocineros' },
};

const porCantidad = (a: DemandaPlato, b: DemandaPlato) => b.cantidad - a.cantidad;

function Linea({ children }: { children: ReactNode }) {
  return <p className="text-[13px] leading-5 text-meta">{children}</p>;
}

function Aviso({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1 text-[13px] leading-5 font-semibold text-warn">
      <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      {children}
    </p>
  );
}

function Cifras({ s }: { s: ServicioVista }) {
  const porVenir = s.estado === 'POR_VENIR';
  const previsto = s.previsto !== null ? `, se preveían ${s.previsto}` : '';
  return (
    <div className="grid gap-0.5">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[26px] leading-8 font-semibold text-ink tabular-nums">
          {s.cubiertos}
        </span>
        <span className="text-[13px] leading-5 text-meta">
          {porVenir
            ? `${s.cubiertos === 1 ? 'cubierto estimado' : 'cubiertos estimados'}${
                s.limiteInferior !== null && s.limiteSuperior !== null
                  ? `, entre ${s.limiteInferior} y ${s.limiteSuperior}`
                  : ''
              }`
            : s.estado === 'EN_CURSO'
              ? `hasta ahora${previsto}`
              : `${s.cubiertos === 1 ? 'atendido' : 'atendidos'}${previsto}`}
        </span>
      </p>
      {porVenir && (
        <>
          <Linea>
            {s.reservados > 0 ? (
              <b className="font-semibold text-ink">
                {s.reservados} {s.reservados === 1 ? 'reservado' : 'reservados'}
              </b>
            ) : (
              'Todavía sin reservas.'
            )}
          </Linea>
          {s.ingreso !== null && (
            <Linea>
              Ingreso estimado:{' '}
              <b className="font-semibold whitespace-nowrap text-ink">
                {formatoPesosEnteros(s.ingreso)}
              </b>
            </Linea>
          )}
          {s.faltaStock && <Aviso tono="warn">Revisá el stock de este servicio.</Aviso>}
          {s.faltanMesas && <Aviso tono="warn">Faltan mesas para este servicio.</Aviso>}
        </>
      )}
    </div>
  );
}

function Personal({
  s,
  accion,
}: {
  s: ServicioVista;
  accion?: (p: PersonalVista, s: ServicioVista) => ReactNode;
}) {
  return (
    <div className="grid content-start gap-1">
      <h3 className="text-[13px] leading-5 font-semibold text-ink">
        {s.estado === 'TERMINADO' ? 'Quiénes trabajaron' : 'Quiénes trabajan'}
      </h3>
      {s.personal.length === 0 ? (
        <Linea>
          {s.estado === 'POR_VENIR' && s.personalConocido
            ? 'No hace falta personal.'
            : 'Sin turnos confirmados.'}
        </Linea>
      ) : (
        s.personal.map((p) => {
          const rol = ROL[p.arquetipo];
          const hay = (p.necesarios ?? 0) - p.falta;
          return (
            <div
              key={p.arquetipo}
              className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-2 py-0.5 text-[13px] leading-5"
            >
              <span className="text-meta">{rol.titulo}</span>
              <span className="grid min-w-0 justify-items-start">
                {p.nombres.map((n, i) => (
                  <span key={`${n}-${i}`} className="text-text [overflow-wrap:anywhere]">
                    {n}
                  </span>
                ))}
                {p.falta > 0 && (
                  <span className="flex items-start gap-1 font-semibold text-bad">
                    <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                    {p.falta === 1 ? `Falta 1 ${rol.singular}` : `Faltan ${p.falta} ${rol.plural}`}:
                    hay {hay} de {p.necesarios}
                  </span>
                )}
                {accion?.(p, s)}
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}

function Lista({ titulo, platos }: { titulo: string; platos: DemandaPlato[] }) {
  if (platos.length === 0) return null;
  return (
    <div>
      <h4 className="text-xs leading-4 font-medium text-meta">{titulo}</h4>
      <ul className="mt-0.5">
        {[...platos].sort(porCantidad).map((d) => (
          <li
            key={d.itemMenuId}
            className="flex justify-between gap-3 py-0.5 text-[13px] leading-5"
          >
            <span className="min-w-0 text-text [overflow-wrap:anywhere]">{d.nombre}</span>
            <span className="shrink-0 font-semibold text-ink tabular-nums">{d.cantidad}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Contenido({
  s,
  accionPersonal,
}: {
  s: ServicioVista;
  accionPersonal?: (p: PersonalVista, s: ServicioVista) => ReactNode;
}) {
  const cocina = s.demanda.filter((d) => d.deCocina);
  const otros = s.demanda.filter((d) => !d.deCocina);
  const hayPorciones = s.estado === 'POR_VENIR' && (cocina.length > 0 || otros.length > 0);
  return (
    <div className="grid gap-3">
      <Cifras s={s} />
      <div className="grid gap-x-8 gap-y-3 border-t border-line pt-3 md:grid-cols-2 xl:grid-cols-1">
        <Personal s={s} accion={accionPersonal} />
        {hayPorciones && (
          <div className="grid content-start gap-1.5 max-md:border-t max-md:border-line max-md:pt-3 xl:border-t xl:border-line xl:pt-3">
            <h3 className="text-[13px] leading-5 font-semibold text-ink">Porciones estimadas</h3>
            <Lista titulo="Cocina" platos={cocina} />
            <Lista titulo="Bebidas y otros" platos={otros} />
          </div>
        )}
      </div>
    </div>
  );
}

// Detalle del servicio elegido. En escritorio es un panel con título (a la derecha desde 1280 px,
// debajo si es menos); en el celular se abre dentro de la fila y no repite el título.
export function DetalleServicio({
  servicio,
  insertado = false,
  accionPersonal,
}: {
  servicio: ServicioVista;
  insertado?: boolean;
  // Botón junto a cada puesto del servicio (por ejemplo, para asignar un turno).
  accionPersonal?: (p: PersonalVista, s: ServicioVista) => ReactNode;
}) {
  if (insertado) return <Contenido s={servicio} accionPersonal={accionPersonal} />;
  return (
    <div aria-live="polite" className="hidden md:block">
      <Panel titulo={`${diaLargo(servicio.fecha)} · ${servicio.franja.nombre}`}>
        <Contenido s={servicio} accionPersonal={accionPersonal} />
      </Panel>
    </div>
  );
}
