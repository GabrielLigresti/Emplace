import { useState } from 'react';
import { Boton } from '../../../components/ui';

// Alternativa accesible del gráfico: los mismos datos en una tabla. El botón va en la
// acción del Panel, así que el estado se levanta a quien lo arma: `boton` para la
// cabecera y `tabular` para elegir qué mostrar.
export function useVerComoTabla() {
  const [tabular, setTabular] = useState(false);
  const boton = (
    <Boton
      variante="fantasma"
      aria-pressed={tabular}
      onClick={() => setTabular((t) => !t)}
      className="!min-h-11 !px-2 text-xs sm:!min-h-8"
    >
      {tabular ? 'Ver como gráfico' : 'Ver como tabla'}
    </Boton>
  );
  return { tabular, boton };
}
