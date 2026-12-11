import { ArrowDown, ArrowUp, Minus, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Cambio } from './lectura';

const CLASE_TONO = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  igual: 'bg-panel text-meta',
} as const;

// Cambio contra el período anterior: el tono nunca va solo en el color, siempre con ícono y texto.
// Una alerta usa el triángulo; una mejora, la flecha de su dirección.
export function PildoraCambio({ cambio }: { cambio: Cambio | null }) {
  if (!cambio) return null;
  const Icono: LucideIcon =
    cambio.tono === 'warn'
      ? TriangleAlert
      : cambio.direccion === 'sube'
        ? ArrowUp
        : cambio.direccion === 'baja'
          ? ArrowDown
          : Minus;
  return (
    <span
      className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${CLASE_TONO[cambio.tono]}`}
    >
      <Icono aria-hidden className="size-3" strokeWidth={2} />
      {cambio.tono !== 'igual' && (
        <span className="sr-only">{cambio.tono === 'ok' ? 'mejoró ' : 'empeoró '}</span>
      )}
      {cambio.texto}
    </span>
  );
}
