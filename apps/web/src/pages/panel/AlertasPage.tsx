import { useEffect, useState } from 'react';
import { BellOff, CircleAlert, TriangleAlert } from 'lucide-react';
import { EVENTOS_SOCKET, tiposAlertaVisibles, type AlertaPanel } from '@pgim/shared';
import { useSesion } from '../../auth/SesionProvider';
import { useConfirmar } from '../../components/Confirmacion';
import { Aviso, Boton, EncabezadoPagina, EstadoCarga, Vacio } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { TEXTOS_ALERTA, useAlertasPanel } from '../../lib/alertas';
import { formatoHora } from '../../lib/formato';
import { useEventoSocket } from '../../lib/socket';
import { useRecurso } from '../../lib/useRecurso';

const SEVERIDAD = {
  CRITICA: { icono: TriangleAlert, clase: 'text-bad', texto: 'Crítica' },
  ADVERTENCIA: { icono: CircleAlert, clase: 'text-warn', texto: 'Advertencia' },
  INFO: { icono: CircleAlert, clase: 'text-meta', texto: 'Aviso' },
} as const;

// Alertas de la sucursal de trabajo: pedidos rechazados por falta de un
// insumo, platos que se pidieron sin receta (con stock.registrar) y reservas a
// las que el comensal no llegó (con reserva.ver). Llegan en vivo.
export function AlertasPage() {
  const { sesion } = useSesion();
  const { quitar } = useAlertasPanel();
  const confirmar = useConfirmar();
  const [resolviendoTodas, setResolviendoTodas] = useState(false);
  const recurso = useRecurso<AlertaPanel[]>('/alertas');
  const [alertas, setAlertas] = useState<AlertaPanel[]>([]);
  const [error, setError] = useState<string | null>(null);
  const tipos = tiposAlertaVisibles(sesion?.permisos ?? []);
  const veStock = tipos.includes('STOCK_INSUFICIENTE');
  const veInasistencias = tipos.includes('INASISTENCIA');

  useEffect(() => {
    if (recurso.datos) setAlertas(recurso.datos);
  }, [recurso.datos]);

  useEventoSocket<AlertaPanel>(EVENTOS_SOCKET.alertaNueva, (alerta) => {
    if (!tipos.includes(alerta.tipo)) return;
    setAlertas((lista) => (lista.some((a) => a.id === alerta.id) ? lista : [alerta, ...lista]));
  });

  async function resolver(alerta: AlertaPanel) {
    setError(null);
    try {
      await api(`/alertas/${alerta.id}/resolver`, { method: 'POST' });
      setAlertas((lista) => lista.filter((a) => a.id !== alerta.id));
      quitar(alerta.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo marcar la alerta');
    }
  }

  // Manda solo las que se ven: una que llegue en vivo mientras tanto queda pendiente.
  async function resolverTodas() {
    const ids = alertas.map((a) => a.id);
    const ok = await confirmar({
      mensaje: `¿Marcar las ${ids.length} alertas como resueltas?`,
      detalle: 'Dejan de aparecer en la lista. Las que lleguen después se siguen mostrando.',
      accion: 'Marcar todas',
      principal: true,
    });
    if (!ok) return;
    setError(null);
    setResolviendoTodas(true);
    try {
      await api('/alertas/resolver', { method: 'POST', body: { ids } });
      const resueltas = new Set(ids);
      setAlertas((lista) => lista.filter((a) => !resueltas.has(a.id)));
      ids.forEach(quitar);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudieron marcar las alertas');
    } finally {
      setResolviendoTodas(false);
    }
  }

  return (
    <section>
      <EncabezadoPagina
        titulo="Alertas"
        descripcion={`${
          veStock && veInasistencias
            ? 'Faltantes de stock, platos sin receta e inasistencias'
            : veStock
              ? 'Faltantes de stock y platos sin receta'
              : 'Reservas a las que el comensal no llegó'
        } en ${sesion?.sucursalActiva?.nombre ?? 'la sucursal'}.`}
        accion={
          alertas.length > 1 && (
            <Boton
              variante="secundario"
              disabled={resolviendoTodas}
              onClick={() => void resolverTodas()}
            >
              Marcar todas resueltas
            </Boton>
          )
        }
      />
      <EstadoCarga cargando={recurso.cargando && !recurso.datos} error={recurso.error} />
      <div className="mb-3">
        <Aviso>{error}</Aviso>
      </div>
      {recurso.datos && alertas.length === 0 && (
        <Vacio
          icono={BellOff}
          titulo={veStock ? 'No hay alertas.' : 'No hay inasistencias.'}
          texto={
            veStock && veInasistencias
              ? 'Si un pedido no se puede confirmar por falta de un insumo, se pide un plato sin receta o un comensal no llega a su reserva, aparece acá.'
              : veStock
                ? 'Si un pedido no se puede confirmar por falta de un insumo, o se pide un plato sin receta, aparece acá.'
                : 'Si un comensal no llega a su reserva, aparece acá.'
          }
        />
      )}
      {alertas.length > 0 && (
        <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
          {alertas.map((a) => {
            const { icono: Icono, clase, texto } = SEVERIDAD[a.severidad];
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Icono aria-hidden className={`size-5 shrink-0 ${clase}`} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">
                    <span className="sr-only">{texto}: </span>
                    {a.descripcion}
                  </p>
                  <p className="text-sm text-meta">
                    {TEXTOS_ALERTA[a.tipo].contexto} · {formatoHora(a.creadaEn)} h
                  </p>
                </div>
                <Boton variante="tonal" onClick={() => void resolver(a)}>
                  Marcar resuelta
                </Boton>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
