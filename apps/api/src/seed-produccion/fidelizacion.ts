// Fidelización y beneficios de la seed de producción, por restaurante: programa, recompensas,
// promoción, cuentas de fidelidad, visitas, movimientos de puntos y beneficios aplicados. Se recorre
// cada pago aprobado en orden cronológico y la elegibilidad se evalúa como lo hace la app
// (`repositories/elegibilidad.ts`): al pagar, la visita de ese mismo pago todavía no cuenta.
import type { Prisma } from '../generated/prisma/client';
import {
  calcularDescuento,
  calcularPuntos,
  criterioDe,
  desdeDelCiclo,
  estadoBeneficio,
  type DatosBeneficio,
} from '../domain/beneficio/beneficio';
import { uuidDesde, type Azar } from './azar';
import { instanteBA, sumarDias } from './reloj';
import type { CuentaCerrada } from './tipos';

export const PUNTOS_POR_UNIDAD = 0.01;
const COSTO_CANJE = 1500;
const STOCK_PROMOCION = 150;
const DURACION_PROMOCION_DIAS = 21;
// Proporción de pagos que aplica un beneficio, y de los que tienen saldo suficiente, cuántos canjean.
const PROPORCION_CON_BENEFICIO = 0.12;
const PROPORCION_CANJE = 0.4;

export interface EntradaFidelizacion {
  restauranteId: string;
  hoy: string;
  // Primer día del historial.
  inicio: string;
  cuentas: CuentaCerrada[];
  menuId: string;
}

export interface SalidaFidelizacion {
  programa: Prisma.ProgramaFidelidadCreateManyInput;
  beneficios: Prisma.BeneficioCreateManyInput[];
  cuentasFidelidad: Prisma.CuentaFidelidadCreateManyInput[];
  visitas: Prisma.VisitaCreateManyInput[];
  movimientosPuntos: Prisma.MovimientoPuntosCreateManyInput[];
  aplicados: Prisma.BeneficioAplicadoCreateManyInput[];
  // Lo que se pagó de cada pago aprobado (total menos el descuento).
  montoPago: Map<string, number>;
}

type Pagos = Pick<Prisma.PagoCreateManyInput, 'id' | 'monto' | 'metodo' | 'referenciaExterna'>[];
type Comprobantes = Pick<Prisma.ComprobanteCreateManyInput, 'pagoId' | 'total'>[];

// Aplica `montoPago` a las filas de la operativa: el monto del pago y el total del comprobante. Un
// pago de $0 (cubierto por un beneficio) no tiene método y su referencia es `SIN-COBRO-<id>`,
// como en `pago.repository.ts` y `pago.service.ts`.
export function aplicarMontoPago(
  pagos: Pagos,
  comprobantes: Comprobantes,
  montoPago: Map<string, number>,
): void {
  for (const pago of pagos) {
    const monto = montoPago.get(pago.id!);
    if (monto === undefined) continue;
    pago.monto = monto;
    if (monto === 0) {
      pago.metodo = null;
      pago.referenciaExterna = `SIN-COBRO-${pago.id}`;
    }
  }
  for (const comprobante of comprobantes) {
    const monto = montoPago.get(comprobante.pagoId);
    if (monto !== undefined) comprobante.total = monto;
  }
}

const centavos = (valor: number) => Math.round(valor * 100) / 100;

interface BeneficioSeed extends DatosBeneficio {
  id: string;
  nombre: string;
  menuId: string | null;
  usos: number;
}

interface Comensal {
  cuentaId: string;
  puntos: number;
  montoAcumulado: number;
  // Fechas (ms) de las visitas y de los pagos aprobados que ya se procesaron.
  visitas: number[];
  pagos: { fecha: number; monto: number }[];
  // Último canje (ms) de cada beneficio.
  canjes: Map<string, number>;
}

function armarBeneficios(azar: Azar, e: EntradaFidelizacion): BeneficioSeed[] {
  const desde = instanteBA(e.inicio, '00:00');
  const hasta = instanteBA(sumarDias(e.hoy, 90), '00:00');
  const base = {
    clase: 'RECOMPENSA' as const,
    stockInicial: null,
    stockDisponible: null,
    vigenciaDesde: desde,
    vigenciaHasta: hasta,
    activo: true,
    menuId: null,
    usos: 0,
  };
  // La promoción dura 3 semanas y termina antes de hoy: queda TERMINADA por la fecha.
  const holgura = Math.round((instanteBA(e.hoy, '00:00').getTime() - desde.getTime()) / 86_400_000);
  const inicioPromo = sumarDias(e.inicio, azar.entero(0, holgura - DURACION_PROMOCION_DIAS - 1));
  return [
    {
      ...base,
      id: uuidDesde(azar),
      nombre: 'Bienvenida',
      criterioTipo: 'NUEVO_CLIENTE',
      criterioValor: 1,
      tipoDescuento: 'PORCENTAJE',
      valor: 10,
    },
    {
      ...base,
      id: uuidDesde(azar),
      nombre: 'Cada 5 visitas',
      criterioTipo: 'VISITAS',
      criterioValor: 5,
      tipoDescuento: 'MONTO_FIJO',
      valor: 8000,
    },
    {
      ...base,
      id: uuidDesde(azar),
      nombre: 'Canje de puntos',
      criterioTipo: 'PUNTOS',
      criterioValor: COSTO_CANJE,
      tipoDescuento: 'PORCENTAJE',
      valor: 15,
    },
    {
      ...base,
      id: uuidDesde(azar),
      nombre: 'Promoción de aniversario',
      clase: 'PROMOCION',
      menuId: e.menuId,
      criterioTipo: null,
      criterioValor: null,
      tipoDescuento: 'PORCENTAJE',
      valor: 20,
      vigenciaDesde: instanteBA(inicioPromo, '00:00'),
      vigenciaHasta: instanteBA(sumarDias(inicioPromo, DURACION_PROMOCION_DIAS), '00:00'),
      stockInicial: STOCK_PROMOCION,
      stockDisponible: STOCK_PROMOCION,
    },
  ];
}

export function generarFidelizacion(azar: Azar, entrada: EntradaFidelizacion): SalidaFidelizacion {
  const { restauranteId } = entrada;
  const programa: Prisma.ProgramaFidelidadCreateManyInput = {
    id: uuidDesde(azar),
    restauranteId,
    puntosPorUnidad: PUNTOS_POR_UNIDAD,
  };
  const beneficios = armarBeneficios(azar, entrada);

  const comensales = new Map<string, Comensal>();
  const visitas: Prisma.VisitaCreateManyInput[] = [];
  const movimientosPuntos: Prisma.MovimientoPuntosCreateManyInput[] = [];
  const aplicados: Prisma.BeneficioAplicadoCreateManyInput[] = [];
  const montoPago = new Map<string, number>();

  // Orden cronológico global; a igual instante, por id.
  const cuentas = [...entrada.cuentas].sort(
    (a, b) =>
      a.cerradaEn.getTime() - b.cerradaEn.getTime() ||
      (a.cuentaMesaId < b.cuentaMesaId ? -1 : a.cuentaMesaId > b.cuentaMesaId ? 1 : 0),
  );

  // El tope de beneficios se calibra con lo que se ve: de los pagos con algún beneficio disponible,
  // se aplica la fracción que deja el total en PROPORCION_CON_BENEFICIO.
  let procesados = 0;
  let conCandidato = 0;

  for (const cuenta of cuentas) {
    let c = comensales.get(cuenta.comensalId);
    if (!c) {
      c = {
        cuentaId: uuidDesde(azar),
        puntos: 0,
        montoAcumulado: 0,
        visitas: [],
        pagos: [],
        canjes: new Map(),
      };
      comensales.set(cuenta.comensalId, c);
    }
    const pagoMs = cuenta.pagoEn.getTime();

    // Beneficios que el comensal podría usar en este pago, con su descuento.
    const candidatos: { b: BeneficioSeed; descuento: number }[] = [];
    const canjeaPuntos = c.puntos >= COSTO_CANJE ? azar() < PROPORCION_CANJE : false;
    for (const b of beneficios) {
      if (estadoBeneficio(b, cuenta.pagoEn) !== 'VIGENTE') continue;
      if (b.clase === 'PROMOCION') {
        candidatos.push({ b, descuento: calcularDescuento(b, cuenta.total) });
        continue;
      }
      const ultimo = c.canjes.get(b.id) ?? null;
      const desde = desdeDelCiclo(b.vigenciaDesde, ultimo === null ? null : new Date(ultimo));
      // Después de un canje cuenta lo posterior; el pago del canje no suma.
      const limite = desde.getTime();
      const enCiclo =
        desde === b.vigenciaDesde ? (f: number) => f >= limite : (f: number) => f > limite;
      const datos = {
        visitas: c.visitas.filter(enCiclo).length,
        montoGastado: c.pagos.filter((p) => enCiclo(p.fecha)).reduce((t, p) => t + p.monto, 0),
        puntos: c.puntos,
        tienePagosAprobados: c.pagos.length > 0,
      };
      if (!criterioDe(b.criterioTipo!, b.criterioValor).esElegible(datos)) continue;
      if (b.criterioTipo === 'PUNTOS' && !canjeaPuntos) continue;
      candidatos.push({ b, descuento: calcularDescuento(b, cuenta.total) });
    }

    const hay = candidatos.length > 0;
    const ratio = (conCandidato + 3) / (procesados + 10);
    procesados++;
    if (hay) conCandidato++;

    let elegido: (typeof candidatos)[number] | null = null;
    if (hay && azar() < Math.min(1, PROPORCION_CON_BENEFICIO / ratio)) {
      // Uno solo por pago: el de mayor descuento.
      elegido = candidatos.reduce((mejor, x) => (x.descuento > mejor.descuento ? x : mejor));
    }

    const descuento = elegido?.descuento ?? 0;
    const monto = centavos(cuenta.total - descuento);
    montoPago.set(cuenta.pagoAprobadoId, monto);
    if (elegido) {
      aplicados.push({
        pagoId: cuenta.pagoAprobadoId,
        beneficioId: elegido.b.id,
        montoDescontado: descuento,
      });
      elegido.b.usos++;
      if (elegido.b.stockDisponible !== null) elegido.b.stockDisponible--;
      c.canjes.set(elegido.b.id, pagoMs);
    }

    // Aprobación del pago: acredita y, si fue un canje de puntos, descuenta.
    const puntos = calcularPuntos(monto, PUNTOS_POR_UNIDAD);
    if (puntos > 0) {
      movimientosPuntos.push({
        id: uuidDesde(azar),
        cuentaFidelidadId: c.cuentaId,
        pagoId: cuenta.pagoAprobadoId,
        tipo: 'ACREDITACION',
        puntos,
        fecha: cuenta.pagoEn,
      });
      c.puntos += puntos;
    }
    if (elegido?.b.criterioTipo === 'PUNTOS') {
      movimientosPuntos.push({
        id: uuidDesde(azar),
        cuentaFidelidadId: c.cuentaId,
        pagoId: cuenta.pagoAprobadoId,
        tipo: 'CANJE',
        puntos: -COSTO_CANJE,
        fecha: cuenta.pagoEn,
      });
      c.puntos -= COSTO_CANJE;
    }
    c.montoAcumulado = centavos(c.montoAcumulado + monto);
    c.pagos.push({ fecha: pagoMs, monto });

    // La visita se registra después del pago, al cerrarse la cuenta.
    visitas.push({
      id: uuidDesde(azar),
      cuentaFidelidadId: c.cuentaId,
      cuentaMesaId: cuenta.cuentaMesaId,
      fecha: cuenta.cerradaEn,
    });
    c.visitas.push(cuenta.cerradaEn.getTime());
  }

  const cuentasFidelidad: Prisma.CuentaFidelidadCreateManyInput[] = [...comensales].map(
    ([comensalId, c]) => ({
      id: c.cuentaId,
      comensalId,
      restauranteId,
      puntos: c.puntos,
      cantidadVisitas: c.visitas.length,
      montoAcumulado: c.montoAcumulado,
    }),
  );

  const filasBeneficio: Prisma.BeneficioCreateManyInput[] = beneficios.map((b) => ({
    id: b.id,
    restauranteId,
    nombre: b.nombre,
    clase: b.clase,
    menuId: b.menuId,
    criterioTipo: b.criterioTipo,
    criterioValor: b.criterioValor,
    tipoDescuento: b.tipoDescuento,
    valor: b.valor,
    vigenciaDesde: b.vigenciaDesde,
    vigenciaHasta: b.vigenciaHasta,
    stockInicial: b.stockInicial,
    stockDisponible: b.stockInicial === null ? null : b.stockInicial - b.usos,
    activo: true,
  }));

  return {
    programa,
    beneficios: filasBeneficio,
    cuentasFidelidad,
    visitas,
    movimientosPuntos,
    aplicados,
    montoPago,
  };
}
