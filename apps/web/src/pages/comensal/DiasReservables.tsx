import { useEffect, useRef, type KeyboardEvent } from 'react';
import { NOMBRE_DIA, diaSemanaDe } from '@pgim/shared';
import { formatoDiaRelativo, sumarDias } from '../../lib/formato';

// "Hoy", "Mañana" o "jue 10".
function textoDia(fecha: string, hoy: string): string {
  if (fecha === hoy) return 'Hoy';
  if (fecha === sumarDias(hoy, 1)) return 'Mañana';
  return `${NOMBRE_DIA[diaSemanaDe(fecha)].slice(0, 3)} ${Number(fecha.slice(8, 10))}`;
}

// Tira horizontal con los días en que la sucursal abre. Es un grupo de opciones:
// entra con Tab al elegido y se mueve con las flechas.
export function DiasReservables({
  dias,
  elegido,
  hoy,
  onElegir,
}: {
  dias: string[];
  elegido: string | null;
  hoy: string;
  onElegir(fecha: string): void;
}) {
  const tira = useRef<HTMLDivElement>(null);

  // Mantiene a la vista el día elegido (por ejemplo, al moverse con el teclado).
  useEffect(() => {
    tira.current
      ?.querySelector<HTMLElement>('[aria-checked="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [elegido]);

  function alPresionar(e: KeyboardEvent<HTMLDivElement>) {
    const paso =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!paso && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const actual = elegido ? dias.indexOf(elegido) : 0;
    const destino = e.key === 'Home' ? 0 : e.key === 'End' ? dias.length - 1 : actual + paso;
    const fecha = dias[destino];
    if (!fecha) return;
    onElegir(fecha);
    tira.current?.querySelector<HTMLButtonElement>(`[data-fecha="${fecha}"]`)?.focus();
  }

  return (
    <div
      ref={tira}
      role="radiogroup"
      aria-label="Fecha"
      onKeyDown={alPresionar}
      className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1"
    >
      {dias.map((fecha) => {
        const activo = fecha === elegido;
        // El nombre accesible empieza con el texto visible ("jue 10"), para quien
        // lo elige por voz, y suma la fecha completa.
        const texto = textoDia(fecha, hoy);
        const completo = formatoDiaRelativo(fecha, hoy);
        return (
          <button
            key={fecha}
            type="button"
            role="radio"
            aria-checked={activo}
            aria-label={completo.startsWith(texto) ? completo : `${texto}, ${completo}`}
            tabIndex={activo ? 0 : -1}
            data-fecha={fecha}
            onClick={() => onElegir(fecha)}
            className={`min-h-11 shrink-0 snap-start whitespace-nowrap rounded-full border px-4 text-sm font-medium tabular-nums ${
              activo
                ? 'border-accent bg-accent text-white'
                : 'border-line-strong bg-surface text-text hover:bg-panel'
            }`}
          >
            {texto}
          </button>
        );
      })}
    </div>
  );
}
