import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../../../lib/api';
import { crearPedidos } from './pedidos';

interface Estado<T> {
  // Ruta a la que pertenece lo guardado: si la vista cambió, no se muestra.
  ruta: string | null;
  datos: T | null;
  cargando: boolean;
  error: string | null;
}

const vacio = <T>(ruta: string | null): Estado<T> => ({
  ruta,
  datos: null,
  cargando: ruta !== null,
  error: null,
});

const hayVentana = () => document.querySelector('[role="dialog"]') !== null;

// El dato de la semana de una vista del asistente: se carga al abrir la vista, se vacía al
// dejarla y se puede recargar en silencio o reemplazar por uno ya traído. Descarta toda
// respuesta vieja, así que dos pedidos seguidos nunca se pisan al revés. Con ruta null no hace nada.
export function useSemana<T>(ruta: string | null) {
  const [estado, setEstado] = useState<Estado<T>>(() => vacio(ruta));
  const pedidos = useRef(crearPedidos());
  const rutaActual = useRef(ruta);
  const enVuelo = useRef(0);

  const traer = useCallback(async (destino: string, silencioso: boolean, automatico = false) => {
    const token = pedidos.current.nuevo();
    enVuelo.current++;
    if (!silencioso) setEstado({ ...vacio<T>(destino), cargando: true });
    try {
      const datos = await api<T>(destino);
      if (!pedidos.current.vigente(token)) return;
      if (automatico && hayVentana()) return;
      setEstado({ ruta: destino, datos, cargando: false, error: null });
    } catch (e) {
      // Nadie pidió la recarga automática: si falla, queda lo que ya se veía.
      if (!pedidos.current.vigente(token) || automatico) return;
      const error = e instanceof ApiError ? e.message : 'No se pudo cargar la información';
      setEstado((a) => ({
        ruta: destino,
        datos: a.ruta === destino ? a.datos : null,
        cargando: false,
        error,
      }));
    } finally {
      enVuelo.current--;
    }
  }, []);

  useEffect(() => {
    rutaActual.current = ruta;
    if (ruta === null) {
      pedidos.current.invalidar();
      setEstado(vacio(null));
      return;
    }
    void traer(ruta, false);
    return () => pedidos.current.invalidar();
  }, [ruta, traer]);

  // Al volver a la pestaña se actualiza sola: el stock o los turnos pudieron cambiar en otra.
  // No con una ventana abierta (cambiaría la semana que se está confirmando) ni con otro
  // pedido en vuelo (lo descartaría).
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState !== 'visible' || rutaActual.current === null) return;
      if (hayVentana() || enVuelo.current > 0) return;
      void traer(rutaActual.current, true, true);
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [traer]);

  const vigente = estado.ruta === ruta;

  return {
    datos: vigente ? estado.datos : null,
    cargando: ruta !== null && (!vigente || estado.cargando),
    error: vigente ? estado.error : null,
    // Vuelve a pedir la semana sin pasar por «cargando».
    recargar: useCallback(async () => {
      if (rutaActual.current !== null) await traer(rutaActual.current, true);
    }, [traer]),
    // Vuelve a pedir la semana mostrando «cargando» (para cuando todavía no hay datos).
    reintentar: useCallback(() => {
      if (rutaActual.current !== null) void traer(rutaActual.current, false);
    }, [traer]),
    // Usa un dato que ya trajo otro pedido (confirmar, regenerar) y descarta lo que viene en vuelo.
    fijar: useCallback((datos: T) => {
      pedidos.current.invalidar();
      if (rutaActual.current === null) return;
      setEstado({ ruta: rutaActual.current, datos, cargando: false, error: null });
    }, []),
  };
}
