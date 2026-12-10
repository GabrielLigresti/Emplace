import {
  ETIQUETA_UNIDAD,
  type Arquetipo,
  type FranjaRef,
  type Severidad,
  type TipoAlertaSimulador,
} from '@pgim/shared';
import { capacidadDeFranja } from '../capacidad/capacidad';
import { DistribucionDemanda } from '../pronostico/distribucion';
import { insumosNecesarios, type Componente, type Receta } from '../receta/receta';

// Verificadores del simulador de apertura (Strategy): cada uno recibe los
// pronósticos de la semana, ordenados por fecha y con el almuerzo antes que
// la cena, y devuelve las alertas nuevas.

export interface PronosticoAVerificar {
  id: string;
  fecha: string;
  franja: FranjaRef;
  cubiertosEstimados: number;
  cubiertosPersonal: number; // dotación: cubiertos al percentil del personal
  desvio: number;
  demanda: { itemMenuId: string; cantidad: number }[];
}

export interface AlertaNueva {
  tipo: TipoAlertaSimulador;
  severidad: Severidad;
  descripcion: string;
  pronosticoId: string | null;
  existenciaId: string | null;
  fecha: string;
  franja: FranjaRef;
  arquetipo: Arquetipo | null;
  cantidad: number;
}

export interface Verificador {
  verificar(pronosticos: PronosticoAVerificar[]): AlertaNueva[];
}

export interface ContextoStock {
  semanaDesde: string;
  recetas: Map<string, Receta>; // por itemMenuId
  existencias: Map<
    string,
    { existenciaId: string | null; nombre: string; unidad: string; cantidad: number }
  >; // por componenteId
}

export interface ContextoMesas {
  capacidadMesas: number[];
  horasPorFranja: Map<string, number>; // por id de franja
  reservados: Map<string, number>; // clave `${fecha}|${franja.id}`
}

const EPSILON = 1e-9;
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Los servicios los nombra cada sucursal: el artículo sale de la terminación
// ("el almuerzo", "la merienda"); si no es -o ni -a ("Brunch", "Happy hour"),
// se dice "el servicio de" para no errarle.
const conArticulo = (nombre: string) =>
  /o$/.test(nombre)
    ? `el ${nombre}`
    : /a$/.test(nombre)
      ? `la ${nombre}`
      : `el servicio de ${nombre}`;

// "la cena del viernes 6", "la merienda del martes 9".
export function servicioLegible(fecha: string, franja: Pick<FranjaRef, 'nombre'>): string {
  const dia = DIAS[new Date(`${fecha}T00:00:00Z`).getUTCDay()]!;
  const numero = Number(fecha.slice(8, 10));
  const nombre = franja.nombre.trim().toLocaleLowerCase('es');
  return `${conArticulo(nombre)} del ${dia} ${numero}`;
}

// "en la cena del viernes 6", "en la merienda del martes 9".
export function momentoLegible(fecha: string, franja: Pick<FranjaRef, 'nombre'>): string {
  return `en ${servicioLegible(fecha, franja)}`;
}

// Para abrir una oración con el momento.
export const conMayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

function diasDesde(desde: string, fecha: string): number {
  return Math.round(
    (Date.parse(`${fecha}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000,
  );
}

// Nombre y unidad de los componentes de las recetas, para describir un insumo
// que no tiene Existencia en la sucursal.
function datosDe(recetas: Map<string, Receta>): Map<string, { nombre: string; unidad: string }> {
  const nombres = new Map<string, { nombre: string; unidad: string }>();
  const visitar = (c: Componente) => {
    if (nombres.has(c.id)) return;
    nombres.set(c.id, { nombre: c.nombre, unidad: ETIQUETA_UNIDAD[c.unidadBase] });
    c.receta?.lineas.forEach((l) => visitar(l.componente));
  };
  for (const r of recetas.values()) r.lineas.forEach((l) => visitar(l.componente));
  return nombres;
}

const numeroLegible = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

// "27,6 kg": desde 1000 los gramos pasan a kg y los mililitros a l.
function cantidadLegible(cantidad: number, unidad: string): string {
  const mayor = unidad === 'g' ? 'kg' : unidad === 'ml' ? 'l' : null;
  const [valor, etiqueta] =
    mayor && cantidad >= 1000 ? [cantidad / 1000, mayor] : [cantidad, unidad];
  return `${numeroLegible.format(valor)}${etiqueta ? ` ${etiqueta}` : ''}`;
}

// Cuánto hay que multiplicar el consumo de la semana para cubrir una demanda
// alta pero posible: el cuantil 85 del total semanal sobre su media.
export function margenSemanal(pronosticos: PronosticoAVerificar[]): number {
  const media = pronosticos.reduce((suma, p) => suma + p.cubiertosEstimados, 0);
  if (media <= 0) return 1;
  const varianza = pronosticos.reduce((suma, p) => suma + p.desvio * p.desvio, 0);
  return Math.max(1, new DistribucionDemanda(media, varianza).cuantil(0.85) / media);
}

export function crearVerificadorStock(c: ContextoStock): Verificador {
  return {
    verificar(pronosticos) {
      const datos = datosDe(c.recetas);
      const acumulado = new Map<string, number>();
      const primera = new Map<string, PronosticoAVerificar>();
      const disponible = (id: string) => c.existencias.get(id)?.cantidad ?? 0;

      for (const p of pronosticos) {
        for (const { itemMenuId, cantidad } of p.demanda) {
          const receta = c.recetas.get(itemMenuId);
          if (!receta) continue; // plato sin receta: no aporta consumo
          for (const [id, valor] of insumosNecesarios(receta, cantidad)) {
            acumulado.set(id, (acumulado.get(id) ?? 0) + valor);
          }
        }
        for (const [id, total] of acumulado) {
          if (!primera.has(id) && total > disponible(id) + EPSILON) primera.set(id, p);
        }
      }

      const margen = margenSemanal(pronosticos);
      const alertas: AlertaNueva[] = [];
      for (const [id, p] of primera) {
        const existencia = c.existencias.get(id);
        const nombre = existencia?.nombre ?? datos.get(id)?.nombre ?? 'un insumo';
        const unidad = existencia?.unidad ?? datos.get(id)?.unidad ?? '';
        const faltante = Math.ceil(acumulado.get(id)! * margen - disponible(id) - EPSILON);
        alertas.push({
          tipo: 'FALTANTE_STOCK_PREVISTO',
          severidad: diasDesde(c.semanaDesde, p.fecha) < 2 ? 'CRITICA' : 'ADVERTENCIA',
          descripcion: `Con el stock de hoy, no alcanza ${nombre} desde ${servicioLegible(p.fecha, p.franja)}: faltan ${cantidadLegible(faltante, unidad)} para la semana.`,
          pronosticoId: p.id,
          existenciaId: existencia?.existenciaId ?? null,
          fecha: p.fecha,
          franja: p.franja,
          arquetipo: null,
          cantidad: faltante,
        });
      }
      // Alcanza para lo previsto, pero no para una semana con más comensales.
      const ultimo = pronosticos[pronosticos.length - 1];
      if (ultimo && margen > 1) {
        for (const [id, total] of acumulado) {
          if (primera.has(id) || total * margen <= disponible(id) + EPSILON) continue;
          const existencia = c.existencias.get(id);
          const nombre = existencia?.nombre ?? datos.get(id)?.nombre ?? 'un insumo';
          const unidad = existencia?.unidad ?? datos.get(id)?.unidad ?? '';
          const faltante = Math.ceil(total * margen - disponible(id) - EPSILON);
          alertas.push({
            tipo: 'FALTANTE_STOCK_PREVISTO',
            severidad: 'ADVERTENCIA',
            descripcion: `Con el stock de hoy, ${nombre} alcanza justo para la semana: conviene sumar ${cantidadLegible(faltante, unidad)} por si vienen más comensales de los previstos.`,
            pronosticoId: ultimo.id,
            existenciaId: existencia?.existenciaId ?? null,
            fecha: ultimo.fecha,
            franja: ultimo.franja,
            arquetipo: null,
            cantidad: faltante,
          });
        }
      }
      return alertas;
    },
  };
}

export function crearVerificadorMesas(c: ContextoMesas): Verificador {
  return {
    verificar(pronosticos) {
      const alertas: AlertaNueva[] = [];
      for (const p of pronosticos) {
        const capacidad = capacidadDeFranja(
          c.capacidadMesas,
          c.horasPorFranja.get(p.franja.id) ?? 0,
        );
        const reservados = c.reservados.get(`${p.fecha}|${p.franja.id}`) ?? 0;
        const demanda = Math.max(p.cubiertosEstimados, reservados);
        if (demanda <= capacidad) continue;
        const exceso = Math.ceil(demanda - capacidad);
        const momento = conMayuscula(momentoLegible(p.fecha, p.franja));
        // Las reservas tomadas no son una estimación: se dicen como lo que son.
        const descripcion =
          reservados > p.cubiertosEstimados
            ? `${momento} ya hay ${Math.ceil(reservados)} cubiertos reservados y las mesas activas alcanzan para ${capacidad}: ${exceso} quedarían sin lugar.`
            : `${momento} se esperan ${Math.ceil(demanda)} cubiertos y las mesas activas alcanzan para ${capacidad}: ${exceso} quedarían sin lugar.`;
        alertas.push({
          tipo: 'CAPACIDAD_MESAS',
          severidad: 'ADVERTENCIA',
          descripcion,
          pronosticoId: p.id,
          existenciaId: null,
          fecha: p.fecha,
          franja: p.franja,
          arquetipo: null,
          cantidad: exceso,
        });
      }
      return alertas;
    },
  };
}
