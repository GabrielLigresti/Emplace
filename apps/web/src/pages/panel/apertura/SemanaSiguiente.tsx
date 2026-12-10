import { useMemo, type ReactNode } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import type { AsistenteApertura } from '@pgim/shared';
import { Aviso, Boton, Vacio } from '../../../components/ui';
import { formatoPesosEnteros, sumarDias } from '../../../lib/formato';
import { DetalleServicio } from './DetalleServicio';
import { BarraSemana, Cifra, GrillaServicios, useSeleccion } from './GrillaServicios';
import { serviciosDeSiguiente } from './servicios';

// La semana que viene: lo que se planifica y se confirma.
export function SemanaSiguiente({
  asistente,
  selector,
  puedeRegenerar,
  onRegenerar,
}: {
  asistente: AsistenteApertura;
  // Selector de semana, que la página comparte con las dos vistas.
  selector: ReactNode;
  // Con la semana editable, el aviso de reservas nuevas ofrece regenerar.
  puedeRegenerar: boolean;
  onRegenerar(): void;
}) {
  const { semanaDesde, franjas, diasCierre, pronosticos, planificacion, reservasNuevas } =
    asistente;
  const servicios = useMemo(() => serviciosDeSiguiente(asistente), [asistente]);
  const sel = useSeleccion(servicios, 'siguiente');
  const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(semanaDesde, i));

  if (franjas.length === 0) {
    return (
      <>
        <div className="mb-4">{selector}</div>
        <Vacio
          icono={TrendingUp}
          titulo="La sucursal no tiene servicios activos."
          texto="Configurá los servicios de la sucursal para poder pronosticar la semana."
        />
      </>
    );
  }
  if (pronosticos.length === 0) {
    return (
      <>
        <div className="mb-4">{selector}</div>
        <Vacio
          icono={TrendingUp}
          titulo="Todavía no hay pronóstico guardado."
          texto="Tocá Regenerar para calcular la semana."
        />
      </>
    );
  }

  const cubiertos = servicios.reduce((n, s) => n + s.cubiertos, 0);
  const ingreso = servicios.reduce((n, s) => n + (s.ingreso ?? 0), 0);
  const error = pronosticos.find((p) => p.errorSemanal !== null)?.errorSemanal ?? null;

  return (
    <div className="grid gap-4">
      <BarraSemana selector={selector}>
        <Cifra>{cubiertos}</Cifra> cubiertos estimados ·{' '}
        <Cifra>{formatoPesosEnteros(ingreso)}</Cifra> de ingreso
      </BarraSemana>

      {reservasNuevas > 0 && (
        <Aviso
          tono="ok"
          accion={
            puedeRegenerar ? (
              <Boton variante="secundario" onClick={onRegenerar}>
                <RefreshCw aria-hidden className="size-4" />
                Regenerar
              </Boton>
            ) : undefined
          }
        >
          {reservasNuevas === 1
            ? 'Entró 1 reserva desde que se generó.'
            : `Entraron ${reservasNuevas} reservas desde que se generó.`}
          {planificacion.estado === 'CONFIRMADA' && ' El personal necesario ya se recalculó.'}
        </Aviso>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="grid min-w-0 gap-4">
          <GrillaServicios
            servicios={servicios}
            fechas={fechas}
            franjas={franjas}
            diasCierre={diasCierre}
            hoy={null}
            elegida={sel.elegida}
            onElegir={sel.elegir}
            abierta={sel.abierta}
            onAbrir={sel.abrir}
            detalleMovil={(s) => <DetalleServicio servicio={s} insertado />}
            leyenda={['Ya reservados', 'Total estimado']}
            pie={
              <>
                <p>
                  El estimado sale de las reservas y el historial de ventas.{' '}
                  {error !== null
                    ? `Error medio del total semanal: ${Math.round(error)} %.`
                    : 'Todavía no hay semanas suficientes para medir el error.'}
                </p>
                {asistente.semanasHistorial < 4 && (
                  <p>Con poco historial, el rango es más amplio.</p>
                )}
              </>
            }
          />
        </div>
        {sel.servicio && <DetalleServicio servicio={sel.servicio} />}
      </div>
    </div>
  );
}
