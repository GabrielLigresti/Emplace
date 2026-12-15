// Entrada y salida de la operativa de la seed de producción.
import type { DiaSemana } from '@pgim/shared';
import type { HorarioServicioDatos } from '../domain/pronostico/pronostico';
import type { Prisma } from '../generated/prisma/client';
import type { Escalon } from './precios';

export interface EstructuraSucursal {
  id: string;
  restaurante: string;
  // La primera sucursal de cada restaurante (salón grande).
  grande: boolean;
  mesas: { id: string; numero: number; capacidad: number }[];
  // Horas "HH:MM"; una franja que termina a las 00:00 llega hasta las 24.
  horarios: HorarioServicioDatos[];
  // Servicios que suman demanda propia (id de la franja → fracción de la demanda habitual del día),
  // sin quitársela a la cena ni a los demás.
  demandaExtra?: Record<string, number>;
  // Días de la semana en que la sucursal no abre: sin reservas, pedidos ni turnos.
  diasCierre?: DiaSemana[];
  platos: {
    id: string;
    categoria: string;
    precioHoy: number;
    admiteObservaciones: boolean;
    // Peso relativo: los platos con más peso se piden más.
    popularidad: number;
  }[];
  escalones: Escalon[];
  empleadosCocina: string[];
}

export interface Filas {
  reserva: Prisma.ReservaCreateManyInput[];
  cuenta: Prisma.CuentaMesaCreateManyInput[];
  pedido: Prisma.PedidoCreateManyInput[];
  linea: Prisma.LineaPedidoCreateManyInput[];
  pago: Prisma.PagoCreateManyInput[];
  comprobante: Prisma.ComprobanteCreateManyInput[];
  alerta: Prisma.AlertaCreateManyInput[];
}

export interface CuentaCerrada {
  cuentaMesaId: string;
  reservaId: string;
  comensalId: string;
  restaurante: string;
  sucursalId: string;
  cerradaEn: Date;
  // Cuándo se aprobó el pago (siempre antes de cerradaEn).
  pagoEn: Date;
  total: number;
  pagoAprobadoId: string;
  // Solo los pedidos que no se cancelaron: son los que consumen stock.
  lineasEntregadas: { id: string; itemMenuId: string; cantidad: number; fecha: Date }[];
}
