import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as TeclaEvent,
  type PointerEvent,
} from 'react';
import { formatoFecha, formatoPesosEnteros } from '../../../lib/formato';
import { fechaConDia, type DiaConVenta } from './diasPeriodo';
import { mejorPunto, type Serie } from './seriesVentas';
import { useAncho } from './useAncho';

const MARGEN = { arriba: 24, derecha: 12, abajo: 26, izquierda: 52 };
const SIN_VENTAS = 'Sin ventas registradas';
// Ancho aproximado del texto de la banda, a 11 px, para no pisar un rótulo con otro.
const ANCHO_ROTULO = 128;

const compacto = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });
const diaCorto = (fecha: string) => formatoFecha(fecha).slice(0, 5);

// Marcas del eje vertical: cuatro tramos con un tope "redondo" por encima del máximo.
function escala(maximo: number): { tope: number; marcas: number[] } {
  if (maximo <= 0) return { tope: 1, marcas: [0] };
  const bruto = maximo / 4;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const paso = ([1, 2, 2.5, 5, 10].find((m) => m * potencia >= bruto) ?? 10) * potencia;
  const marcas: number[] = [];
  for (let v = 0; v < maximo + paso; v += paso) marcas.push(v);
  return { tope: marcas[marcas.length - 1] ?? 1, marcas };
}

// Tramos consecutivos de días (índices) donde `cumple` es verdadero.
function tramos(largo: number, cumple: (i: number) => boolean): [number, number][] {
  const resultado: [number, number][] = [];
  let inicio: number | null = null;
  for (let i = 0; i <= largo; i++) {
    if (i < largo && cumple(i)) {
      inicio ??= i;
    } else if (inicio !== null) {
      resultado.push([inicio, i - 1]);
      inicio = null;
    }
  }
  return resultado;
}

// Una línea por serie, cortada en los días sin pagos (no baja a cero), con la banda de esos
// días arriba del área de trazado. Se enfoca con Tab y se recorre con las flechas; el aviso del
// día activo es un `role="status"`, hermano del gráfico. "Ver como tabla" es la alternativa.
export function GraficoVentas({ series, resumen }: { series: Serie[]; resumen: string }) {
  const [ref, ancho] = useAncho<HTMLDivElement>(480);
  const [activo, setActivo] = useState<number | null>(null);
  const avisoRef = useRef<HTMLDivElement>(null);
  const [anchoAviso, setAnchoAviso] = useState(0);

  const alto = ancho < 420 ? 240 : 280;
  const dias = series[0]!.dias;
  const n = dias.length;
  const principales = series.filter((s) => !s.referencia);

  const interior = Math.max(ancho - MARGEN.izquierda - MARGEN.derecha, 1);
  const altoInterior = alto - MARGEN.arriba - MARGEN.abajo;
  const maximo = Math.max(...series.flatMap((s) => s.dias.map((d) => d.monto ?? 0)), 0);
  const { tope, marcas } = escala(maximo);
  const paso = n > 1 ? interior / (n - 1) : interior;
  const x = (i: number) => MARGEN.izquierda + (n > 1 ? i * paso : interior / 2);
  const y = (monto: number) => MARGEN.arriba + altoInterior * (1 - monto / tope);

  // Días sin pagos en todas las series del período: banda de fondo.
  const sinVentas = tramos(n, (i) => principales.every((s) => s.dias[i]?.monto === null));
  const rotulos: { x: number; ancla: 'start' | 'end' }[] = [];
  let ultimoFin = -Infinity;
  const bandas = sinVentas.map(([a, b]) => {
    const izq = Math.max(x(a) - paso / 2, MARGEN.izquierda);
    const der = Math.min(x(b) + paso / 2, ancho - MARGEN.derecha);
    // El rótulo sale por el lado con más lugar y se omite si pisaría al anterior.
    const haciaIzquierda = (izq + der) / 2 > ancho / 2;
    const desdeX = haciaIzquierda ? der - ANCHO_ROTULO : izq;
    if (desdeX > ultimoFin) {
      rotulos.push({ x: haciaIzquierda ? der : izq, ancla: haciaIzquierda ? 'end' : 'start' });
      ultimoFin = desdeX + ANCHO_ROTULO;
    }
    return { izq, der };
  });

  // Unas cinco fechas en el eje, sin que se pisen.
  const cantidadMarcasX = Math.min(n, ancho < 480 ? 3 : 6);
  const indicesX =
    n <= 1
      ? [0]
      : Array.from({ length: cantidadMarcasX }, (_, k) =>
          Math.round((k * (n - 1)) / (cantidadMarcasX - 1)),
        );

  const mejor = mejorPunto(series);

  const alMover = (e: PointerEvent<SVGSVGElement>) => {
    const caja = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - caja.left - MARGEN.izquierda) / interior;
    setActivo(Math.min(Math.max(Math.round(rel * (n - 1)), 0), n - 1));
  };
  const alTeclear = (e: TeclaEvent<SVGSVGElement>) => {
    if (e.key === 'Escape') {
      setActivo(null);
      return;
    }
    const salto = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Home') setActivo(0);
    else if (e.key === 'End') setActivo(n - 1);
    else if (salto !== 0) {
      setActivo((a) =>
        a === null ? (salto > 0 ? 0 : n - 1) : Math.min(Math.max(a + salto, 0), n - 1),
      );
    } else return;
    e.preventDefault();
  };

  const dia = activo !== null ? dias[activo] : undefined;
  const sinVentasActivo =
    activo !== null && principales.every((s) => s.dias[activo]?.monto === null);

  // El aviso se mide para dejarlo dentro de los bordes de la tarjeta.
  useLayoutEffect(() => {
    if (avisoRef.current) setAnchoAviso(avisoRef.current.offsetWidth);
  }, [activo, ancho]);
  const mitad = anchoAviso / 2;
  const izquierdaAviso =
    activo === null
      ? 0
      : Math.min(Math.max(x(activo), mitad + 4), Math.max(ancho - mitad - 4, mitad + 4));

  return (
    <div ref={ref} className="relative min-w-0 overflow-hidden">
      <svg
        width={ancho}
        height={alto}
        role="img"
        aria-label={`${resumen} Usá las flechas para recorrer los días.`}
        tabIndex={0}
        className="block touch-pan-y select-none rounded-control"
        onPointerMove={alMover}
        onPointerDown={alMover}
        onPointerLeave={() => setActivo(null)}
        onKeyDown={alTeclear}
        onBlur={() => setActivo(null)}
      >
        {bandas.map((b, i) => (
          <rect
            key={i}
            x={b.izq}
            y={MARGEN.arriba}
            width={Math.max(b.der - b.izq, 0)}
            height={altoInterior}
            fill="var(--color-panel)"
          />
        ))}
        {rotulos.map((r) => (
          <text
            key={r.x}
            x={r.x}
            y={MARGEN.arriba - 8}
            textAnchor={r.ancla}
            fontSize={11}
            fill="var(--color-meta)"
          >
            {SIN_VENTAS}
          </text>
        ))}
        {marcas.map((v) => (
          <g key={v}>
            <line
              x1={MARGEN.izquierda}
              x2={ancho - MARGEN.derecha}
              y1={y(v)}
              y2={y(v)}
              stroke="var(--color-line)"
              strokeWidth={1}
            />
            <text
              x={MARGEN.izquierda - 8}
              y={y(v) + 4}
              textAnchor="end"
              fontSize={11}
              fill="var(--color-meta)"
            >
              {v === 0 ? '0' : `$ ${compacto.format(v)}`}
            </text>
          </g>
        ))}
        {indicesX.map((i, k) => (
          <text
            key={i}
            x={x(i)}
            y={alto - 8}
            textAnchor={
              n <= 1 ? 'middle' : k === 0 ? 'start' : k === indicesX.length - 1 ? 'end' : 'middle'
            }
            fontSize={11}
            fill="var(--color-meta)"
          >
            {diaCorto(dias[i]!.fecha)}
          </text>
        ))}
        {[...series].reverse().map((s) => (
          <LineaSerie key={s.id} serie={s} x={x} y={y} />
        ))}
        {dia && activo !== null ? (
          <g>
            <line
              x1={x(activo)}
              x2={x(activo)}
              y1={MARGEN.arriba}
              y2={alto - MARGEN.abajo}
              stroke="var(--color-line-strong)"
              strokeWidth={1}
            />
            {series.map((s) => {
              const monto = s.dias[activo]?.monto;
              return monto == null ? null : (
                <circle
                  key={s.id}
                  cx={x(activo)}
                  cy={y(monto)}
                  r={4}
                  fill={s.color}
                  stroke="var(--color-surface)"
                  strokeWidth={2}
                />
              );
            })}
          </g>
        ) : (
          mejor && (
            <g>
              <circle
                cx={x(mejor.indice)}
                cy={y(mejor.monto)}
                r={4.5}
                fill={mejor.serie.color}
                stroke="var(--color-surface)"
                strokeWidth={2}
              />
              <text
                x={x(mejor.indice) + (x(mejor.indice) > ancho / 2 ? -10 : 10)}
                y={y(mejor.monto) + 4}
                textAnchor={x(mejor.indice) > ancho / 2 ? 'end' : 'start'}
                fontSize={12}
                fontWeight={600}
                fill="var(--color-ink)"
                stroke="var(--color-surface)"
                strokeWidth={5}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                Mejor día: {principales.length > 1 ? `${mejor.serie.nombre}, ` : ''}
                {fechaConDia(mejor.fecha)}
              </text>
            </g>
          )
        )}
      </svg>
      <div
        ref={avisoRef}
        role="status"
        className={`pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-control border border-line-strong bg-surface px-2 py-1 text-xs shadow-flotante ${
          ancho < 480 ? 'text-center' : 'whitespace-nowrap'
        } ${dia ? '' : 'opacity-0'}`}
        style={{ left: izquierdaAviso, maxWidth: Math.max(ancho - 8, 0) }}
      >
        {dia && (
          <>
            <span className="text-meta">{fechaConDia(dia.fecha)}</span>
            {sinVentasActivo ? (
              <span className="text-meta"> · {SIN_VENTAS}</span>
            ) : (
              series.map((s) => {
                const monto = s.dias[activo!]?.monto;
                return (
                  <span key={s.id}>
                    {' · '}
                    <span className="text-meta">{s.nombre}</span>{' '}
                    <span className="font-semibold tabular-nums text-ink">
                      {monto == null ? 'Sin ventas' : formatoPesosEnteros(monto)}
                    </span>
                  </span>
                );
              })
            )}
          </>
        )}
      </div>
    </div>
  );
}

// Los tramos con ventas son trazos continuos; un día aislado entre dos huecos es un punto.
function LineaSerie({
  serie,
  x,
  y,
}: {
  serie: Serie;
  x: (i: number) => number;
  y: (monto: number) => number;
}) {
  const montos = serie.dias.map((d: DiaConVenta) => d.monto);
  const trazos = tramos(montos.length, (i) => montos[i] !== null);
  const solitarios = trazos.filter(([a, b]) => a === b);
  const d = trazos
    .filter(([a, b]) => a !== b)
    .map(([a, b]) =>
      Array.from({ length: b - a + 1 }, (_, k) => {
        const i = a + k;
        return `${k === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(montos[i]!).toFixed(1)}`;
      }).join(' '),
    )
    .join(' ');
  return (
    <>
      <path
        d={d}
        fill="none"
        stroke={serie.color}
        strokeWidth={serie.referencia ? 2 : 2.5}
        strokeDasharray={serie.referencia ? '5 5' : undefined}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {solitarios.map(([i]) => (
        <circle key={i} cx={x(i!)} cy={y(montos[i!]!)} r={2.5} fill={serie.color} />
      ))}
    </>
  );
}

// "Ver como tabla": un renglón por día y una columna por serie.
export function TablaVentas({ series }: { series: Serie[] }) {
  const dias = series[0]!.dias;
  return (
    <div className="max-h-72 overflow-y-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface">
          <tr>
            <th scope="col" className="px-2 py-2 text-left text-xs font-semibold text-meta">
              Día
            </th>
            {series.map((s) => (
              <th
                key={s.id}
                scope="col"
                className="px-2 py-2 text-right text-xs font-semibold text-meta"
              >
                {s.nombre}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {dias.map((d, i) => (
            <tr key={d.fecha}>
              <th scope="row" className="px-2 py-1.5 text-left font-normal tabular-nums">
                {fechaConDia(d.fecha)}
              </th>
              {series.map((s) => {
                const monto = s.dias[i]?.monto;
                return (
                  <td
                    key={s.id}
                    className={`px-2 py-1.5 text-right tabular-nums ${monto == null ? 'text-meta' : ''}`}
                  >
                    {monto == null ? SIN_VENTAS : formatoPesosEnteros(monto)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
