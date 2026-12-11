import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { Aviso, Boton, Panel, claseBoton } from '../../../components/ui';
import { formatoHora } from '../../../lib/formato';
import { textoAsignar, type Pendiente } from './servicios';

const diaDelAviso = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

// Cuándo se verificó el stock de la planificación guardada.
export function StockVerificado({ generadaEn }: { generadaEn: string }) {
  const dia = diaDelAviso.format(new Date(generadaEn)).replace(',', '');
  return (
    <span className="block text-xs text-meta">
      Stock verificado el {dia} a las {formatoHora(generadaEn)}
    </span>
  );
}

function Fila({
  pendiente: p,
  puedeAsignar,
  puedeVerStock,
  onAsignar,
}: {
  pendiente: Pendiente;
  puedeAsignar: boolean;
  puedeVerStock: boolean;
  onAsignar(asignar: NonNullable<Pendiente['asignar']>): void;
}) {
  const Icono = p.tipo === 'PERSONAL' || p.grave ? CircleAlert : TriangleAlert;
  const accion =
    p.tipo === 'PERSONAL' && p.asignar && puedeAsignar ? (
      <Boton variante="tonal" onClick={() => onAsignar(p.asignar!)}>
        {textoAsignar(p.asignar.arquetipo)}
      </Boton>
    ) : p.tipo === 'STOCK' && puedeVerStock ? (
      <Link to="/panel/stock" className={claseBoton('tonal')}>
        Ver en Stock
      </Link>
    ) : null;
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 py-2.5 first:pt-0">
      <Icono
        aria-hidden
        className={`mt-0.5 size-4 shrink-0 ${p.tipo === 'PERSONAL' || p.grave ? 'text-bad' : 'text-warn'}`}
      />
      <div className="min-w-0 flex-1 basis-56 text-sm leading-5">
        <p className="font-semibold text-ink [overflow-wrap:anywhere]">{p.titulo}</p>
        {p.detalle && <p className="text-meta">{p.detalle}</p>}
      </div>
      {accion && <span className="max-sm:pl-7 sm:ml-auto">{accion}</span>}
    </li>
  );
}

// Lo que el gerente tiene que resolver, arriba de la grilla. Sin pendientes, queda una sola
// línea con lo que sí está listo.
export function Pendientes({
  titulo,
  pendientes,
  linea,
  puedeAsignar,
  puedeVerStock,
  onAsignar,
  pie,
}: {
  titulo: string;
  pendientes: Pendiente[];
  // Cierre: los servicios que tienen el personal completo. Null si no se sabe.
  linea: string | null;
  puedeAsignar: boolean;
  puedeVerStock: boolean;
  onAsignar(asignar: NonNullable<Pendiente['asignar']>): void;
  pie?: ReactNode;
}) {
  if (pendientes.length === 0) {
    if (!linea) return pie ? <>{pie}</> : null;
    // Sin pendientes, el pie queda dentro del mismo aviso que la línea.
    return (
      <Aviso tono="ok">
        {linea}
        {pie && <span className="mt-0.5 block text-meta">{pie}</span>}
      </Aviso>
    );
  }
  return (
    <Panel titulo={titulo}>
      <ul className="divide-y divide-line">
        {pendientes.map((p, i) => (
          <Fila
            key={`${p.titulo}-${i}`}
            pendiente={p}
            puedeAsignar={puedeAsignar}
            puedeVerStock={puedeVerStock}
            onAsignar={onAsignar}
          />
        ))}
      </ul>
      {(linea || pie) && (
        <div className="mt-3 grid gap-2 border-t border-line pt-3">
          {linea && (
            <p className="flex items-start gap-2 text-sm text-ok">
              <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
              {linea}
            </p>
          )}
          {pie}
        </div>
      )}
    </Panel>
  );
}
