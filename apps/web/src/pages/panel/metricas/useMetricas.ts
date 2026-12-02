import { useCallback, useEffect, useState } from 'react';
import type { Metricas } from '@pgim/shared';
import { ApiError, api } from '../../../lib/api';

interface Resultado<C> {
  clave: string;
  consulta: C;
  datos: Metricas;
}

// Carga las métricas guardando con cada respuesta la consulta que la produjo (vista y período),
// para que la pantalla nunca muestre datos de una consulta bajo el título de otra:
// - `vigente`: la respuesta es de la consulta pedida.
// - `anterior`: la última respuesta de otra ruta, mientras llega la pedida (se muestra atenuada).
// - `error`: la ruta pedida falló; no queda contenido viejo bajo el título nuevo.
// Con ruta null (período inválido) no pide nada y conserva la última respuesta como anterior.
// `clave` identifica la consulta completa (ruta y vista): si la ruta sale igual en dos vistas
// (sucursal activa nula), igual hay que volver a pedir.
export function useMetricas<C>(ruta: string | null, consulta: C, clave: string = ruta ?? '') {
  const [resultado, setResultado] = useState<Resultado<C> | null>(null);
  const [fallo, setFallo] = useState<{ clave: string; mensaje: string } | null>(null);
  // Cada intento manual sube el contador, que está en las dependencias del efecto.
  const [intento, setIntento] = useState(0);
  const reintentar = useCallback(() => setIntento((n) => n + 1), []);

  useEffect(() => {
    if (ruta === null) return;
    let vigente = true;
    setFallo(null);
    api<Metricas>(ruta)
      .then((datos) => {
        if (!vigente) return;
        setResultado({ clave, consulta, datos });
        setFallo(null);
      })
      .catch((e: unknown) => {
        if (vigente)
          setFallo({
            clave,
            mensaje: e instanceof ApiError ? e.message : 'No se pudo cargar la información',
          });
      });
    return () => {
      vigente = false;
    };
  }, [ruta, clave, intento]);

  const falloVigente = ruta !== null && fallo?.clave === clave;
  const esVigente = ruta !== null && resultado?.clave === clave;
  return {
    mostrado: falloVigente ? null : resultado,
    actualizando: ruta !== null && !esVigente && !falloVigente,
    error: falloVigente ? fallo.mensaje : null,
    reintentar,
  };
}
