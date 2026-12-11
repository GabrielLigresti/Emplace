import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import type { Metricas } from '@pgim/shared';
import { useSesion } from '../../../auth/SesionProvider';
import { Panel, claseBoton } from '../../../components/ui';
import { formatoFecha, formatoLista, formatoPesosEnteros, sumarDias } from '../../../lib/formato';

// Proyección de ventas de la semana siguiente. El botón lleva al asistente de apertura, solo
// para quien tiene el permiso de esa sección.
export function SemanaQueViene({ m, className = '' }: { m: Metricas; className?: string }) {
  const { tienePermiso } = useSesion();
  const { total, semanaDesde, sinPronostico } = m.proyeccion;

  return (
    <Panel titulo="La semana que viene" className={className}>
      <p className="-mt-2 text-xs leading-[17px] text-meta">
        Del {formatoFecha(semanaDesde)} al {formatoFecha(sumarDias(semanaDesde, 6))}, según las
        reservas y el historial de ventas
      </p>
      <p className="mt-2 text-[22px] font-semibold leading-7 tracking-tight tabular-nums text-ink">
        {formatoPesosEnteros(total)}
      </p>
      <p className="text-xs leading-[17px] text-meta">de ventas proyectadas</p>
      {sinPronostico.length > 0 && (
        <p className="mt-2 text-sm text-meta">
          La proyección no incluye {formatoLista(sinPronostico)}: todavía no tiene pronóstico.
        </p>
      )}
      {tienePermiso('apertura.consultar') && (
        <div className="mt-4">
          <Link
            to="/panel/apertura"
            className={`${claseBoton('tonal')} max-sm:w-full max-sm:!whitespace-normal`}
          >
            Planificar en el asistente de apertura
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
      )}
    </Panel>
  );
}
