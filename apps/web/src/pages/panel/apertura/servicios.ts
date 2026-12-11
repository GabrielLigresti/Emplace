import type {
  AsistenteApertura,
  DemandaPlato,
  DiaSemana,
  EstadoServicio,
  FranjaRef,
  SemanaEnCurso,
  ServicioEnCurso,
  TurnoPlanificado,
} from '@pgim/shared';
import { abreEl } from '@pgim/shared';
import { clave, nombreDia } from './semana';

type Arquetipo = 'MOZO' | 'COCINERO';

export interface PersonalVista {
  arquetipo: Arquetipo;
  nombres: string[];
  // null si el servicio ya empezó: la API no lo calcula.
  necesarios: number | null;
  falta: number;
}

export interface ServicioVista {
  clave: string;
  fecha: string;
  franja: FranjaRef;
  estado: EstadoServicio;
  // Estimados si está por venir; si no, atendidos (en curso, más los reservados).
  cubiertos: number;
  limiteInferior: number | null;
  limiteSuperior: number | null;
  reservados: number;
  previsto: number | null;
  ingreso: number | null;
  demanda: DemandaPlato[];
  personal: PersonalVista[];
  faltaStock: boolean;
  faltanMesas: boolean;
  // false si la API no informa el personal (semana en curso sin confirmar): `personal` va vacío
  // porque no se sabe, no porque no haga falta.
  personalConocido: boolean;
}

export interface Pendiente {
  tipo: 'PERSONAL' | 'STOCK' | 'MESAS';
  titulo: string;
  detalle: string | null;
  grave: boolean;
  asignar?: { fecha: string; franja: FranjaRef; arquetipo: Arquetipo };
}

const ORDEN_TIPO: Record<Pendiente['tipo'], number> = { PERSONAL: 0, STOCK: 1, MESAS: 2 };
const ORDEN_ARQUETIPO: Record<Arquetipo, number> = { MOZO: 0, COCINERO: 1 };

// «la cena», «el almuerzo»: el género sale de la terminación del nombre.
const articulo = (nombre: string) => (nombre.trim().toLowerCase().endsWith('a') ? 'la' : 'el');

// «la cena del viernes 11».
export function servicioConDia(fecha: string, franja: FranjaRef): string {
  const nombre = franja.nombre.trim().toLowerCase();
  const dia = `${nombreDia(fecha).toLowerCase()} ${Number(fecha.slice(8, 10))}`;
  return `${articulo(nombre)} ${nombre} del ${dia}`;
}

const porServicio = (
  a: { fecha: string; franja: FranjaRef },
  b: { fecha: string; franja: FranjaRef },
) => a.fecha.localeCompare(b.fecha) || a.franja.orden - b.franja.orden;

const abierto = (diasCierre: readonly DiaSemana[], fecha: string) => abreEl(diasCierre, fecha);

function personalVista(
  arquetipo: Arquetipo,
  nombres: string[],
  necesarios: number | null,
  asignados: number,
): PersonalVista {
  return {
    arquetipo,
    nombres,
    necesarios,
    falta: necesarios === null ? 0 : Math.max(0, necesarios - asignados),
  };
}

// Un puesto sin necesarios ni asignados no se muestra.
const pideGente = (necesarios: number, asignados: number) => necesarios > 0 || asignados > 0;

const porArquetipo = (a: PersonalVista, b: PersonalVista) =>
  ORDEN_ARQUETIPO[a.arquetipo] - ORDEN_ARQUETIPO[b.arquetipo];

export function serviciosDeSiguiente(a: AsistenteApertura): ServicioVista[] {
  const { turnos, alertas } = a.planificacion;
  return a.pronosticos
    .filter((p) => abierto(a.diasCierre, p.fecha))
    .map((p) => {
      const k = clave(p);
      const nombresDe = (arq: Arquetipo) =>
        turnos.filter((t) => clave(t) === k && t.arquetipo === arq).map((t) => t.nombre);
      const delServicio = (tipo: string) =>
        alertas.some(
          (al) => al.tipo === tipo && al.fecha === p.fecha && al.franja?.id === p.franja.id,
        );
      return {
        clave: k,
        fecha: p.fecha,
        franja: p.franja,
        estado: 'POR_VENIR' as const,
        cubiertos: p.cubiertosEstimados,
        limiteInferior: p.limiteInferior,
        limiteSuperior: p.limiteSuperior,
        reservados: p.cubiertosReservados,
        previsto: null,
        ingreso: p.ingresoEstimado,
        demanda: p.demanda,
        personal: a.personal
          .filter((x) => clave(x) === k && pideGente(x.necesarios, x.asignados))
          .map((x) => personalVista(x.arquetipo, nombresDe(x.arquetipo), x.necesarios, x.asignados))
          .sort(porArquetipo),
        faltaStock: delServicio('FALTANTE_STOCK_PREVISTO'),
        faltanMesas: delServicio('CAPACIDAD_MESAS'),
        personalConocido: true,
      };
    })
    .sort(porServicio);
}

function cubiertosEnCurso(s: ServicioEnCurso): number {
  if (s.estado === 'POR_VENIR') return s.estimado ?? 0;
  return s.estado === 'EN_CURSO' ? s.atendidos + s.reservados : s.atendidos;
}

export function serviciosEnCurso(s: SemanaEnCurso): ServicioVista[] {
  // Sin confirmar, la API cuenta cero asignados: serían faltantes falsos en todos los servicios.
  const confirmada = s.planificacion?.estado === 'CONFIRMADA';
  return s.servicios
    .filter((x) => abierto(s.diasCierre, x.fecha))
    .map((x) => {
      const porVenir = x.estado === 'POR_VENIR';
      const nombresDe = (arq: Arquetipo) =>
        x.turnos.filter((t) => t.arquetipo === arq).map((t) => t.nombre);
      const personal = porVenir
        ? confirmada
          ? x.personal
              .filter((p) => pideGente(p.necesarios, p.asignados))
              .map((p) =>
                personalVista(p.arquetipo, nombresDe(p.arquetipo), p.necesarios, p.asignados),
              )
          : []
        : (['MOZO', 'COCINERO'] as const)
            .filter((arq) => nombresDe(arq).length > 0)
            .map((arq) => personalVista(arq, nombresDe(arq), null, 0));
      return {
        clave: clave(x),
        fecha: x.fecha,
        franja: x.franja,
        estado: x.estado,
        cubiertos: cubiertosEnCurso(x),
        limiteInferior: x.limiteInferior,
        limiteSuperior: x.limiteSuperior,
        reservados: x.reservados,
        previsto: x.previsto,
        ingreso: x.ingresoEstimado,
        demanda: x.demanda,
        personal: personal.sort(porArquetipo),
        faltaStock: s.faltantesStock.some(
          (f) => f.fecha === x.fecha && f.franja.id === x.franja.id,
        ),
        // La API de la semana en curso no informa las mesas.
        faltanMesas: false,
        personalConocido: !porVenir || confirmada,
      };
    })
    .sort(porServicio);
}

export const singular = (arq: Arquetipo) => (arq === 'MOZO' ? 'mozo' : 'cocinero');

// Cuánta gente hay para un puesto que necesita personal: con ninguno, se dice con todas las letras.
export function textoHay(necesarios: number, hay: number): string {
  if (hay > 0) return `Hay ${hay} de ${necesarios}`;
  return `${necesarios === 1 ? 'Hace' : 'Hacen'} falta ${necesarios} y no hay ninguno`;
}

// Lo que dice la celda de un puesto con faltante; el detalle y los pendientes dan la cantidad.
export function textoFaltante(arquetipo: Arquetipo, falta: number): string {
  return falta === 1 ? `Falta ${singular(arquetipo)}` : `Faltan ${falta} ${singular(arquetipo)}s`;
}

export function textoReservados(reservados: number): string {
  return reservados === 0
    ? 'Sin reservas'
    : `${reservados} ${reservados === 1 ? 'reservado' : 'reservados'}`;
}

function pendienteDePersonal(s: ServicioVista, p: PersonalVista): Pendiente {
  const necesarios = p.necesarios ?? 0;
  const hay = necesarios - p.falta;
  const que =
    p.falta === 1
      ? `Falta 1 ${singular(p.arquetipo)}`
      : `Faltan ${p.falta} ${singular(p.arquetipo)}s`;
  return {
    tipo: 'PERSONAL',
    titulo: `${que} en ${servicioConDia(s.fecha, s.franja)}`,
    detalle: textoHay(necesarios, hay),
    grave: true,
    asignar: { fecha: s.fecha, franja: s.franja, arquetipo: p.arquetipo },
  };
}

function armarPendientes(
  servicios: ServicioVista[],
  alertas: {
    tipo: 'STOCK' | 'MESAS';
    descripcion: string;
    grave: boolean;
    fecha: string;
    franja: FranjaRef;
  }[],
): Pendiente[] {
  const filas: { orden: number; fecha: string; franja: FranjaRef; pendiente: Pendiente }[] = [];
  for (const s of servicios.filter((x) => x.estado === 'POR_VENIR')) {
    for (const p of s.personal.filter((x) => x.falta > 0)) {
      filas.push({
        orden: ORDEN_TIPO.PERSONAL * 10 + ORDEN_ARQUETIPO[p.arquetipo],
        fecha: s.fecha,
        franja: s.franja,
        pendiente: pendienteDePersonal(s, p),
      });
    }
  }
  const abiertos = new Set(servicios.map((s) => s.clave));
  for (const al of alertas.filter((x) => abiertos.has(clave(x)))) {
    filas.push({
      orden: ORDEN_TIPO[al.tipo] * 10,
      fecha: al.fecha,
      franja: al.franja,
      pendiente: { tipo: al.tipo, titulo: al.descripcion, detalle: null, grave: al.grave },
    });
  }
  return filas
    .sort(
      (x, y) =>
        Math.floor(x.orden / 10) - Math.floor(y.orden / 10) ||
        porServicio(x, y) ||
        x.orden - y.orden,
    )
    .map((f) => f.pendiente);
}

export function pendientesDeSiguiente(a: AsistenteApertura): Pendiente[] {
  const alertas = a.planificacion.alertas.flatMap((al) => {
    if (!al.fecha || !al.franja) return [];
    if (al.tipo === 'FALTANTE_PERSONAL') return [];
    return [
      {
        tipo: al.tipo === 'CAPACIDAD_MESAS' ? ('MESAS' as const) : ('STOCK' as const),
        descripcion: al.descripcion,
        grave: al.severidad === 'CRITICA',
        fecha: al.fecha,
        franja: al.franja,
      },
    ];
  });
  return armarPendientes(serviciosDeSiguiente(a), alertas);
}

export function pendientesEnCurso(s: SemanaEnCurso): Pendiente[] {
  const alertas = s.faltantesStock.map((f) => ({
    tipo: 'STOCK' as const,
    descripcion: f.descripcion,
    grave: f.severidad === 'CRITICA',
    fecha: f.fecha,
    franja: f.franja,
  }));
  return armarPendientes(serviciosEnCurso(s), alertas);
}

// Servicios por venir con el personal completo, sobre el total de los por venir.
export function serviciosCubiertos(servicios: ServicioVista[]): {
  cubiertos: number;
  total: number;
} {
  const porVenir = servicios.filter((s) => s.estado === 'POR_VENIR');
  return {
    cubiertos: porVenir.filter((s) => s.personal.every((p) => p.falta === 0)).length,
    total: porVenir.length,
  };
}

export const textoAsignar = (arq: Arquetipo) => `Asignar ${singular(arq)}`;

export type VistaSemana = 'siguiente' | 'actual';

const unidad = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

// Línea con la que cierran los pendientes. Null si no se sabe o no hay nada que decir:
// sin servicios por venir, con el personal desconocido (semana en curso sin confirmar, donde
// `personal` llega vacío) o sin ningún servicio completo.
export function lineaPersonalCompleto({
  servicios,
  vista,
  hayPendientes,
  personalConocido,
}: {
  servicios: ServicioVista[];
  vista: VistaSemana;
  hayPendientes: boolean;
  personalConocido: boolean;
}): string | null {
  const { cubiertos, total } = serviciosCubiertos(servicios);
  if (!personalConocido || total === 0 || cubiertos === 0) return null;
  const conFalta = cubiertos < total;
  const sufijo = vista === 'actual' ? ' por venir' : '';
  const cuales =
    cubiertos === 1
      ? `${conFalta ? 'El otro' : 'El'} servicio${sufijo} tiene`
      : `${conFalta ? 'Los otros' : 'Los'} ${cubiertos} servicios${sufijo} tienen`;
  const stock = vista === 'actual' && !hayPendientes ? ' y el stock alcanza' : '';
  return `${cuales} el personal completo${stock}`;
}

export interface PersonaDelResumen {
  empleadoId: string;
  nombre: string;
  turnos: number;
  texto: string;
}

// Quiénes trabajan en la planificación y cuántos turnos tiene cada uno: de más a menos turnos y,
// a igual cantidad, por nombre.
export function resumenPorPersona(turnos: TurnoPlanificado[]): {
  mozos: PersonaDelResumen[];
  cocineros: PersonaDelResumen[];
} {
  const porRol = (arq: Arquetipo): PersonaDelResumen[] => {
    const cuenta = new Map<string, PersonaDelResumen>();
    for (const t of turnos.filter((x) => x.arquetipo === arq)) {
      const p = cuenta.get(t.empleadoId) ?? {
        empleadoId: t.empleadoId,
        nombre: t.nombre,
        turnos: 0,
        texto: '',
      };
      p.turnos += 1;
      cuenta.set(t.empleadoId, p);
    }
    return [...cuenta.values()]
      .map((p) => ({ ...p, texto: `${p.turnos} ${unidad(p.turnos, 'turno', 'turnos')}` }))
      .sort((a, b) => b.turnos - a.turnos || a.nombre.localeCompare(b.nombre, 'es'));
  };
  return { mozos: porRol('MOZO'), cocineros: porRol('COCINERO') };
}

// Reservas que entraron desde que se generó la planificación, para el modal de confirmar.
export function textoReservasNuevas(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? 'Entró 1 reserva desde que se generó.'
    : `Entraron ${n} reservas desde que se generó.`;
}

// Resumen del modal de confirmar: servicios con el personal completo y lo que falta.
export function resumenDeConfirmacion(
  servicios: ServicioVista[],
  pendientes: Pendiente[],
): {
  personal: string | null;
  // Todos los servicios por venir tienen el personal completo.
  personalCompleto: boolean;
  faltantes: { tono: 'bad' | 'warn'; texto: string }[];
} {
  const { cubiertos, total } = serviciosCubiertos(servicios);
  return {
    personal:
      total === 0
        ? null
        : `${cubiertos} de ${total} ${unidad(total, 'servicio', 'servicios')} con el personal completo`,
    personalCompleto: cubiertos === total,
    faltantes: pendientes.map((p) => ({
      tono: p.tipo === 'PERSONAL' ? ('bad' as const) : ('warn' as const),
      texto: p.titulo,
    })),
  };
}

// Qué decir cuando no hay a quién asignar: cuántos ya trabajan a esa hora y cuántos no
// tienen horas. Sin ninguno de los dos, no hay empleados de ese puesto.
export function textoSinLibres(
  arquetipo: Arquetipo,
  ocupados: number,
  sinHoras: number,
): { titulo: string; detalle: string } {
  const plural = `${singular(arquetipo)}s`;
  const trabajan = `${ocupados} ${unidad(ocupados, 'ya trabaja', 'ya trabajan')} a esa hora`;
  const tope = `${sinHoras} ${unidad(sinHoras, 'llegó', 'llegaron')} a su tope de horas de la semana`;
  const detalle =
    ocupados > 0 && sinHoras > 0
      ? `${trabajan} y ${tope}.`
      : ocupados > 0
        ? `${trabajan}.`
        : sinHoras > 0
          ? `${tope}.`
          : `Todavía no hay ${plural} cargados en la sucursal.`;
  return { titulo: `No hay ${plural} libres`, detalle };
}

export function tituloDePendientes(vista: VistaSemana, confirmada: boolean): string {
  if (vista === 'actual') return 'Falta resolver';
  return confirmada ? 'Alertas de la semana' : 'Para revisar antes de confirmar';
}

// Lo que pasa con el turno asignado: se publica al confirmar, o le llega ya a la persona.
export function avisoDePublicacion(publicado: boolean): string {
  return publicado
    ? 'El turno le aparece enseguida en «Mis turnos». Después no se puede quitar.'
    : 'El turno se publica cuando confirmes la semana.';
}

export function avisoDeAsignacion(nombre: string, fecha: string, franja: FranjaRef): string {
  return `${nombre} quedó en ${servicioConDia(fecha, franja)}`;
}

// Servicio que queda elegido al abrir la pantalla: el primero con faltante de personal; si no
// hay, el de más cubiertos en la semana que viene, y en esta semana el primero por venir, si
// no el que está en curso, si no el último.
export function servicioInicial(servicios: ServicioVista[], vista: VistaSemana): string | null {
  const conFalta = servicios.find((s) => s.personal.some((p) => p.falta > 0));
  if (conFalta) return conFalta.clave;
  if (vista === 'siguiente') {
    return (
      servicios.reduce<ServicioVista | null>(
        (mayor, s) => (!mayor || s.cubiertos > mayor.cubiertos ? s : mayor),
        null,
      )?.clave ?? null
    );
  }
  return (
    (
      servicios.find((s) => s.estado === 'POR_VENIR') ??
      servicios.find((s) => s.estado === 'EN_CURSO') ??
      servicios[servicios.length - 1]
    )?.clave ?? null
  );
}

// Qué pasa con la semana al guardar la configuración: la que viene sin confirmar se regenera a
// mano; en el resto, el personal necesario se recalcula solo y los turnos asignados no cambian.
export function textoConfiguracion(vista: VistaSemana, confirmada: boolean): string {
  return vista === 'siguiente' && !confirmada
    ? 'Para aplicar los cambios a la semana que viene, regenerala.'
    : 'El personal necesario se vuelve a calcular con estos valores. Los turnos ya asignados no cambian.';
}
