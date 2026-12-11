import { useState } from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import type { AsistenteApertura, PlanificacionSemana } from '@pgim/shared';
import { Aviso, Boton, Modal } from '../../../components/ui';
import { ApiError, api } from '../../../lib/api';
import {
  resumenDeConfirmacion,
  resumenPorPersona,
  textoReservasNuevas,
  type Pendiente,
  type PersonaDelResumen,
  type ServicioVista,
} from './servicios';

export function ModalRegenerar({
  onCerrar,
  onCambio,
  onRegenerado,
}: {
  onCerrar(): void;
  onCambio(): void;
  onRegenerado(datos: AsistenteApertura): void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmar() {
    setEnviando(true);
    setError(null);
    try {
      onRegenerado(
        await api<AsistenteApertura>('/apertura/pronostico/regenerar', { method: 'POST' }),
      );
    } catch (e) {
      // 409: otra sesión ya confirmó la semana, que ya no se puede regenerar.
      if (e instanceof ApiError && e.status === 409) onCambio();
      else setError(e instanceof ApiError ? e.message : 'No se pudo regenerar');
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="¿Regenerar la semana?" onCerrar={onCerrar} ancho="max-w-md">
      <p className="text-sm text-text">
        Se vuelven a calcular el pronóstico, los turnos y las alertas con las reservas y la
        configuración actuales. Los turnos que asignaste a mano también se rehacen.
      </p>
      <div className="mt-3">
        <Aviso>{error}</Aviso>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
          Cancelar
        </Boton>
        <Boton onClick={() => void confirmar()} disabled={enviando}>
          {enviando ? 'Regenerando…' : 'Regenerar'}
        </Boton>
      </div>
    </Modal>
  );
}

function ListaDePersonas({ titulo, personas }: { titulo: string; personas: PersonaDelResumen[] }) {
  if (personas.length === 0) return null;
  return (
    <div>
      <h4 className="text-xs leading-4 font-medium text-meta">{titulo}</h4>
      <ul className="mt-0.5">
        {personas.map((p) => (
          <li key={p.empleadoId} className="flex justify-between gap-3 py-0.5 text-sm leading-5">
            <span className="min-w-0 text-text [overflow-wrap:anywhere]">{p.nombre}</span>
            <span className="shrink-0 text-meta tabular-nums">{p.texto}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ModalConfirmar({
  plan,
  servicios,
  pendientes,
  reservasNuevas,
  onCerrar,
  onCambio,
  onConfirmada,
}: {
  plan: PlanificacionSemana;
  // Con esto se arma el resumen de lo que queda sin resolver.
  servicios: ServicioVista[];
  pendientes: Pendiente[];
  reservasNuevas: number;
  onCerrar(): void;
  onCambio(): void;
  onConfirmada(datos: AsistenteApertura): void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resumen = resumenDeConfirmacion(servicios, pendientes);
  const personas = resumenPorPersona(plan.turnos);
  const textoNuevas = textoReservasNuevas(reservasNuevas);

  async function confirmar() {
    setEnviando(true);
    setError(null);
    try {
      await api(`/apertura/planificacion/${plan.id}/confirmar`, { method: 'POST' });
    } catch (e) {
      // 404: otra sesión regeneró la semana y esta planificación ya no existe;
      // 409: otra sesión la confirmó. En los dos casos hay que revisar lo vigente.
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) {
        onCambio();
      } else {
        setError(e instanceof ApiError ? e.message : 'No se pudo confirmar');
        setEnviando(false);
      }
      return;
    }
    try {
      onConfirmada(await api<AsistenteApertura>('/apertura/pronostico'));
    } catch {
      onCerrar();
    }
    setEnviando(false);
  }

  return (
    <Modal
      titulo="¿Confirmar los turnos?"
      onCerrar={onCerrar}
      ancho="max-w-md"
      pie={
        <>
          <Aviso>{error}</Aviso>
          <div className={`flex justify-end gap-2 ${error ? 'mt-3' : ''}`}>
            <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
              Cancelar
            </Boton>
            <Boton onClick={() => void confirmar()} disabled={enviando}>
              {enviando ? 'Confirmando…' : 'Confirmar turnos'}
            </Boton>
          </div>
        </>
      }
    >
      <p className="text-sm text-text">
        Los empleados asignados van a ver sus turnos de la semana. Después de confirmar no se pueden
        regenerar.
      </p>
      {(resumen.personal || textoNuevas || resumen.faltantes.length > 0) && (
        <ul className="mt-3 grid gap-1.5 text-sm">
          {resumen.personal && (
            <li
              className={`flex items-start gap-2 ${resumen.personalCompleto ? 'text-text' : 'text-warn'}`}
            >
              {resumen.personalCompleto ? (
                <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" />
              ) : (
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              )}
              {resumen.personal}
            </li>
          )}
          {textoNuevas && (
            <li className="flex items-start gap-2 text-warn">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {textoNuevas}
            </li>
          )}
          {resumen.faltantes.map((f, i) => (
            <li
              key={`${f.texto}-${i}`}
              className={`flex items-start gap-2 font-semibold [overflow-wrap:anywhere] ${
                f.tono === 'bad' ? 'text-bad' : 'text-warn'
              }`}
            >
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {f.texto}
            </li>
          ))}
        </ul>
      )}
      {(personas.mozos.length > 0 || personas.cocineros.length > 0) && (
        <div className="mt-3 grid gap-2 border-t border-line pt-3">
          <h3 className="text-[13px] leading-5 font-semibold text-ink">Quiénes trabajan</h3>
          <ListaDePersonas titulo="Mozos" personas={personas.mozos} />
          <ListaDePersonas titulo="Cocineros" personas={personas.cocineros} />
        </div>
      )}
    </Modal>
  );
}
