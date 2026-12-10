import { useState } from 'react';
import type { AsistenteApertura, PlanificacionSemana } from '@pgim/shared';
import { Aviso, Boton, Modal } from '../../../components/ui';
import { ApiError, api } from '../../../lib/api';
import { cantidadFaltantes } from './GrillaTurnos';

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
        Se vuelve a calcular el pronóstico con las reservas y la configuración actuales, y se
        rehacen los turnos y las alertas de la semana. Lo que había quedado guardado se reemplaza.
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

export function ModalConfirmar({
  plan,
  onCerrar,
  onCambio,
  onConfirmada,
}: {
  plan: PlanificacionSemana;
  onCerrar(): void;
  onCambio(): void;
  onConfirmada(datos: AsistenteApertura): void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const faltan = cantidadFaltantes(plan);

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
    <Modal titulo="¿Confirmar los turnos?" onCerrar={onCerrar} ancho="max-w-md">
      <p className="text-sm text-text">
        Los empleados asignados van a ver sus turnos de la semana. Después de confirmar no se pueden
        regenerar.
      </p>
      {faltan > 0 && (
        <p className="mt-2 text-sm font-semibold text-warn">
          Todavía falta cubrir {faltan} {faltan === 1 ? 'puesto' : 'puestos'}.
        </p>
      )}
      <div className="mt-3">
        <Aviso>{error}</Aviso>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
          Cancelar
        </Boton>
        <Boton onClick={() => void confirmar()} disabled={enviando}>
          {enviando ? 'Confirmando…' : 'Confirmar turnos'}
        </Boton>
      </div>
    </Modal>
  );
}
