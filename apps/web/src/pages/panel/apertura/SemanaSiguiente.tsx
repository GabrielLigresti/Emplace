import { useMemo } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import type { AsistenteApertura } from '@pgim/shared';
import { Aviso, Boton, Vacio } from '../../../components/ui';
import { sumarDias } from '../../../lib/formato';
import { DetalleServicio } from './DetalleServicio';
import { GrillaServicios, useSeleccion } from './GrillaServicios';
import { useAsignacion } from './ModalAsignar';
import { Pendientes, StockVerificado } from './Pendientes';
import {
  lineaPersonalCompleto,
  pendientesDeSiguiente,
  serviciosDeSiguiente,
  tituloDePendientes,
} from './servicios';

// La semana que viene: lo que se planifica y se confirma.
export function SemanaSiguiente({
  asistente,
  puedeRegenerar,
  onRegenerar,
  onRecargar,
}: {
  asistente: AsistenteApertura;
  // Con la semana editable, el aviso de reservas nuevas ofrece regenerar.
  puedeRegenerar: boolean;
  onRegenerar(): void;
  // Vuelve a pedir la semana sin mostrar «cargando».
  onRecargar(): Promise<void>;
}) {
  const { semanaDesde, franjas, diasCierre, pronosticos, planificacion, reservasNuevas } =
    asistente;
  const servicios = useMemo(() => serviciosDeSiguiente(asistente), [asistente]);
  const sel = useSeleccion(servicios, 'siguiente');
  const confirmada = planificacion.estado === 'CONFIRMADA';
  const asignar = useAsignacion({ sel, publicado: confirmada, onRecargar });
  const pendientes = useMemo(() => pendientesDeSiguiente(asistente), [asistente]);
  const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(semanaDesde, i));

  if (franjas.length === 0) {
    return (
      <Vacio
        icono={TrendingUp}
        titulo="La sucursal no tiene servicios activos."
        texto="Configurá los servicios de la sucursal para poder pronosticar la semana."
      />
    );
  }
  if (pronosticos.length === 0) {
    return (
      <Vacio
        icono={TrendingUp}
        titulo="Todavía no hay pronóstico guardado."
        texto="Tocá Regenerar para calcular la semana."
      />
    );
  }

  const error = pronosticos.find((p) => p.errorSemanal !== null)?.errorSemanal ?? null;

  return (
    <div className="grid gap-4">
      <Pendientes
        titulo={tituloDePendientes('siguiente', confirmada)}
        pendientes={pendientes}
        linea={lineaPersonalCompleto({
          servicios,
          vista: 'siguiente',
          hayPendientes: pendientes.length > 0,
          personalConocido: true,
        })}
        puedeAsignar={asignar.puedeAsignar}
        puedeVerStock={asignar.puedeVerStock}
        onAsignar={asignar.pedir}
        pie={<StockVerificado generadaEn={planificacion.generadaEn} />}
      />

      {reservasNuevas > 0 && (
        <Aviso
          tono="info"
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
          {confirmada && ' El personal necesario ya se recalculó.'}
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
            detalleMovil={(s) => (
              <DetalleServicio servicio={s} insertado accionPersonal={asignar.accionPersonal} />
            )}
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
        {sel.servicio && (
          <DetalleServicio servicio={sel.servicio} accionPersonal={asignar.accionPersonal} />
        )}
      </div>
      {asignar.modal}
    </div>
  );
}
