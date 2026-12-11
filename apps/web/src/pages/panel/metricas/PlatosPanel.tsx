import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { PlatoVendido } from '@pgim/shared';
import { Boton, Etiqueta, Panel, Segmentado } from '../../../components/ui';
import { formatoPesosEnteros } from '../../../lib/formato';
import { vendeMuchoDejaPoco } from './lectura';

type Orden = 'unidades' | 'margen';

const OPCIONES_ORDEN: { valor: Orden; texto: string }[] = [
  { valor: 'unidades', texto: 'Más pedidos' },
  { valor: 'margen', texto: 'Más margen' },
];

const SIN_DATO = 'Sin dato';
const PLATOS_VISIBLES = 10;
const unidades = (n: number) => n.toLocaleString('es-AR');
const pesos = (valor: number | null) => (valor === null ? SIN_DATO : formatoPesosEnteros(valor));

const encabezado = 'pb-2 pl-3 text-right text-xs font-semibold text-meta whitespace-nowrap';
const ANCHO_BARRA = 96;

// Una sola tabla de platos, con el orden a elección: más pedidos o más margen total. La marca
// "Vende mucho, deja poco" sale de todos los platos del período, no solo de los visibles, y lleva
// debajo del nombre el criterio con el que se marcó.
export function PlatosPanel({
  platos,
  className = '',
}: {
  platos: PlatoVendido[];
  className?: string;
}) {
  const [orden, setOrden] = useState<Orden>('unidades');
  const [verTodos, setVerTodos] = useState(false);
  const marcados = new Map(vendeMuchoDejaPoco(platos).map((p) => [p.itemMenuId, p]));
  const maximo = Math.max(...platos.map((p) => p.unidades), 0);
  const ordenados = [...platos].sort((a, b) =>
    orden === 'unidades'
      ? b.unidades - a.unidades
      : (b.margenTotal ?? -Infinity) - (a.margenTotal ?? -Infinity),
  );
  const lista = verTodos ? ordenados : ordenados.slice(0, PLATOS_VISIBLES);

  return (
    <Panel
      titulo="Platos"
      className={className}
      accion={
        platos.length > 1 ? (
          <Segmentado<Orden>
            etiqueta="Ordenar platos"
            opciones={OPCIONES_ORDEN}
            valor={orden}
            onCambiar={setOrden}
            alta
          />
        ) : undefined
      }
    >
      {lista.length === 0 ? (
        <p className="py-6 text-center text-sm text-meta">No se pidieron platos en este período.</p>
      ) : (
        <>
          <table className="w-full tabular-nums">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className={`${encabezado} !pl-0 !text-left`}>
                  Plato
                </th>
                <th scope="col" className={`${encabezado} !text-left`}>
                  Unidades
                </th>
                <th scope="col" className={`${encabezado} max-sm:hidden`}>
                  Margen por unidad
                </th>
                <th scope="col" className={encabezado}>
                  Margen total
                </th>
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => {
                const marca = marcados.get(p.itemMenuId);
                return (
                  <tr key={p.itemMenuId} className="border-b border-line last:border-b-0">
                    <th scope="row" className="py-2.5 pr-2 text-left align-top">
                      <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                        <span className="text-sm font-medium leading-[19px] text-ink">
                          {p.nombre}
                        </span>
                        {marca && (
                          <Etiqueta tono="warn">
                            <TriangleAlert aria-hidden className="size-3" strokeWidth={2} />
                            Vende mucho, deja poco
                          </Etiqueta>
                        )}
                      </span>
                      {marca && (
                        <span className="mt-0.5 block text-xs font-normal leading-[17px] text-meta">
                          Deja {formatoPesosEnteros(marca.margenUnitario)} por unidad; la mediana de{' '}
                          {marca.categoria} es {formatoPesosEnteros(marca.mediana)}
                        </span>
                      )}
                    </th>
                    <td className="w-[1%] whitespace-nowrap py-2.5 pl-3 align-top">
                      <div className="flex h-[19px] items-center gap-2">
                        <div
                          aria-hidden
                          className="h-2 flex-none overflow-hidden rounded-full bg-panel max-sm:hidden"
                          style={{ width: ANCHO_BARRA }}
                        >
                          <div
                            className="h-full rounded-r-full bg-accent"
                            style={{
                              width: `${maximo > 0 ? Math.max((p.unidades / maximo) * 100, 2) : 0}%`,
                            }}
                          />
                        </div>
                        <span className="text-sm leading-[19px] text-ink">
                          {unidades(p.unidades)}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 pl-3 text-right align-top text-sm leading-[19px] max-sm:hidden">
                      {pesos(p.margenUnitario)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-3 text-right align-top text-sm font-semibold leading-[19px] text-ink">
                      {pesos(p.margenTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {platos.length > PLATOS_VISIBLES && (
            <Boton
              variante="secundario"
              aria-expanded={verTodos}
              onClick={() => setVerTodos((v) => !v)}
              className="mt-3 max-sm:w-full"
            >
              {verTodos ? 'Ver menos platos' : `Ver todos los platos (${platos.length})`}
            </Boton>
          )}
          <p className="mt-3 text-xs leading-[17px] text-meta">
            El margen usa el costo actual de cada receta, no el de cuando se vendió.
          </p>
        </>
      )}
    </Panel>
  );
}
