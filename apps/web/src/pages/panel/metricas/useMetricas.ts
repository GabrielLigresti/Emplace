import { useEffect, useState } from 'react';
import type { Metricas } from '@pgim/shared';
import { ApiError, api } from '../../../lib/api';

interface Resultado<C> {
  ruta: string;
  consulta: C;
  datos: Metricas;
}

// Carga las métricas guardando con cada respuesta la consulta que la produjo (vista y período),
// para que la pantalla nunca muestre datos de una consulta bajo el título de otra:
// - `vigente`: la respuesta es de la ruta pedida.
// - `anterior`: la última respuesta de otra ruta, mientras llega la pedida (se muestra atenuada).
// - `error`: la ruta pedida falló; no queda contenido viejo bajo el título nuevo.
// Con ruta null (período inválido) no pide nada y conserva la última respuesta como anterior.
export function useMetricas<C>(ruta: string | null, consulta: C) {
  const [resultado, setResultado] = useState<Resultado<C> | null>(null);
  const [fallo, setFallo] = useState<{ ruta: string; mensaje: string } | null>(null);

  useEffect(() => {
    if (ruta === null) return;
    let vigente = true;
    setFallo(null);
    api<Metricas>(ruta)
      .then((datos) => {
        if (!vigente) return;
        setResultado({ ruta, consulta, datos });
        setFallo(null);
      })
      .catch((e: unknown) => {
        if (vigente)
          setFallo({
            ruta,
            mensaje: e instanceof ApiError ? e.message : 'No se pudo cargar la información',
          });
      });
    return () => {
      vigente = false;
    };
    // La consulta viaja con la ruta: si cambia una, cambia la otra.
  }, [ruta]);

  const falloVigente = ruta !== null && fallo?.ruta === ruta;
  const esVigente = ruta !== null && resultado?.ruta === ruta;
  return {
    mostrado: falloVigente ? null : resultado,
    actualizando: ruta !== null && !esVigente && !falloVigente,
    error: falloVigente ? fallo.mensaje : null,
  };
}
