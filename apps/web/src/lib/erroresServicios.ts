// Mapea los issues de zod de la sucursal (ruta franjas.N.campo, diasCierre) a los
// campos del editor de servicios. Las reglas y los mensajes son los de shared.

export type CampoServicio = 'nombre' | 'horaInicio' | 'horaFin';

export interface ErroresServicios {
  // Error de la lista entera (por ejemplo, "Cargá al menos un servicio").
  general?: string;
  filas: Record<number, Partial<Record<CampoServicio, string>>>;
  diasCierre?: string;
}

export const sinErroresServicios: ErroresServicios = { filas: {} };

export const hayErroresServicios = (e: ErroresServicios) =>
  Boolean(e.general || e.diasCierre || Object.keys(e.filas).length);

// `prefijo` es la ruta que antecede a los campos de la sucursal (['sucursal'] en el registro).
export function erroresDeServicios(detalles: unknown, prefijo: string[] = []): ErroresServicios {
  const errores: ErroresServicios = { filas: {} };
  if (!Array.isArray(detalles)) return errores;
  for (const d of detalles) {
    if (!d || typeof d !== 'object' || !('path' in d) || !('message' in d)) continue;
    if (!Array.isArray(d.path) || typeof d.message !== 'string') continue;
    const ruta = d.path.map(String);
    if (prefijo.some((p, i) => ruta[i] !== p)) continue;
    const [raiz, indice, campo] = ruta.slice(prefijo.length);
    if (raiz === 'diasCierre') {
      errores.diasCierre ??= d.message;
    } else if (raiz === 'franjas') {
      if (indice === undefined) {
        errores.general ??= d.message;
        continue;
      }
      const fila = Number(indice);
      // Un servicio repetido (id) se muestra en el nombre: no tiene campo propio.
      const donde: CampoServicio = campo === 'horaInicio' || campo === 'horaFin' ? campo : 'nombre';
      (errores.filas[fila] ??= {})[donde] ??= d.message;
    }
  }
  return errores;
}

// Los issues de servicios y de días de cierre no son de un campo suelto del formulario.
export const esRutaDeServicios = (ruta: string[]) =>
  ruta[1] === 'franjas' || ruta[1] === 'diasCierre';
