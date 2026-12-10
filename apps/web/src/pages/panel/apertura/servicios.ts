import type {
  AsistenteApertura,
  DemandaPlato,
  DiaSemana,
  EstadoServicio,
  FranjaRef,
  SemanaEnCurso,
  ServicioEnCurso,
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
          .filter((x) => clave(x) === k)
          .map((x) => personalVista(x.arquetipo, nombresDe(x.arquetipo), x.necesarios, x.asignados))
          .sort(porArquetipo),
        faltaStock: delServicio('FALTANTE_STOCK_PREVISTO'),
        faltanMesas: delServicio('CAPACIDAD_MESAS'),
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
          ? x.personal.map((p) =>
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
      };
    })
    .sort(porServicio);
}

const singular = (arq: Arquetipo) => (arq === 'MOZO' ? 'mozo' : 'cocinero');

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
    detalle: `Hay ${hay} de ${necesarios}`,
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

// Servicio que queda elegido al abrir la pantalla: el primero con faltante de personal; si no
// hay, el de más cubiertos en la semana que viene, y en esta semana el primero por venir, si
// no el que está en curso, si no el último.
export function servicioInicial(
  servicios: ServicioVista[],
  vista: 'siguiente' | 'actual',
): string | null {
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
