import { abreEl, type DiaSemana, type FranjaRef } from '@pgim/shared';
import { capacidadDeFranja, horasDeFranja } from '../capacidad/capacidad';
import { fechaDe, sumarDias } from '../franjas/franjas';
import { DistribucionDemanda } from './distribucion';
import {
  FACTOR_DIA_GENERICO,
  estimarAsistencia,
  estimarCurva,
  estimarPatron,
  type ReservaPronostico,
} from './parametros';
import {
  diaSemana,
  diasEntre,
  ingresoEstimado,
  semanasCompletas,
  servicioDeReserva,
  type HorarioServicioDatos,
  type ItemPronostico,
  type Observacion,
} from './pronostico';

// Pronóstico por reservas: lo que van a consumir las reservas vigentes más lo
// que todavía falta reservar según el patrón habitual. Funciones puras, sin
// Prisma ni reloj: `ahora` llega por parámetro.

const DIA_MS = 86_400_000;
const DIAS_HISTORIAL = 26 * 7;
const DIAS_PARTICIPACION = 56; // 8 semanas
const FRACCION_CAPACIDAD = 0.15; // nivel inicial sin otra referencia
const PLATOS_POR_CUBIERTO = 2;
const PESO_PLATOS = 30;
const DISPERSION_INICIAL = 3;
const P_INFERIOR = 0.1;
const P_SUPERIOR = 0.9;
const P_PERSONAL = 0.7;

export interface ContextoPronostico {
  reservas: ReservaPronostico[]; // de la sucursal, todos los estados
  reservasRestaurante: ReservaPronostico[]; // para curva y asistencia
  horarios: HorarioServicioDatos[];
  diasCierre: DiaSemana[];
  items: ItemPronostico[];
  capacidadMesas: number[];
  hermana: Pick<ContextoPronostico, 'reservas' | 'horarios' | 'diasCierre'> | null;
}

export interface FilaPronosticada {
  fecha: string;
  franja: FranjaRef;
  cubiertosReservados: number;
  cubiertosEstimados: number;
  limiteInferior: number;
  limiteSuperior: number;
  cubiertosPersonal: number;
  desvio: number;
  ingresoEstimado: number;
  metodo: 'RESERVAS_Y_PATRON';
  demanda: { itemMenuId: string; cantidad: number }[];
}

const finito = (n: number) => (Number.isFinite(n) ? n : 0);

// --- Distribución de un servicio ---------------------------------------

// Asisten de las reservas vigentes (binomial por reserva) más los que todavía
// van a reservar (binomial negativa); las dos partes se suman sin corregirse.
export function distribucionServicio(e: {
  grupos: number[];
  asistencia: number;
  curva: number; // c(L)
  habitual: { media: number; varianza: number };
  dispersion: number;
}): DistribucionDemanda {
  const { grupos, asistencia: a, curva, habitual, dispersion } = e;
  const personas = grupos.reduce((s, p) => s + p, 0);
  const personasCuadrado = grupos.reduce((s, p) => s + p * p, 0);
  const reservados = new DistribucionDemanda(a * personas, a * (1 - a) * personasCuadrado);

  const faltan = Math.min(1, Math.max(0, 1 - curva));
  const media = habitual.media * faltan;
  const varianza = dispersion * media + faltan * faltan * habitual.varianza;
  return reservados.sumar(new DistribucionDemanda(finito(media), finito(varianza)));
}

// --- Reparto de platos --------------------------------------------------

// Reparte el total (redondeado) de las cuotas por resto mayor, para que el
// consumo semanal de un plato se conserve aunque cada servicio sea chico.
export function repartirPorSemana(cuotas: number[]): number[] {
  const limpias = cuotas.map((c) => (Number.isFinite(c) && c > 0 ? c : 0));
  const total = Math.round(limpias.reduce((s, c) => s + c, 0));
  const piso = limpias.map(Math.floor);
  let resto = total - piso.reduce((s, c) => s + c, 0);
  const orden = limpias
    .map((c, i) => ({ i, fraccion: c - Math.floor(c) }))
    .sort((x, y) => y.fraccion - x.fraccion || x.i - y.i);
  for (const { i } of orden) {
    if (resto <= 0) break;
    piso[i]! += 1;
    resto -= 1;
  }
  return piso;
}

// --- Historial propio ---------------------------------------------------

interface Servicio {
  cubiertos: number;
  platos: Map<string, number>;
}

interface Historia {
  inicio: string | null; // primera fecha de servicio con datos
  fin: string; // ayer
  fechas: string[]; // de inicio a fin, también los días cerrados
  servicios: Map<string, Map<string, Servicio>>; // franja → fecha → servicio
  series: Map<string, Observacion[]>; // franja → un valor por día abierto
}

// Reservas FINALIZADA con fecha de servicio entre hoy − 26 semanas y ayer.
function armarHistoria(
  reservas: ReservaPronostico[],
  horarios: HorarioServicioDatos[],
  diasCierre: readonly DiaSemana[],
  hoy: string,
): Historia {
  const fin = sumarDias(hoy, -1);
  const desde = sumarDias(hoy, -DIAS_HISTORIAL);
  const servicios = new Map<string, Map<string, Servicio>>();
  let inicio: string | null = null;
  for (const r of reservas) {
    if (r.estado !== 'FINALIZADA') continue;
    const s = servicioDeReserva(r.inicio, horarios);
    if (!s || s.fecha < desde || s.fecha > fin) continue;
    if (inicio === null || s.fecha < inicio) inicio = s.fecha;
    const porFecha = servicios.get(s.franja.id) ?? new Map<string, Servicio>();
    const acum = porFecha.get(s.fecha) ?? { cubiertos: 0, platos: new Map<string, number>() };
    acum.cubiertos += r.cantidadPersonas;
    for (const l of r.lineas)
      acum.platos.set(l.itemMenuId, (acum.platos.get(l.itemMenuId) ?? 0) + l.cantidad);
    porFecha.set(s.fecha, acum);
    servicios.set(s.franja.id, porFecha);
  }

  const fechas =
    inicio === null
      ? []
      : Array.from({ length: diasEntre(inicio, fin) + 1 }, (_, i) => sumarDias(inicio, i));
  const abiertas = fechas.filter((f) => abreEl(diasCierre, f));
  const series = new Map<string, Observacion[]>();
  if (inicio !== null) {
    for (const h of horarios) {
      const porFecha = servicios.get(h.id);
      series.set(
        h.id,
        abiertas.map((fecha) => ({ fecha, valor: porFecha?.get(fecha)?.cubiertos ?? 0 })),
      );
    }
  }
  return { inicio, fin, fechas, servicios, series };
}

const media = (serie: Observacion[]) =>
  serie.length === 0 ? 0 : serie.reduce((s, o) => s + o.valor, 0) / serie.length;

// Semanas completas de historial propio, desde la primera fecha con datos.
export function semanasHistorial(
  c: Pick<ContextoPronostico, 'reservas' | 'horarios' | 'diasCierre'>,
  ahora: Date,
): number {
  const h = armarHistoria(c.reservas, c.horarios, c.diasCierre, fechaDe(ahora));
  return semanasCompletas(h.inicio, h.fin);
}

// --- Valores iniciales --------------------------------------------------

// Nivel por nombre de franja y factor del día de la otra sucursal, o null si
// no tiene historial.
function patronHermana(c: NonNullable<ContextoPronostico['hermana']>, hoy: string) {
  const h = armarHistoria(c.reservas, c.horarios, c.diasCierre, hoy);
  if (h.inicio === null) return null;
  const patron = estimarPatron({
    series: h.series,
    inicial: {
      nivel: new Map([...h.series].map(([id, serie]) => [id, media(serie)])),
      factorDia: FACTOR_DIA_GENERICO,
    },
    hoy,
  });
  const porNombre = new Map<string, number>();
  for (const f of c.horarios) {
    const nivel = patron.nivel.get(f.id);
    if (nivel) porNombre.set(f.nombre, nivel.media);
  }
  return { porNombre, factorDia: patron.factorDia };
}

// Inicio de la franja en hora de Argentina (UTC−3).
const inicioDeFranja = (fecha: string, horaInicio: string) =>
  new Date(`${fecha}T${horaInicio.slice(0, 5)}:00-03:00`);

// --- Pronóstico ---------------------------------------------------------

export function pronosticarPorReservas(
  c: ContextoPronostico,
  fechas: string[],
  ahora: Date,
): FilaPronosticada[] {
  const hoy = fechaDe(ahora);
  const historia = armarHistoria(c.reservas, c.horarios, c.diasCierre, hoy);
  const franjas = [...c.horarios].sort((a, b) => a.orden - b.orden);

  // Valores iniciales: la otra sucursal si tiene historial; si no, el 15 % de
  // la capacidad de la franja y el patrón genérico.
  const hermana = c.hermana ? patronHermana(c.hermana, hoy) : null;
  const nivelInicial = new Map<string, number>();
  for (const f of franjas) {
    const deHermana = hermana?.porNombre.get(f.nombre);
    nivelInicial.set(
      f.id,
      deHermana ?? FRACCION_CAPACIDAD * capacidadDeFranja(c.capacidadMesas, horasDeFranja(f)),
    );
  }
  const patron = estimarPatron({
    series: historia.series,
    inicial: { nivel: nivelInicial, factorDia: hermana?.factorDia ?? FACTOR_DIA_GENERICO },
    hoy,
  });

  const curva = estimarCurva(c.reservasRestaurante);

  // Grupos de las reservas vigentes por servicio.
  const vigentes = new Map<string, number[]>();
  for (const r of c.reservas) {
    if (r.estado !== 'PENDIENTE' && r.estado !== 'ACTIVA') continue;
    const s = servicioDeReserva(r.inicio, c.horarios);
    if (!s) continue;
    const clave = `${s.fecha}|${s.franja.id}`;
    vigentes.set(clave, [...(vigentes.get(clave) ?? []), r.cantidadPersonas]);
  }

  // Participación por plato y franja, sobre las últimas 8 semanas.
  const desdeParticipacion = sumarDias(historia.fin, -(DIAS_PARTICIPACION - 1));
  const idsItems = new Set(c.items.map((i) => i.id));
  const participacion = new Map<string, Map<string, number>>();
  for (const f of franjas) {
    const platos = new Map<string, number>();
    let cubiertos = 0;
    for (const [fecha, s] of historia.servicios.get(f.id) ?? []) {
      if (fecha < desdeParticipacion) continue;
      cubiertos += s.cubiertos;
      for (const [id, n] of s.platos)
        if (idsItems.has(id)) platos.set(id, (platos.get(id) ?? 0) + n);
    }
    const porItem = new Map<string, number>();
    for (const item of c.items) {
      const aporte = (PLATOS_POR_CUBIERTO * PESO_PLATOS) / c.items.length;
      porItem.set(item.id, ((platos.get(item.id) ?? 0) + aporte) / (cubiertos + PESO_PLATOS));
    }
    participacion.set(f.id, porItem);
  }

  const filas: (FilaPronosticada & { cuotas: Map<string, number> })[] = [];
  for (const fecha of fechas) {
    if (!abreEl(c.diasCierre, fecha)) continue;
    const factor = patron.factorDia[diaSemana(fecha)] ?? 1;
    for (const f of franjas) {
      const grupos = vigentes.get(`${fecha}|${f.id}`) ?? [];
      const dias = Math.max(
        0,
        (inicioDeFranja(fecha, f.horaInicio).getTime() - ahora.getTime()) / DIA_MS,
      );
      const nivel = patron.nivel.get(f.id) ?? { media: 0, varianza: 0 };
      // Sin mesas activas queda solo lo reservado.
      const habitual =
        c.capacidadMesas.length === 0
          ? { media: 0, varianza: 0 }
          : { media: nivel.media * factor, varianza: factor * factor * nivel.varianza };
      const d = distribucionServicio({
        grupos,
        asistencia: estimarAsistencia(c.reservasRestaurante, dias),
        curva: curva(dias),
        habitual,
        dispersion: patron.dispersion || DISPERSION_INICIAL,
      });
      const estimados = Math.max(0, Math.round(finito(d.media)));
      const cuotas = new Map<string, number>();
      if (c.items.length > 0)
        for (const item of c.items)
          cuotas.set(item.id, finito(d.media) * (participacion.get(f.id)?.get(item.id) ?? 0));
      filas.push({
        fecha,
        franja: { id: f.id, nombre: f.nombre, orden: f.orden },
        cubiertosReservados: grupos.reduce((s, p) => s + p, 0),
        cubiertosEstimados: estimados,
        limiteInferior: Math.min(d.cuantil(P_INFERIOR), estimados),
        limiteSuperior: Math.max(d.cuantil(P_SUPERIOR), estimados),
        cubiertosPersonal: Math.max(d.cuantil(P_PERSONAL), estimados),
        desvio: Math.round(Math.sqrt(Math.max(0, finito(d.varianza))) * 10_000) / 10_000,
        ingresoEstimado: 0,
        metodo: 'RESERVAS_Y_PATRON',
        demanda: [],
        cuotas,
      });
    }
  }

  // Reparto por resto mayor de cada plato entre todas las filas.
  const demandas = filas.map(() => [] as { itemMenuId: string; cantidad: number }[]);
  for (const item of c.items) {
    const reparto = repartirPorSemana(filas.map((f) => f.cuotas.get(item.id) ?? 0));
    reparto.forEach((cantidad, i) => {
      if (cantidad > 0) demandas[i]!.push({ itemMenuId: item.id, cantidad });
    });
  }
  return filas.map(({ cuotas: _cuotas, ...fila }, i) => ({
    ...fila,
    demanda: demandas[i]!,
    ingresoEstimado: ingresoEstimado(demandas[i]!, c.items),
  }));
}
