import { useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { X, type LucideIcon } from 'lucide-react';
import { formatoHace } from '../lib/formato';
import { Etiqueta } from './ui';

// Tarjeta y reglas comunes de los avisos emergentes (panel y comensal).

export type TonoAviso = 'bad' | 'warn' | 'acento' | 'neutro';

export interface Aviso {
  // Identifica el origen: evita mostrar dos veces lo mismo.
  clave: string;
  tono: TonoAviso;
  icono: LucideIcon;
  etiqueta: string;
  // Instante ISO desde el que se cuenta "hace N min".
  desde: string;
  titulo: string;
  cuerpo: string;
  accion: { texto: string; ruta: string; primaria?: boolean };
  // Solo el modelo 3D ofrece "Más tarde".
  postergable?: boolean;
}

export const CLASE_ICONO: Record<TonoAviso, string> = {
  bad: 'bg-bad-soft text-bad',
  warn: 'bg-warn-soft text-warn',
  acento: 'bg-accent-soft text-accent-ink',
  neutro: 'bg-panel text-meta',
};

const CONSULTA_ESCRITORIO = '(min-width: 768px)';

export function useEscritorio(): boolean {
  return useSyncExternalStore(
    (alCambiar) => {
      const consulta = window.matchMedia(CONSULTA_ESCRITORIO);
      consulta.addEventListener('change', alCambiar);
      return () => consulta.removeEventListener('change', alCambiar);
    },
    () => window.matchMedia(CONSULTA_ESCRITORIO).matches,
    () => true,
  );
}

export const CLASE_TARJETA =
  'pointer-events-auto grid grid-cols-[36px_1fr_36px] gap-x-3 rounded-panel border border-line bg-surface p-4 shadow-flotante';

export const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center rounded-control px-3 text-sm font-semibold md:min-h-9';

export function Tarjeta({
  aviso,
  ahora,
  posicion,
  onCerrar,
}: {
  aviso: Aviso;
  ahora: Date;
  posicion?: { numero: number; total: number };
  onCerrar: () => void;
}) {
  const Icono = aviso.icono;
  const meta = formatoHace(aviso.desde, ahora);
  return (
    <div role={aviso.tono === 'bad' ? 'alert' : 'status'} className={CLASE_TARJETA}>
      <span
        aria-hidden
        className={`grid size-9 place-items-center rounded-full ${CLASE_ICONO[aviso.tono]}`}
      >
        <Icono className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Etiqueta tono={aviso.tono}>{aviso.etiqueta}</Etiqueta>
          {posicion && posicion.total > 1 && (
            <Etiqueta>
              {posicion.numero} de {posicion.total}
            </Etiqueta>
          )}
          <span className="text-xs text-meta">{meta}</span>
        </div>
        <p className="mt-1.5 text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">
          {aviso.titulo}
        </p>
      </div>
      <BotonCerrar onClick={onCerrar} />
      <div className="col-span-3 mt-1">
        <p className="text-[13px] text-text">{aviso.cuerpo}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link
            to={aviso.accion.ruta}
            onClick={onCerrar}
            className={`${CLASE_BOTON} ${aviso.accion.primaria ? 'bg-accent text-white hover:bg-accent-hover' : 'bg-accent-soft text-accent-ink'}`}
          >
            {aviso.accion.texto}
          </Link>
          {aviso.postergable && (
            <button
              type="button"
              onClick={onCerrar}
              className={`${CLASE_BOTON} font-medium text-meta hover:bg-panel`}
            >
              Más tarde
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function BotonCerrar({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Cerrar aviso"
      onClick={onClick}
      className="-mr-2 -mt-2 inline-flex size-11 items-center justify-center self-start justify-self-end rounded-control text-meta hover:bg-panel md:size-9"
    >
      <X aria-hidden className="size-4" />
    </button>
  );
}
