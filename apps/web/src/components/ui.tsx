import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { TriangleAlert, CircleCheck, Info, Loader2, X, type LucideIcon } from 'lucide-react';
import { infoEstado, type EntidadConEstado, type Publico, type Tono } from '../lib/estados';

// Piezas visuales comunes. Los colores salen de los tokens de index.css.

// Dónde se usa la pantalla: escritorio, tablet de cocina y salón, o celular del comensal.
export type Densidad = 'compacta' | 'tactil' | 'comensal';

// Campo decimal: texto con teclado numérico. Un input type="number" rechaza la
// coma, y el teclado en español del celular (sobre todo en iPhone) la usa como
// separador decimal; aNumero acepta los dos.
export const propsDecimal = {
  type: 'text',
  inputMode: 'decimal',
  autoComplete: 'off',
  pattern: '[0-9]*[.,]?[0-9]+',
  title: 'Usá números; para los decimales, coma o punto',
} as const;

// En el celular el texto va a 16 px: con menos, iOS hace zoom al enfocar el campo.
export const claseInput =
  'w-full min-h-11 rounded-control border border-control bg-surface px-3 text-[16px] text-text aria-invalid:border-bad sm:min-h-9 sm:text-sm focus:border-accent focus:outline-none focus:ring-3 focus:ring-accent/20 disabled:bg-panel disabled:text-meta';

type Variante = 'principal' | 'secundario' | 'tonal' | 'peligro' | 'fantasma' | 'peligroFantasma';

const VARIANTES: Record<Variante, string> = {
  principal:
    'border border-accent bg-accent text-white hover:border-accent-hover hover:bg-accent-hover',
  secundario: 'border border-control bg-surface text-text hover:bg-panel',
  tonal: 'border border-accent/20 bg-accent-soft text-accent-ink hover:bg-accent/15',
  peligro: 'border border-bad/30 bg-surface text-bad hover:bg-bad-soft',
  fantasma: 'border border-transparent bg-transparent text-meta hover:bg-panel hover:text-text',
  peligroFantasma: 'border border-transparent bg-transparent text-bad hover:bg-bad-soft',
};

const ALTURAS: Record<Densidad, string> = {
  compacta: 'min-h-11 px-3 text-sm sm:min-h-9',
  comensal: 'min-h-11 px-4 text-sm font-semibold',
  tactil: 'min-h-12 px-4 text-base font-semibold',
};

// Clases de un botón, para un enlace que se ve como botón.
export const claseBoton = (variante: Variante, densidad: Densidad = 'compacta') =>
  `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-control font-medium disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTES[variante]} ${ALTURAS[densidad]}`;

// Un solo botón principal por pantalla; las acciones repetidas en filas o tarjetas van en tonal.
export function Boton({
  variante = 'principal',
  densidad = 'compacta',
  className = '',
  ...props
}: ComponentProps<'button'> & { variante?: Variante; densidad?: Densidad }) {
  return (
    <button type="button" {...props} className={`${claseBoton(variante, densidad)} ${className}`} />
  );
}

// La etiqueta se asocia al control por id (y no envolviéndolo) para que el
// nombre accesible sea solo la etiqueta, sin el texto de las opciones.
export function Campo({
  etiqueta,
  ayuda,
  error,
  children,
  className = '',
}: {
  etiqueta: string;
  ayuda?: string;
  error?: string;
  children: ReactElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>;
  className?: string;
}) {
  const id = useId();
  const idAyuda = `${id}-ayuda`;
  const idError = `${id}-error`;
  // Respeta la descripción que ya traiga el control (por ejemplo, un texto fuera del campo).
  const propia = isValidElement(children) ? children.props['aria-describedby'] : undefined;
  const descripcion = [propia, ayuda && idAyuda, error && idError].filter(Boolean).join(' ');
  const control = isValidElement(children)
    ? cloneElement(children, {
        id,
        ...(descripcion && { 'aria-describedby': descripcion }),
        ...(error && { 'aria-invalid': true }),
      })
    : children;
  return (
    <div className={`space-y-1 ${className}`}>
      <label htmlFor={id} className="block text-sm font-medium text-text">
        {etiqueta}
      </label>
      {control}
      {ayuda && (
        <p id={idAyuda} className="text-xs text-meta">
          {ayuda}
        </p>
      )}
      {error && (
        <p id={idError} className="flex items-center gap-1 text-xs text-bad">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

export function Casilla({
  etiqueta,
  checked,
  onChange,
  disabled,
}: {
  etiqueta: string;
  checked: boolean;
  onChange(valor: boolean): void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-9 items-center gap-2 text-sm text-text">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 rounded border-line-strong accent-accent"
      />
      {etiqueta}
    </label>
  );
}

const CLASES_AVISO = {
  ok: { clase: 'border-ok/30 bg-ok-soft text-ok', icono: CircleCheck },
  bad: { clase: 'border-bad/30 bg-bad-soft text-bad', icono: TriangleAlert },
  warn: { clase: 'border-warn/30 bg-warn-soft text-warn', icono: TriangleAlert },
  // Nota informativa: no es un error ni una confirmación.
  info: { clase: 'border-line-strong bg-panel text-meta', icono: Info },
};

// Mensaje dentro de la pantalla. Por defecto, un error; `info` es una nota neutra. Con `accion` (un botón discreto) se
// ubica a la derecha del texto y, si no entra, baja debajo.
export function Aviso({
  children,
  tono = 'bad',
  accion,
}: {
  children: ReactNode;
  tono?: 'ok' | 'bad' | 'warn' | 'info';
  accion?: ReactNode;
}) {
  if (!children) return null;
  const { clase, icono: Icono } = CLASES_AVISO[tono];
  return (
    <div
      role={tono === 'bad' ? 'alert' : 'status'}
      className={`flex gap-2 rounded-panel border px-3 py-2 text-sm ${
        accion ? 'flex-wrap items-center' : 'items-start'
      } ${clase}`}
    >
      <Icono aria-hidden className={`size-4 shrink-0 ${accion ? '' : 'mt-0.5'}`} />
      <span className={accion ? 'min-w-0 flex-1 basis-48' : ''}>{children}</span>
      {accion && <span className="ml-auto">{accion}</span>}
    </div>
  );
}

const CLASES_TONO: Record<Tono, string> = {
  neutro: 'border border-line-strong bg-surface text-meta',
  acento: 'bg-accent-soft text-accent-ink',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
};

const claseEtiqueta =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold';

// Marca corta (Dado de baja, Sin receta…). Para estados del dominio, usar Estado.
export function Etiqueta({ tono = 'neutro', children }: { tono?: Tono; children: ReactNode }) {
  return <span className={`${claseEtiqueta} ${CLASES_TONO[tono]}`}>{children}</span>;
}

// Estado de una entidad, siempre con ícono y texto, según lib/estados.ts.
export function Estado({
  entidad,
  valor,
  publico,
  etiqueta: otraEtiqueta,
}: {
  entidad: EntidadConEstado;
  valor: string;
  publico?: Publico;
  // Reemplaza el texto del estado sin cambiar su tono ni su ícono.
  etiqueta?: string;
}) {
  const info = infoEstado(entidad, valor, publico);
  const { tono, icono: Icono, gira } = info;
  const etiqueta = otraEtiqueta ?? info.etiqueta;
  return (
    <span className={`${claseEtiqueta} ${CLASES_TONO[tono]}`}>
      <Icono
        aria-hidden
        className={`size-3.5 ${gira ? 'motion-safe:animate-spin' : ''}`}
        strokeWidth={2.4}
      />
      {etiqueta}
    </span>
  );
}

export function EncabezadoPagina({
  titulo,
  descripcion,
  accion,
  estado,
}: {
  titulo: string;
  descripcion?: string;
  accion?: ReactNode;
  // Aviso breve junto al título (por ejemplo "Actualizando…"); la región se mantiene montada
  // para que los lectores de pantalla lo anuncien al aparecer.
  estado?: string;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <h1 className="min-w-0 text-xl font-semibold tracking-tight text-ink [overflow-wrap:anywhere]">
            {titulo}
          </h1>
          {/* Solo en las páginas que pasan `estado`: la región queda montada (vacía) para
              que el lector de pantalla anuncie el texto cuando aparece. */}
          {estado !== undefined && (
            <span
              role="status"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-accent"
            >
              {estado && <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />}
              {estado}
            </span>
          )}
        </div>
        {descripcion && <p className="text-sm text-meta">{descripcion}</p>}
      </div>
      {accion}
    </div>
  );
}

// Contenedor con borde: lo apoyado lleva borde, no sombra.
export function Panel({
  titulo,
  accion,
  children,
  className = '',
}: {
  titulo?: string;
  accion?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-panel border border-line bg-surface p-4 ${className}`}>
      {(titulo || accion) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {titulo && <h2 className="text-lg font-semibold text-ink">{titulo}</h2>}
          {accion}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({
  etiqueta,
  valor,
  detalle,
  tono = 'neutro',
}: {
  etiqueta: string;
  valor: ReactNode;
  detalle?: ReactNode;
  tono?: 'neutro' | 'warn';
}) {
  const color = tono === 'warn' ? 'text-warn' : 'text-ink';
  return (
    <div className="grid gap-0.5 rounded-panel border border-line bg-panel px-3 py-2.5">
      <span className="text-xs text-meta">{etiqueta}</span>
      <span className={`text-xl font-semibold ${color}`}>{valor}</span>
      {detalle && (
        <span
          className={`flex items-center gap-1 text-xs ${tono === 'warn' ? 'text-warn' : 'text-meta'}`}
        >
          {tono === 'warn' && <TriangleAlert aria-hidden className="size-3.5" />}
          {detalle}
        </span>
      )}
    </div>
  );
}

// Estado vacío: qué falta y cómo empezar.
export function Vacio({
  icono: Icono,
  titulo,
  texto,
  accion,
}: {
  icono: LucideIcon;
  titulo: string;
  texto?: string;
  accion?: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-2 rounded-panel border border-dashed border-line-strong px-4 py-8 text-center">
      <Icono aria-hidden className="size-7 text-meta" strokeWidth={1.6} />
      <p className="font-semibold text-ink">{titulo}</p>
      {texto && <p className="max-w-sm text-sm text-meta">{texto}</p>}
      {accion}
    </div>
  );
}

// Selector de 2 a 4 opciones (Almuerzo / Cena, cambio de vista). Se mueve con las flechas.
export function Segmentado<T extends string>({
  opciones,
  valor,
  onCambiar,
  etiqueta,
  descritoPor,
  completo = false,
  alta = false,
}: {
  // Una opción deshabilitada se ve pero no se elige, ni con las flechas.
  opciones: { valor: T; texto: string; deshabilitada?: boolean }[];
  valor: T;
  onCambiar(valor: T): void;
  etiqueta: string;
  // Id del texto que explica las opciones (por ejemplo, por qué una está deshabilitada).
  descritoPor?: string;
  // Ocupa todo el ancho, con las opciones repartidas en partes iguales.
  completo?: boolean;
  // Opciones de 44 px en el celular (zona de toque), para filtros que se usan con el dedo.
  alta?: boolean;
}) {
  function alPresionar(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const elegibles = opciones.filter((o) => !o.deshabilitada || o.valor === valor);
    const i = elegibles.findIndex((o) => o.valor === valor);
    const paso = e.key === 'ArrowRight' ? 1 : -1;
    const siguiente = elegibles[(i + paso + elegibles.length) % elegibles.length];
    if (!siguiente || siguiente.valor === valor) return;
    onCambiar(siguiente.valor);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-valor="${siguiente.valor}"]`)?.focus();
  }
  return (
    <div
      role="radiogroup"
      aria-label={etiqueta}
      aria-describedby={descritoPor}
      onKeyDown={alPresionar}
      className={`max-w-full gap-1 rounded-panel border border-line-strong bg-surface p-1 ${
        completo ? 'grid auto-cols-fr grid-flow-col' : 'inline-flex'
      }`}
    >
      {opciones.map((o) => {
        const activa = o.valor === valor;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={activa}
            tabIndex={activa ? 0 : -1}
            data-valor={o.valor}
            disabled={o.deshabilitada && !activa}
            onClick={() => onCambiar(o.valor)}
            className={`${alta ? 'min-h-11' : 'min-h-9'} rounded-control px-3 text-sm disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 ${
              activa
                ? 'bg-accent-soft font-semibold text-accent-ink'
                : 'text-meta enabled:hover:text-text'
            }`}
          >
            {o.texto}
          </button>
        );
      })}
    </div>
  );
}

// Filtros y categorías.
export function Chip({
  seleccionado,
  onClick,
  children,
}: {
  seleccionado: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={seleccionado}
      onClick={onClick}
      className={`min-h-11 whitespace-nowrap rounded-full border px-4 text-sm font-medium ${
        seleccionado
          ? 'border-accent bg-accent text-white'
          : 'border-line-strong bg-surface text-text hover:bg-panel'
      }`}
    >
      {children}
    </button>
  );
}

// Interruptor de encendido y apagado: pista de 44×24 y perilla blanca. Sin texto a
// la vista lleva `nombre` (aria-label); con `children`, el texto va al lado y el
// botón entero es el objetivo.
export function Interruptor({
  activo,
  onCambiar,
  nombre,
  disabled,
  descritoPor,
  children,
  className = '',
}: {
  activo: boolean;
  onCambiar(valor: boolean): void;
  nombre?: string;
  disabled?: boolean;
  // Ids de los textos que describen el interruptor.
  descritoPor?: string;
  children?: ReactNode;
  className?: string;
}) {
  const pista = (
    <span
      aria-hidden
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${activo ? 'bg-accent' : 'bg-control'}`}
    >
      <span
        className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-surface shadow-sm transition-transform ${activo ? 'translate-x-5' : ''}`}
      />
    </span>
  );
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-label={children ? undefined : nombre}
      aria-describedby={descritoPor}
      disabled={disabled}
      onClick={() => onCambiar(!activo)}
      className={`${children ? 'inline-flex min-h-11 items-center gap-2.5 rounded-control pr-2 text-base font-medium text-text sm:min-h-9 sm:text-sm' : 'inline-flex shrink-0 rounded-full'} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {pista}
      {children}
    </button>
  );
}

// Panel modal para los formularios de alta y edición. En el celular ocupa toda
// la pantalla; en la PC queda centrado.
//
// Con `lateral`, desde sm se abre como panel a la derecha, a toda la altura, para
// formularios largos que conviene editar sin perder de vista la página. `pie` queda
// fijo abajo, fuera del scroll y dentro de la trampa de foco.
export function Modal({
  titulo,
  onCerrar,
  children,
  ancho,
  lateral = false,
  pie,
}: {
  titulo: string;
  onCerrar(): void;
  children: ReactNode;
  // Centrado: max-w-lg por defecto. Lateral: 560 px desde sm por defecto.
  ancho?: string;
  lateral?: boolean;
  pie?: ReactNode;
}) {
  const dialogo = useRef<HTMLDivElement>(null);
  // onCerrar suele llegar como función nueva en cada render: se guarda en un
  // ref para que el efecto corra una sola vez y no le robe el foco a un campo.
  const cerrar = useRef(onCerrar);
  useEffect(() => {
    cerrar.current = onCerrar;
  });
  const esLateral = useRef(lateral);

  // Al abrir, el foco pasa al diálogo; al cerrar, vuelve a donde estaba.
  // Escape cierra desde cualquier lugar de la página.
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const d = dialogo.current;
    // Un campo que ya tomó el foco (autoFocus) se respeta; si no, el marcado con
    // data-autofocus o el primero (data-autofocus evita el autoFocus de React, que
    // enfoca antes de este efecto y haría perder a dónde devolver el foco).
    // El panel lateral en el celular enfoca el diálogo: abrir el teclado taparía
    // el formulario largo que hay que recorrer.
    const enfocarCampo = !esLateral.current || window.matchMedia('(min-width: 640px)').matches;
    if (d && !d.contains(document.activeElement)) {
      const campo =
        d.querySelector<HTMLElement>('[data-autofocus]:not([disabled])') ??
        d.querySelector<HTMLElement>(
          'input:not([type="hidden"]):not([type="file"]):not([disabled]), select:not([disabled]), textarea:not([disabled])',
        );
      (enfocarCampo && campo ? campo : d).focus();
    }
    const alPresionar = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        cerrar.current();
      } else if (e.key === 'Tab' && d) {
        // El foco no sale del diálogo: Tab y Shift+Tab dan la vuelta.
        const foco = [
          ...d.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ];
        if (foco.length === 0) {
          e.preventDefault();
          d.focus();
          return;
        }
        const primero = foco[0];
        const ultimo = foco[foco.length - 1];
        const activo = document.activeElement;
        if (e.shiftKey && (activo === primero || activo === d)) {
          e.preventDefault();
          ultimo?.focus();
        } else if (!e.shiftKey && activo === ultimo) {
          e.preventDefault();
          primero?.focus();
        } else if (!d.contains(activo)) {
          e.preventDefault();
          primero?.focus();
        }
      }
    };
    document.addEventListener('keydown', alPresionar);
    return () => {
      document.removeEventListener('keydown', alPresionar);
      anterior?.focus();
    };
  }, []);

  return (
    <div
      className={
        lateral
          ? 'fixed inset-0 z-30 flex items-stretch justify-end bg-ink/40'
          : 'fixed inset-0 z-30 flex items-stretch justify-center bg-ink/40 sm:items-center sm:p-4'
      }
    >
      <div
        ref={dialogo}
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        tabIndex={-1}
        className={
          lateral
            ? `flex h-full w-full flex-col bg-surface shadow-flotante outline-none ${ancho ?? 'sm:max-w-[560px]'}`
            : `flex max-h-full w-full flex-col bg-surface shadow-flotante outline-none sm:rounded-panel ${ancho ?? 'max-w-lg'}`
        }
      >
        <div
          className={
            lateral
              ? 'flex items-center justify-between gap-3 border-b border-line py-2 pl-4 pr-2 sm:py-3 sm:pl-6 sm:pr-3'
              : 'flex items-center justify-between gap-3 border-b border-line px-4 py-2'
          }
        >
          <h2
            className={
              lateral
                ? 'min-w-0 truncate text-lg font-semibold text-ink sm:text-xl sm:tracking-[-0.025em]'
                : 'min-w-0 text-lg font-semibold text-ink'
            }
          >
            {titulo}
          </h2>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="flex size-11 shrink-0 items-center justify-center rounded-control text-meta hover:bg-panel"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <div className={lateral ? 'flex-1 overflow-y-auto p-4 sm:p-6' : 'overflow-y-auto p-4'}>
          {children}
        </div>
        {pie && (
          <div className="shrink-0 border-t border-line bg-surface px-4 pb-4 pt-3 sm:px-6 sm:pb-3">
            {pie}
          </div>
        )}
      </div>
    </div>
  );
}

export function EstadoCarga({
  cargando,
  error,
  onReintentar,
}: {
  cargando: boolean;
  error: string | null;
  onReintentar?: () => void;
}) {
  if (error) {
    return (
      <div className="grid justify-items-start gap-3">
        <Aviso>{error}</Aviso>
        {onReintentar && (
          <Boton variante="tonal" onClick={onReintentar}>
            Reintentar
          </Boton>
        )}
      </div>
    );
  }
  if (cargando) return <p className="text-sm text-meta">Cargando…</p>;
  return null;
}
