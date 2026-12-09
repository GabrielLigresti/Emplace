import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as TeclaEvent,
  type PointerEvent,
} from 'react';
import { formatoFecha, formatoPesosEnteros } from '../../../lib/formato';
import { fechaConDia, type DiaConVenta } from './diasPeriodo';
import { descripcionDia, diaCerrado, diaSinVentas, mejorPunto, type Serie } from './seriesVentas';
import { useAncho } from './useAncho';

const MARGEN = { arriba: 28, derecha: 12, abajo: 26, izquierda: 62 };
const SIN_VENTAS = 'Sin ventas registradas';
// Ancho aproximado de un carácter del rótulo "Mejor día", a 12 px y peso 600.
const ANCHO_CARACTER = 6.8;

const unDecimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
// Marca del eje: "$ 500", "$ 2,5 mil", "$ 1,2 M". Como "Cuándo se vende", sin "k"; con un decimal
// porque los topes del eje no siempre son múltiplos de mil (2.500, 12.500).
function marcaEje(valor: number): string {
  if (valor >= 1_000_000) return `$ ${unDecimal.format(valor / 1_000_000)} M`;
  if (valor >= 1000) return `$ ${unDecimal.format(valor / 1000)} mil`;
  return `$ ${unDecimal.format(valor)}`;
}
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

// Cada cuántos días va una fecha en el eje: fijo según el largo del período, para que las
// fechas no cambien de lugar al mover el ancho. Con 7 días o menos, todos; en pantallas angostas
// el paso se duplica (con 7 días, cada dos: todos juntos no entran en un celular).
function pasoEjeX(dias: number, angosto: boolean): number {
  const base = dias <= 7 ? 1 : dias <= 14 ? 2 : dias <= 31 ? 7 : dias <= 100 ? 14 : 30;
  return angosto ? base * 2 : base;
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

// Una línea por serie, cortada en los días sin pagos (no baja a cero), con una banda de fondo
// en esos días (la leyenda de la página explica qué es). Se enfoca con Tab y se recorre con las
// flechas; el aviso del día activo, hermano del gráfico, solo se anuncia cuando el día se mueve
// con el teclado. "Ver como tabla" es la alternativa.
export function GraficoVentas({ series, resumen }: { series: Serie[]; resumen: string }) {
  const [ref, ancho, altoMedido] = useAncho<HTMLDivElement>(480);
  const [activo, setActivo] = useState<number | null>(null);
  const [teclado, setTeclado] = useState(false);
  const avisoRef = useRef<HTMLDivElement>(null);
  const [medidaAviso, setMedidaAviso] = useState({ ancho: 0, alto: 0 });

  // El gráfico llena el alto que le deja la tarjeta (que puede estirarse junto al parte), con un
  // mínimo de 240 px en celular y 280 en escritorio.
  const altoMinimo = ancho < 420 ? 240 : 280;
  const alto = Math.max(altoMedido, altoMinimo);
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
  // Los días cerrados sin pagos llevan otra banda, rayada, para distinguirlos de los anteriores.
  const aBandas = (cumple: (i: number) => boolean) =>
    tramos(n, cumple).map(([a, b]) => ({
      izq: Math.max(x(a) - paso / 2, MARGEN.izquierda),
      der: Math.min(x(b) + paso / 2, ancho - MARGEN.derecha),
    }));
  const bandas = aBandas((i) => diaSinVentas(series, i));
  const bandasCerrado = aBandas((i) => diaCerrado(series, i));

  const pasoX = pasoEjeX(n, ancho < 480);
  const indicesX = Array.from({ length: Math.ceil(n / pasoX) }, (_, k) => k * pasoX);

  const mejor = mejorPunto(series);
  // El rótulo va arriba del punto más alto (ahí no pasa ninguna línea) y se acomoda hacia el
  // lado con lugar, para no pisar el eje Y ni salirse de la tarjeta.
  const rotuloMejor = mejor
    ? `Mejor día: ${principales.length > 1 ? `${mejor.serie.nombre}, ` : ''}${fechaConDia(mejor.fecha)}`
    : '';
  const mitadMejor = (rotuloMejor.length * ANCHO_CARACTER) / 2;
  const anclaMejor =
    !mejor || n <= 1
      ? 'middle'
      : x(mejor.indice) - mitadMejor < MARGEN.izquierda
        ? 'start'
        : x(mejor.indice) + mitadMejor > ancho - MARGEN.derecha
          ? 'end'
          : 'middle';

  const alMover = (e: PointerEvent<SVGSVGElement>) => {
    setTeclado(false);
    const caja = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - caja.left - MARGEN.izquierda) / interior;
    setActivo(Math.min(Math.max(Math.round(rel * (n - 1)), 0), n - 1));
  };
  const alTeclear = (e: TeclaEvent<SVGSVGElement>) => {
    if (e.key === 'Escape') {
      setActivo(null);
      return;
    }
    setTeclado(true);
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
  // Lo que anuncia el lector al mover el día con el teclado.
  const textoDia = dia
    ? `${fechaConDia(dia.fecha)}: ${series
        .map((s) => {
          const { nombre, valor } = descripcionDia(s, s.dias[activo!]);
          return nombre ? `${nombre} ${valor}` : valor;
        })
        .join(', ')}`
    : '';

  // El aviso se mide para dejarlo junto al punto, dentro de la tarjeta y sin tapar el eje Y.
  useLayoutEffect(() => {
    if (avisoRef.current) {
      setMedidaAviso({ ancho: avisoRef.current.offsetWidth, alto: avisoRef.current.offsetHeight });
    }
  }, [activo, ancho]);
  const maxAviso = Math.max(ancho - MARGEN.izquierda - 8, 0);
  const mitad = medidaAviso.ancho / 2;
  const minIzquierda = MARGEN.izquierda + 4 + mitad;
  const izquierdaAviso =
    activo === null
      ? 0
      : Math.min(Math.max(x(activo), minIzquierda), Math.max(ancho - mitad - 4, minIzquierda));
  // Arriba del punto más alto del día; si no hay ninguno, arriba del área de trazado.
  const montosActivo =
    activo === null
      ? []
      : series.flatMap((s) => (s.dias[activo]?.monto != null ? [s.dias[activo]!.monto!] : []));
  const arribaAviso =
    montosActivo.length > 0
      ? Math.max(y(Math.max(...montosActivo)) - medidaAviso.alto - 10, 0)
      : MARGEN.arriba;

  return (
    <div
      ref={ref}
      className="relative min-w-0 flex-1 overflow-hidden"
      style={{ minHeight: altoMinimo }}
    >
      <svg
        width={ancho}
        height={alto}
        role="img"
        aria-label={`${resumen} Usá las flechas para recorrer los días.`}
        tabIndex={0}
        className="absolute left-0 top-0 touch-pan-y select-none rounded-control focus-visible:-outline-offset-2"
        onPointerMove={alMover}
        onPointerDown={alMover}
        onPointerLeave={() => setActivo(null)}
        onKeyDown={alTeclear}
        onFocus={(e) => setTeclado(e.currentTarget.matches(':focus-visible'))}
        onBlur={() => {
          setActivo(null);
          setTeclado(false);
        }}
      >
        <defs>
          <pattern
            id="franja-cerrado"
            width={5}
            height={5}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width={5} height={5} fill="var(--color-panel)" />
            <line x1={0} y1={0} x2={0} y2={5} stroke="var(--color-line-strong)" strokeWidth={1.5} />
          </pattern>
        </defs>
        {bandasCerrado.map((b, i) => (
          <rect
            key={`c${i}`}
            x={b.izq}
            y={MARGEN.arriba}
            width={Math.max(b.der - b.izq, 0)}
            height={altoInterior}
            fill="url(#franja-cerrado)"
          />
        ))}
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
              {v === 0 ? '0' : marcaEje(v)}
            </text>
          </g>
        ))}
        {indicesX.map((i, k) => (
          <text
            key={i}
            x={x(i)}
            y={alto - 8}
            textAnchor={
              n <= 1 ? 'middle' : k === 0 ? 'start' : x(i) > ancho - 24 ? 'end' : 'middle'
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
                x={x(mejor.indice)}
                y={y(mejor.monto) - 10}
                textAnchor={anclaMejor}
                fontSize={12}
                fontWeight={600}
                fill="var(--color-ink)"
                stroke="var(--color-surface)"
                strokeWidth={5}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {rotuloMejor}
              </text>
            </g>
          )
        )}
      </svg>
      <div role="status" aria-live="polite" className="sr-only">
        {teclado && dia ? textoDia : ''}
      </div>
      <div
        ref={avisoRef}
        aria-hidden
        className={`pointer-events-none absolute z-10 -translate-x-1/2 rounded-control border border-line-strong bg-surface px-2 py-1 text-xs shadow-flotante ${
          ancho < 480 ? 'text-center' : 'whitespace-nowrap'
        } ${dia ? '' : 'opacity-0'}`}
        style={{ left: izquierdaAviso, top: arribaAviso, maxWidth: maxAviso }}
      >
        {dia && (
          <>
            <span className="text-meta">{fechaConDia(dia.fecha)}</span>
            {series.map((s) => {
              const monto = s.dias[activo!]?.monto;
              const { nombre, valor } = descripcionDia(s, s.dias[activo!]);
              return (
                <span key={s.id}>
                  {' · '}
                  {nombre && <span className="text-meta">{nombre} </span>}
                  <span
                    className={`tabular-nums ${monto == null ? 'text-meta' : 'font-semibold text-ink'}`}
                  >
                    {valor}
                  </span>
                </span>
              );
            })}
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

// "Ver como tabla": un renglón por día y una columna por serie, en la densidad compacta
// (36 px en escritorio, 44 en celular).
// Con más filas que el alto máximo, un degradé al pie avisa que sigue y se va al llegar al final.
export function TablaVentas({ series }: { series: Serie[] }) {
  const dias = series[0]!.dias;
  const cajaRef = useRef<HTMLDivElement>(null);
  const [hayMas, setHayMas] = useState(false);
  const medir = () => {
    const c = cajaRef.current;
    if (c) setHayMas(c.scrollHeight - c.scrollTop - c.clientHeight > 2);
  };
  useLayoutEffect(medir, [dias.length, series.length]);
  // Si cambia el ancho o el alto de la caja (otra ventana, otra columna), se vuelve a medir.
  useEffect(() => {
    const c = cajaRef.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(medir);
    observador.observe(c);
    return () => observador.disconnect();
  }, []);
  return (
    <div className="relative">
      <div
        ref={cajaRef}
        tabIndex={0}
        role="region"
        aria-label="Ventas por día, en tabla"
        onScroll={medir}
        className="max-h-72 overflow-auto rounded-control"
      >
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface">
            <tr>
              <th
                scope="col"
                className="h-11 px-2 text-left text-xs font-semibold text-meta sm:h-9"
              >
                Día
              </th>
              {series.map((s) => (
                <th
                  key={s.id}
                  scope="col"
                  className="h-11 px-2 text-right text-xs font-semibold text-meta sm:h-9"
                >
                  {s.nombre}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {dias.map((d, i) => (
              <tr key={d.fecha}>
                <th
                  scope="row"
                  className="h-11 whitespace-nowrap px-2 text-left font-normal tabular-nums sm:h-9"
                >
                  {fechaConDia(d.fecha)}
                </th>
                {series.map((s) => {
                  const monto = s.dias[i]?.monto;
                  const cerrado = monto == null && s.dias[i]?.cerrado;
                  return (
                    <td
                      key={s.id}
                      className={`h-11 px-2 text-right tabular-nums sm:h-9 ${cerrado ? 'bg-panel font-medium text-meta' : monto == null ? 'text-meta' : ''}`}
                    >
                      {cerrado ? (
                        'Cerrado'
                      ) : monto == null ? (
                        <>
                          {/* En celular la frase completa parte la celda en dos renglones. */}
                          <span className="sm:hidden">Sin ventas</span>
                          <span className="hidden sm:inline">{SIN_VENTAS}</span>
                        </>
                      ) : (
                        formatoPesosEnteros(monto)
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hayMas && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-6 rounded-b-control bg-linear-to-t from-surface to-transparent"
        />
      )}
    </div>
  );
}
