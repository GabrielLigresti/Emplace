import type { Barrio } from './barrios';
import type { Referencia } from './comun';
import type { ModeloRa } from './menu';
import type { DiaSemana } from './sucursal';

// Lo que ve el comensal: sucursales para elegir y el menú activo de una sucursal.

export interface SucursalComensal {
  id: string;
  nombre: string;
  direccion: string;
  barrio: Barrio;
}

export interface RestauranteComensal extends Referencia {
  sucursales: (SucursalComensal & { fotoUrl: string | null })[];
}

export interface PlatoMenu {
  id: string;
  nombre: string;
  descripcion: string | null;
  precio: number;
  fotoUrl: string | null;
  categoria: Referencia;
  // false: el comensal no puede agregarle una aclaración.
  admiteObservaciones: boolean;
  modeloRa: ModeloRa | null;
  // false si a algún insumo no le alcanza para una porción en esta sucursal.
  hayStock: boolean;
  // Minutos promedio de espera según los pedidos recientes de la sucursal;
  // null si todavía no hay pedidos suficientes.
  tiempoPromedioMin: number | null;
}

export interface CategoriaMenu extends Referencia {
  platos: PlatoMenu[];
}

export interface MenuSucursal {
  sucursal: SucursalComensal & { restaurante: Referencia; diasCierre: DiaSemana[] };
  // null si la sucursal no tiene menú activo o está fuera de vigencia.
  menu: { nombre: string; descripcion: string | null; categorias: CategoriaMenu[] } | null;
}

export interface DetallePlato {
  sucursal: MenuSucursal['sucursal'];
  plato: PlatoMenu;
}
