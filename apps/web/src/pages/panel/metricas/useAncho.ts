import { useEffect, useRef, useState } from 'react';

// Ancho y alto en píxeles de un contenedor, para dibujar el SVG a su tamaño real y no escalarlo.
// El alto es 0 hasta la primera medición.
export function useAncho<T extends HTMLElement>(inicial = 320) {
  const ref = useRef<T>(null);
  const [medida, setMedida] = useState({ ancho: inicial, alto: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setMedida({ ancho: el.clientWidth || inicial, alto: el.clientHeight });
    const observador = new ResizeObserver(([entrada]) => {
      if (entrada) {
        setMedida({
          ancho: Math.round(entrada.contentRect.width) || inicial,
          alto: Math.round(entrada.contentRect.height),
        });
      }
    });
    observador.observe(el);
    return () => observador.disconnect();
  }, [inicial]);
  return [ref, medida.ancho, medida.alto] as const;
}
