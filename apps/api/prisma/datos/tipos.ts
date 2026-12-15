// Tipos de los datos fijos de los restaurantes de la seed de producción.
import type { Barrio, DiaSemana } from '@pgim/shared';
import type { ModeloRaSeed, RecetaSeed, SalonSeed } from '../seed-comun';

export interface CategoriaSeed {
  nombre: string;
  requiereReceta: boolean;
  admiteObservaciones: boolean;
}

export interface PlatoSeed {
  nombre: string;
  categoria: string;
  precio: number;
  descripcion: string;
  // Ruta de la foto dentro de apps/web/public/fotos-deploy.
  foto: string;
  // Diámetro del plato en que se sirve, para escanearlo; las bebidas no llevan.
  diametroCm?: number;
  receta?: RecetaSeed;
  // Insumo que se revende como viene (sin receta).
  reventa?: string;
}

export interface IntermedioSeed {
  nombre: string;
  receta: RecetaSeed;
  // Con stock arranca en el costo teórico de su receta; sin stock se explota en cada pedido.
  llevaStock?: boolean;
}

export interface SucursalSeed {
  nombre: string;
  direccion: string;
  barrio: Barrio;
  // Archivo dentro de apps/web/public/fotos-deploy/sucursales.
  foto: string;
  salon: SalonSeed;
  // Servicios propios de la sucursal; sin esto usa almuerzo y cena. `demandaExtra` suma reservas
  // al día sin quitárselas a los demás servicios: es la fracción de la demanda habitual que lleva.
  franjas?: { nombre: string; horaInicio: string; horaFin: string; demandaExtra?: number }[];
  diasCierre?: DiaSemana[];
}

export interface RestauranteSeed {
  nombre: string;
  cuit: string;
  carpeta: string;
  // Dominio de los mails del personal.
  dominio: string;
  sucursales: [SucursalSeed, SucursalSeed];
  categorias: CategoriaSeed[];
  intermedios: IntermedioSeed[];
  platos: PlatoSeed[];
  modelosRa?: readonly ModeloRaSeed[];
  // La semana en curso con todas sus reservas ya tomadas, como en una operación real con la
  // semana reservada: sin esto, la curva de anticipación deja los próximos días casi vacíos.
  semanaCompleta?: true;
  // Precio de hoy del plato, sobre el de la carta base.
  ajustePrecio: (plato: PlatoSeed) => number;
}
