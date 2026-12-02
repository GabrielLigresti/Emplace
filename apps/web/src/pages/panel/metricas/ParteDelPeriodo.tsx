import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  ETIQUETA_MOTIVO_MERMA,
  type Metricas,
  type MotivoMerma,
  type ResumenPeriodo,
} from '@pgim/shared';
import { Panel } from '../../../components/ui';
import { formatoMillones, formatoPesosEnteros } from '../../../lib/formato';
import { NOMBRE_FRANJA } from '../apertura/semana';
import { cambio as calcularCambio, porDiaConVentas, UMBRAL, type Cambio } from './lectura';
import { PildoraCambio } from './PildoraCambio';

const SIN_DATO = 'Sin dato';
const SIN_DATOS = 'Sin datos';

const decimal = (valor: number, decimales: number) =>
  valor.toLocaleString('es-AR', {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });
const porcentaje = (valor: number | null, decimales: number) =>
  valor === null ? SIN_DATO : `${decimal(valor, decimales)}\u00a0%`;
const sobreVentas = (valor: number, ventas: number) => (ventas > 0 ? (valor / ventas) * 100 : null);

interface Columna {
  clave: string;
  nombre: string;
  actual: ResumenPeriodo;
  anterior: ResumenPeriodo | null;
}

interface Celda {
  valor: string;
  titulo?: string;
  // Línea chica bajo la cifra (ventas: lo que compara la píldora, por día con ventas).
  sub?: string;
  cambio: Cambio | null;
  antes: string;
  subAntes?: string;
}

interface Fila {
  clave: string;
  nombre: string;
  detalle?: string;
  lider?: boolean;
  celdas: Celda[];
}

// Ventas, ocupación y margen se leen igual en los dos modos; la merma cambia: con una sucursal
// se muestra el importe (y el porcentaje debajo), con varias solo el porcentaje sobre las ventas.
const textoPorDia = (resumen: ResumenPeriodo): string | undefined => {
  const porDia = porDiaConVentas(resumen);
  return porDia ? `por día con ventas: ${formatoPesosEnteros(porDia.ventas)}` : undefined;
};

// Los montos se muestran como totales reales, pero la píldora compara el promedio por día con
// ventas de cada período (decisión 10), para que un día sin pagos no parezca una caída.
function celdaVentas({ actual, anterior }: Columna): Celda {
  const ahora = porDiaConVentas(actual);
  const antes = anterior ? porDiaConVentas(anterior) : null;
  return {
    valor: formatoMillones(actual.ventas),
    titulo: formatoPesosEnteros(actual.ventas),
    sub: textoPorDia(actual),
    cambio:
      ahora && antes
        ? calcularCambio(ahora.ventas, antes.ventas, {
            masEsMejor: true,
            unidad: 'porcentaje',
            decimales: 0,
            umbral: UMBRAL.ventas,
          })
        : null,
    antes: anterior ? formatoMillones(anterior.ventas) : SIN_DATOS,
    subAntes: anterior ? textoPorDia(anterior) : undefined,
  };
}

function celdaOcupacion({ actual, anterior }: Columna): Celda {
  const ahora = actual.ocupacion.porcentaje;
  const antes = anterior?.ocupacion.porcentaje ?? null;
  return {
    valor: porcentaje(ahora, 1),
    cambio:
      ahora !== null && antes !== null
        ? calcularCambio(ahora, antes, {
            masEsMejor: true,
            unidad: 'puntos',
            decimales: 1,
            umbral: UMBRAL.ocupacion,
          })
        : null,
    antes: anterior ? porcentaje(antes, 1) : SIN_DATOS,
  };
}

function celdaMargen({ actual, anterior }: Columna): Celda {
  const ahora = porDiaConVentas(actual)?.margen ?? null;
  const antes = anterior ? (porDiaConVentas(anterior)?.margen ?? null) : null;
  return {
    valor: actual.margen === null ? SIN_DATO : formatoMillones(actual.margen),
    titulo: actual.margen === null ? undefined : formatoPesosEnteros(actual.margen),
    cambio:
      ahora !== null && antes !== null
        ? calcularCambio(ahora, antes, {
            masEsMejor: true,
            unidad: 'porcentaje',
            decimales: 0,
            umbral: UMBRAL.margen,
          })
        : null,
    antes: !anterior
      ? SIN_DATOS
      : anterior.margen === null
        ? SIN_DATO
        : formatoMillones(anterior.margen),
  };
}

function celdaMerma({ actual, anterior }: Columna, comoPorcentaje: boolean): Celda {
  const ahora = sobreVentas(actual.merma, actual.ventas);
  const antes = anterior ? sobreVentas(anterior.merma, anterior.ventas) : null;
  const cambioPuntos =
    ahora !== null && antes !== null
      ? calcularCambio(ahora, antes, {
          masEsMejor: false,
          unidad: 'puntos',
          decimales: 2,
          umbral: UMBRAL.merma,
        })
      : null;
  if (comoPorcentaje) {
    return {
      valor: porcentaje(ahora, 2),
      cambio: cambioPuntos,
      antes: anterior ? porcentaje(antes, 2) : SIN_DATOS,
    };
  }
  return {
    valor: formatoPesosEnteros(actual.merma),
    cambio: cambioPuntos,
    antes: anterior ? formatoPesosEnteros(anterior.merma) : SIN_DATOS,
  };
}

function detalleOcupacion({ actual }: Columna): string | undefined {
  const franjas = actual.ocupacion.porFranja
    .map((f) => `${NOMBRE_FRANJA[f.franja]}\u00a0${porcentaje(f.porcentaje, 1)}`)
    .join(' · ');
  return franjas || undefined;
}

function detalleMargen({ actual }: Columna): string | undefined {
  if (actual.margen === null) return 'Ningún plato vendido tiene costo cargado';
  const partes: string[] = [];
  const parte = sobreVentas(actual.margen, actual.ventas);
  if (parte !== null) partes.push(`${decimal(parte, 0)} % de las ventas`);
  if (actual.platosSinCosto > 0) {
    partes.push(
      `${actual.platosSinCosto} ${actual.platosSinCosto === 1 ? 'plato sin costo no suma' : 'platos sin costo no suman'}`,
    );
  }
  return partes.join(' · ') || undefined;
}

function detalleMerma({ actual }: Columna): string | undefined {
  if (actual.merma === 0) return 'Sin merma registrada';
  const parte = sobreVentas(actual.merma, actual.ventas);
  return parte === null ? undefined : `${porcentaje(parte, 2)} de las ventas`;
}

function construirFilas(columnas: Columna[], unaSola: boolean): Fila[] {
  const [primera] = columnas;
  return [
    { clave: 'ventas', nombre: 'Ventas', lider: true, celdas: columnas.map(celdaVentas) },
    {
      clave: 'ocupacion',
      nombre: 'Ocupación',
      detalle: unaSola && primera ? detalleOcupacion(primera) : undefined,
      celdas: columnas.map(celdaOcupacion),
    },
    {
      clave: 'margen',
      nombre: 'Margen bruto',
      detalle: unaSola && primera ? detalleMargen(primera) : undefined,
      celdas: columnas.map(celdaMargen),
    },
    {
      clave: 'merma',
      nombre: 'Merma',
      detalle: unaSola && primera ? detalleMerma(primera) : 'Sobre las ventas',
      celdas: columnas.map((c) => celdaMerma(c, !unaSola)),
    },
  ];
}

const encabezado = 'pb-2 pl-2 text-right text-xs font-semibold text-meta whitespace-nowrap';

// El parte pasa a un bloque por indicador según el ancho de la tarjeta (container query), no el
// del viewport: así nunca se sale de ella. Con una sola sucursal alcanzan dos columnas (Este
// período y Antes); con varias hacen falta más, así que el corte es mayor. Las clases van
// literales para que Tailwind las encuentre.
const APILADO = {
  una: {
    bloque: '@max-[26rem]:block',
    oculto: '@max-[26rem]:hidden',
    rotulo: 'hidden @max-[26rem]:block',
    fila: '@max-[26rem]:grid @max-[26rem]:grid-cols-[repeat(var(--cols),minmax(0,1fr))] @max-[26rem]:gap-x-2.5 @max-[26rem]:gap-y-1.5 @max-[26rem]:py-3 @max-[26rem]:first:border-t-0 @max-[26rem]:first:pt-1',
    nombre: '@max-[26rem]:col-span-full @max-[26rem]:p-0',
    celda: '@max-[26rem]:p-0 @max-[26rem]:text-left',
    cifra: '@max-[26rem]:justify-items-start',
    filaMotivo: '@max-[26rem]:flex @max-[26rem]:justify-between @max-[26rem]:gap-3',
  },
  varias: {
    bloque: '@max-[44rem]:block',
    oculto: '@max-[44rem]:hidden',
    rotulo: 'hidden @max-[44rem]:block',
    fila: '@max-[44rem]:grid @max-[44rem]:grid-cols-[repeat(var(--cols),minmax(0,1fr))] @max-[44rem]:gap-x-2.5 @max-[44rem]:gap-y-1.5 @max-[44rem]:py-3 @max-[44rem]:first:border-t-0 @max-[44rem]:first:pt-1 @max-[20rem]:grid-cols-2!',
    nombre: '@max-[44rem]:col-span-full @max-[44rem]:p-0',
    celda: '@max-[44rem]:p-0 @max-[44rem]:text-left',
    cifra: '@max-[44rem]:justify-items-start',
    filaMotivo: '@max-[44rem]:flex @max-[44rem]:justify-between @max-[44rem]:gap-3',
  },
} as const;

function Cifra({ celda, lider, apilado }: { celda: Celda; lider?: boolean; apilado: string }) {
  return (
    <div className={`grid justify-items-end gap-1 ${apilado}`}>
      <span
        title={celda.titulo}
        className={`whitespace-nowrap font-semibold tracking-tight text-ink ${
          lider
            ? 'text-[17px] leading-[22px] @min-[26rem]:text-[22px] @min-[26rem]:leading-7'
            : 'text-[17px] leading-[22px]'
        }`}
      >
        {celda.valor}
      </span>
      {celda.sub && <span className="text-xs leading-4 text-meta">{celda.sub}</span>}
      <PildoraCambio cambio={celda.cambio} />
    </div>
  );
}

// Parte comparativo del período: cada indicador contra el período anterior. Con una sucursal,
// columnas "Este período" y "Antes"; con varias, una columna por sucursal y el total.
export function ParteDelPeriodo({
  m,
  sucursalId,
  className = '',
}: {
  m: Metricas;
  sucursalId: string;
  className?: string;
}) {
  const [verMotivos, setVerMotivos] = useState(false);
  const idMotivos = useId();
  const varias = !sucursalId && m.porSucursal !== null;
  const ap = varias ? APILADO.varias : APILADO.una;

  const total: Columna = {
    clave: 'total',
    nombre: 'Total',
    actual: m.resumen.actual,
    anterior: m.resumen.anterior,
  };
  const columnas: Columna[] = varias
    ? [
        ...(m.porSucursal ?? []).map((s) => ({
          clave: s.sucursal.id,
          nombre: s.sucursal.nombre,
          actual: s.actual,
          anterior: s.anterior,
        })),
        total,
      ]
    : [total];
  const filas = construirFilas(columnas, !varias);

  const motivos = [...m.merma.porMotivo].sort((a, b) => b.valor - a.valor);
  const botonMotivos: ReactNode =
    !varias && motivos.length > 0 ? (
      <button
        type="button"
        aria-expanded={verMotivos}
        aria-controls={idMotivos}
        onClick={() => setVerMotivos((v) => !v)}
        className="mt-1 flex min-h-11 items-center justify-start gap-0.5 whitespace-nowrap rounded-control text-xs font-semibold text-accent hover:text-accent-ink sm:min-h-6"
      >
        {verMotivos ? 'Ocultar motivos' : 'Ver por motivo'}
        <ChevronDown
          aria-hidden
          className={`size-3.5 transition-transform ${verMotivos ? 'rotate-180' : ''}`}
        />
      </button>
    ) : null;

  return (
    <Panel titulo="Parte del período" className={`@container ${className}`}>
      <table className={`w-full tabular-nums ${ap.bloque}`}>
        <thead className={ap.oculto}>
          <tr>
            <th scope="col" className={`${encabezado} !pl-0 !text-left ${varias ? 'w-36' : ''}`}>
              Indicador
            </th>
            {varias ? (
              columnas.map((c) => (
                <th key={c.clave} scope="col" className={encabezado}>
                  {c.nombre}
                </th>
              ))
            ) : (
              <>
                <th scope="col" className={encabezado}>
                  Este período
                </th>
                <th scope="col" className={encabezado}>
                  Antes
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody id={idMotivos} className={ap.bloque}>
          {filas.map((fila) => (
            <FilaParte
              key={fila.clave}
              fila={fila}
              columnas={columnas}
              varias={varias}
              ap={ap}
              accesorio={fila.clave === 'merma' ? botonMotivos : null}
              motivos={fila.clave === 'merma' && verMotivos ? motivos : []}
            />
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function FilaParte({
  fila,
  columnas,
  varias,
  ap,
  accesorio,
  motivos,
}: {
  fila: Fila;
  columnas: Columna[];
  varias: boolean;
  ap: (typeof APILADO)[keyof typeof APILADO];
  accesorio: ReactNode;
  motivos: { motivo: MotivoMerma; valor: number }[];
}) {
  const celdaBase = `py-3 pl-2 text-right align-top ${ap.celda}`;
  const nombresColumna = varias ? columnas.map((c) => c.nombre) : ['Este período'];
  const rotulo = (texto: string) => (
    <span className={`mb-0.5 text-xs leading-4 text-meta ${ap.rotulo}`}>{texto}</span>
  );
  return (
    <>
      <tr
        style={{ '--cols': nombresColumna.length + (varias ? 0 : 1) } as CSSProperties}
        className={`border-t border-line ${ap.fila}`}
      >
        <th
          scope="row"
          className={`py-3 pr-2 text-left align-top text-sm font-semibold text-ink ${ap.nombre}`}
        >
          <span className="whitespace-nowrap">{fila.nombre}</span>
          {fila.detalle && (
            <span className="mt-0.5 block text-xs font-normal leading-[17px] text-meta">
              {fila.detalle}
            </span>
          )}
          {accesorio}
        </th>
        {fila.celdas.map((celda, i) => (
          <td key={columnas[i]!.clave} className={celdaBase}>
            {rotulo(nombresColumna[i]!)}
            <Cifra celda={celda} lider={fila.lider} apilado={ap.cifra} />
          </td>
        ))}
        {!varias && (
          <td className={`${celdaBase} text-sm text-meta`}>
            {rotulo('Antes')}
            <span
              className={`block whitespace-nowrap ${fila.lider ? '@min-[26rem]:leading-7' : 'leading-[22px]'}`}
            >
              {fila.celdas[0]!.antes}
            </span>
            {fila.celdas[0]!.subAntes && (
              <span className="mt-1 block text-xs leading-4">{fila.celdas[0]!.subAntes}</span>
            )}
          </td>
        )}
      </tr>
      {motivos.map((x) => (
        <tr key={x.motivo} className={`text-sm ${ap.filaMotivo}`}>
          <td className="py-1 pl-3 text-left text-text">{ETIQUETA_MOTIVO_MERMA[x.motivo]}</td>
          {/* El importe cae en "Este período" (o en Total con varias sucursales): lo demás queda vacío. */}
          {Array.from({ length: columnas.length - 1 }, (_, i) => (
            <td key={i} aria-hidden className={`p-0 ${ap.oculto}`} />
          ))}
          <td className="py-1 pl-2 text-right font-semibold tabular-nums text-ink">
            {formatoPesosEnteros(x.valor)}
          </td>
          {!varias && <td aria-hidden className={`p-0 ${ap.oculto}`} />}
        </tr>
      ))}
    </>
  );
}
