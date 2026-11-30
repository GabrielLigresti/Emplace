import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  EVENTOS_SOCKET,
  tiposAlertaVisibles,
  type AlertaPanel,
  type TipoAlertaPanel,
} from '@pgim/shared';
import { useSesion } from '../auth/SesionProvider';
import { useEventoSocket, useConexionSocket } from './socket';
import { useRecurso } from './useRecurso';

// Textos de cada tipo de alerta: los usan la pantalla de alertas y los avisos.
export const TEXTOS_ALERTA: Record<
  TipoAlertaPanel,
  { etiqueta: string; contexto: string; accion: string; ruta: string }
> = {
  STOCK_INSUFICIENTE: {
    etiqueta: 'Stock insuficiente',
    contexto: 'Se rechazó un pedido por falta de stock',
    accion: 'Ver stock',
    ruta: '/panel/stock',
  },
  PLATO_SIN_RECETA: {
    etiqueta: 'Plato sin receta',
    contexto: 'El pedido se confirmó sin descontar stock',
    accion: 'Ver platos',
    ruta: '/panel/platos',
  },
  INASISTENCIA: {
    etiqueta: 'Inasistencia',
    contexto: 'Reserva vencida',
    accion: 'Ver reservas',
    ruta: '/panel/reservas',
  },
};

interface AlertasPanelContexto {
  // Alertas sin resolver de los tipos que ve la sesión, en su sucursal de trabajo.
  sinResolver: number;
  quitar(id: string): void;
}

const SIN_ALERTAS: AlertasPanelContexto = { sinResolver: 0, quitar: () => {} };

const Contexto = createContext<AlertasPanelContexto>(SIN_ALERTAS);

export function useAlertasPanel(): AlertasPanelContexto {
  return useContext(Contexto);
}

// Se monta con key = sucursal de trabajo: al cambiarla empieza de cero.
// Sin permisos de alertas no pide ni escucha nada (la API respondería 403).
export function ProveedorAlertasPanel({ children }: { children: ReactNode }) {
  const { sesion } = useSesion();
  const hayTipos = tiposAlertaVisibles(sesion?.permisos ?? []).length > 0;
  return hayTipos ? (
    <ProveedorConAlertas>{children}</ProveedorConAlertas>
  ) : (
    <Contexto.Provider value={SIN_ALERTAS}>{children}</Contexto.Provider>
  );
}

function ProveedorConAlertas({ children }: { children: ReactNode }) {
  const { sesion } = useSesion();
  const permisos = sesion?.permisos;
  const tipos = useMemo(() => tiposAlertaVisibles(permisos ?? []), [permisos]);
  const recurso = useRecurso<AlertaPanel[]>('/alertas');
  // Se guardan solo los id: un Set evita contar dos veces la misma alerta.
  const [ids, setIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (recurso.datos) setIds(new Set(recurso.datos.map((a) => a.id)));
  }, [recurso.datos]);

  // Lo que llegó mientras la conexión estaba caída se recupera al volver; la
  // primera conexión no recarga porque la lista recién se pidió.
  const { recargar } = recurso;
  useConexionSocket(recargar, true);

  useEventoSocket<AlertaPanel>(EVENTOS_SOCKET.alertaNueva, (alerta) => {
    if (!tipos.includes(alerta.tipo)) return;
    setIds((actuales) => (actuales.has(alerta.id) ? actuales : new Set(actuales).add(alerta.id)));
  });

  const quitar = useCallback((id: string) => {
    setIds((actuales) => {
      if (!actuales.has(id)) return actuales;
      const nuevos = new Set(actuales);
      nuevos.delete(id);
      return nuevos;
    });
  }, []);

  const valor = useMemo(() => ({ sinResolver: ids.size, quitar }), [ids, quitar]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}
