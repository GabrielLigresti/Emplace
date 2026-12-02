import { ArrowDown, ArrowUp, Plus, Trash2, TriangleAlert } from 'lucide-react';
import {
  DIAS_SEMANA,
  MAX_FRANJAS,
  NOMBRE_DIA,
  NOMBRE_DIA_PLURAL,
  type DiaSemana,
  type FranjaServicio,
  type FranjaServicioInput,
  primerHuecoLibre,
} from '@pgim/shared';
import type { CampoServicio, ErroresServicios } from '../lib/erroresServicios';
import { formatoLista } from '../lib/formato';
import { Boton, Casilla, claseInput } from './ui';

// Un servicio en edición; `clave` identifica la fila mientras se reordena y no viaja a la API.
export interface ServicioEditable {
  clave: string;
  id?: string;
  nombre: string;
  horaInicio: string;
  horaFin: string;
}

let contador = 0;
const nuevaClave = () => `servicio-${++contador}`;

const SERVICIOS_POR_DEFECTO: Omit<FranjaServicio, 'orden' | 'id'>[] = [
  { nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '16:00' },
  { nombre: 'Cena', horaInicio: '20:00', horaFin: '00:00' },
];

// Una sucursal nueva arranca con Almuerzo y Cena; una existente, con sus servicios.
export function serviciosIniciales(franjas?: FranjaServicio[]): ServicioEditable[] {
  const base: (Omit<FranjaServicio, 'orden' | 'id'> & { id?: string })[] =
    franjas ?? SERVICIOS_POR_DEFECTO;
  return base.map(({ id, nombre, horaInicio, horaFin }) => ({
    clave: nuevaClave(),
    id,
    nombre,
    horaInicio,
    horaFin,
  }));
}

// El orden de la lista es el orden en que se guardan.
export function serviciosAEnviar(servicios: ServicioEditable[]): FranjaServicioInput[] {
  return servicios.map(({ id, nombre, horaInicio, horaFin }) => ({
    ...(id && { id }),
    nombre,
    horaInicio,
    horaFin,
  }));
}

function MensajeError({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p id={id} className="flex items-center gap-1 text-xs text-bad">
      <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
      {children}
    </p>
  );
}

// Editor de los servicios de la sucursal: nombre, desde y hasta, con orden y días de cierre.
export function ServiciosEditor({
  servicios,
  onChange,
  diasCierre,
  onChangeDiasCierre,
  errores,
}: {
  servicios: ServicioEditable[];
  onChange(servicios: ServicioEditable[]): void;
  diasCierre: DiaSemana[];
  onChangeDiasCierre(dias: DiaSemana[]): void;
  errores: ErroresServicios;
}) {
  function cambiar(clave: string, cambios: Partial<ServicioEditable>) {
    onChange(servicios.map((s) => (s.clave === clave ? { ...s, ...cambios } : s)));
  }

  function mover(indice: number, delta: -1 | 1) {
    const copia = [...servicios];
    const [servicio] = copia.splice(indice, 1);
    copia.splice(indice + delta, 0, servicio!);
    onChange(copia);
  }

  function alternarDia(dia: DiaSemana, cierra: boolean) {
    // Siempre en el orden de la semana, sea cual sea el orden en que se marcaron.
    const nuevos = cierra ? [...diasCierre, dia] : diasCierre.filter((d) => d !== dia);
    onChangeDiasCierre(DIAS_SEMANA.filter((d) => nuevos.includes(d)));
  }

  function agregar() {
    onChange([...servicios, { clave: nuevaClave(), nombre: '', ...primerHuecoLibre(servicios) }]);
  }

  const llegoAlMaximo = servicios.length >= MAX_FRANJAS;
  const cierra = DIAS_SEMANA.filter((d) => diasCierre.includes(d));

  return (
    <div className="space-y-5">
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-text">Servicios</legend>
        <ul className="space-y-3">
          {servicios.map((s, i) => {
            const nombre = s.nombre.trim() || `servicio ${i + 1}`;
            const fila = errores.filas[s.clave] ?? {};
            const campo = (cual: CampoServicio) => ({
              'aria-invalid': fila[cual] ? true : undefined,
              'aria-describedby': fila[cual] ? `${s.clave}-${cual}-error` : undefined,
            });
            return (
              <li key={s.clave} className="space-y-1.5">
                <div className="grid grid-cols-[1fr_1fr] gap-2 sm:grid-cols-[1fr_7rem_7rem_auto]">
                  <input
                    aria-label={`Nombre del servicio ${i + 1}`}
                    placeholder="Nombre"
                    maxLength={40}
                    value={s.nombre}
                    onChange={(e) => cambiar(s.clave, { nombre: e.target.value })}
                    className={`${claseInput} col-span-2 sm:col-span-1`}
                    {...campo('nombre')}
                  />
                  <input
                    type="time"
                    aria-label={`Hora de inicio de ${nombre}`}
                    value={s.horaInicio}
                    onChange={(e) => cambiar(s.clave, { horaInicio: e.target.value })}
                    className={claseInput}
                    {...campo('horaInicio')}
                  />
                  <input
                    type="time"
                    aria-label={`Hora de fin de ${nombre}`}
                    value={s.horaFin}
                    onChange={(e) => cambiar(s.clave, { horaFin: e.target.value })}
                    className={claseInput}
                    {...campo('horaFin')}
                  />
                  <span className="col-span-2 flex justify-end sm:col-span-1">
                    <Boton
                      variante="fantasma"
                      aria-label={`Subir ${nombre}`}
                      disabled={i === 0}
                      onClick={() => mover(i, -1)}
                    >
                      <ArrowUp aria-hidden className="size-4" />
                    </Boton>
                    <Boton
                      variante="fantasma"
                      aria-label={`Bajar ${nombre}`}
                      disabled={i === servicios.length - 1}
                      onClick={() => mover(i, 1)}
                    >
                      <ArrowDown aria-hidden className="size-4" />
                    </Boton>
                    <Boton
                      variante="peligroFantasma"
                      aria-label={`Quitar ${nombre}`}
                      onClick={() => onChange(servicios.filter((x) => x.clave !== s.clave))}
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </Boton>
                  </span>
                </div>
                <MensajeError id={`${s.clave}-nombre-error`}>{fila.nombre}</MensajeError>
                <MensajeError id={`${s.clave}-horaInicio-error`}>{fila.horaInicio}</MensajeError>
                <MensajeError id={`${s.clave}-horaFin-error`}>{fila.horaFin}</MensajeError>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-meta">
          {llegoAlMaximo
            ? `Llegaste al máximo de ${MAX_FRANJAS} servicios.`
            : `Hasta ${MAX_FRANJAS} servicios.`}{' '}
          00:00 como hora de fin es medianoche. Las reservas se toman dentro de estos horarios.
        </p>
        <MensajeError id="servicios-error">{errores.general}</MensajeError>
        <Boton variante="secundario" disabled={llegoAlMaximo} onClick={agregar}>
          <Plus aria-hidden className="size-4" />
          Agregar servicio
        </Boton>
      </fieldset>

      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-text">¿Qué días no abre?</legend>
        <div className="flex flex-wrap gap-x-5">
          {DIAS_SEMANA.map((dia) => (
            <Casilla
              key={dia}
              etiqueta={NOMBRE_DIA[dia].replace(/^./, (c) => c.toUpperCase())}
              checked={diasCierre.includes(dia)}
              onChange={(cierra) => alternarDia(dia, cierra)}
            />
          ))}
        </div>
        <p className="text-xs text-meta">
          {cierra.length === 0
            ? 'Abre todos los días.'
            : cierra.length === DIAS_SEMANA.length
              ? 'No abre ningún día.'
              : `No abre los ${formatoLista(cierra.map((d) => NOMBRE_DIA_PLURAL[d]))}.`}
        </p>
        <MensajeError id="dias-cierre-error">{errores.diasCierre}</MensajeError>
      </fieldset>
    </div>
  );
}
