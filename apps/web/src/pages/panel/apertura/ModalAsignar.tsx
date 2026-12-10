import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { CandidatosTurno, CodigoPermiso, FranjaRef } from '@pgim/shared';
import { useSesion } from '../../../auth/SesionProvider';
import { useAvisos } from '../../../components/AvisoEmergente';
import { Aviso, Boton, EstadoCarga, Modal, claseBoton } from '../../../components/ui';
import { ApiError, api } from '../../../lib/api';
import { formatoLista } from '../../../lib/formato';
import { useRecurso } from '../../../lib/useRecurso';
import type { useSeleccion } from './GrillaServicios';
import { clave } from './semana';
import {
  avisoDeAsignacion,
  avisoDePublicacion,
  servicioConDia,
  singular,
  textoAsignar,
  textoSinLibres,
  type PersonalVista,
  type ServicioVista,
} from './servicios';

export interface Asignacion {
  fecha: string;
  franja: FranjaRef;
  arquetipo: 'MOZO' | 'COCINERO';
}

const claseOpcion =
  'flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-line-strong bg-surface px-3 py-2 has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-accent/20';

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// Ventana para cubrir un puesto: lista quiénes están libres para el servicio y asigna al elegido.
function ModalAsignar({
  asignacion,
  publicado,
  puedeVerPersonal,
  onAsignado,
  onCerrar,
  onCambio,
}: {
  asignacion: Asignacion;
  // Con el turno ya publicado, la persona lo ve enseguida.
  publicado: boolean;
  puedeVerPersonal: boolean;
  onAsignado(nombre: string): void;
  onCerrar(): void;
  // La semana cambió mientras la ventana estaba abierta: hay que recargarla al cerrar.
  onCambio(): void;
}) {
  const { fecha, franja, arquetipo } = asignacion;
  const consulta = new URLSearchParams({ fecha, franjaId: franja.id, arquetipo });
  const lista = useRecurso<CandidatosTurno>(`/apertura/turnos/libres?${consulta.toString()}`);
  const [elegido, setElegido] = useState<string | null>(null);
  // El error del pedido vive aparte de la lista: recargarla no lo borra.
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Un doble clic no manda dos pedidos, aunque el botón todavía no se haya deshabilitado.
  const enCurso = useRef(false);
  const huboCambio = useRef(false);

  const libres = lista.datos?.libres ?? [];
  // Nadie viene preseleccionado; si el elegido ya no figura en la lista recargada, no queda nadie.
  const seleccionado = libres.find((e) => e.empleadoId === elegido) ?? null;
  const rol = textoAsignar(arquetipo);

  function cerrar() {
    // Con un pedido en vuelo no se cierra: la asignación se resuelve igual y hay que verla.
    if (enCurso.current) return;
    if (huboCambio.current) onCambio();
    onCerrar();
  }

  async function asignar() {
    if (!seleccionado || enCurso.current) return;
    enCurso.current = true;
    setEnviando(true);
    setError(null);
    try {
      await api('/apertura/turnos', {
        method: 'POST',
        body: { empleadoId: seleccionado.empleadoId, fecha, franjaId: franja.id, arquetipo },
      });
      onAsignado(seleccionado.nombre);
      return;
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message);
        // 409 o 404: la lista y la semana quedaron viejas.
        if (e.status === 409 || e.status === 404) {
          huboCambio.current = true;
          lista.recargar();
        }
      } else {
        setError('No se pudo asignar el turno');
      }
    }
    enCurso.current = false;
    setEnviando(false);
  }

  const sinLibres = lista.datos !== null && libres.length === 0;
  const sinNadie = sinLibres
    ? textoSinLibres(arquetipo, lista.datos!.ocupados, lista.datos!.sinHoras)
    : null;
  const cuerpo: ReactNode = sinNadie ? (
    <>
      <p className="mt-3 text-sm text-text">{sinNadie.detalle}</p>
      {puedeVerPersonal && (
        <p className="mt-1.5 text-[13px] leading-5 text-meta">
          {lista.datos!.sinHoras > 0
            ? `Podés subir el tope de horas de alguien o sumar un ${singular(arquetipo)} en Personal.`
            : `Podés sumar un ${singular(arquetipo)} en Personal.`}
        </p>
      )}
      <div className="mt-3">
        <Aviso>{error}</Aviso>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Boton variante="secundario" onClick={cerrar}>
          Cancelar
        </Boton>
        {puedeVerPersonal && (
          <Link to="/panel/personal" className={claseBoton('principal')}>
            Ir a Personal
          </Link>
        )}
      </div>
    </>
  ) : (
    <>
      <div className="mt-3">
        <EstadoCarga
          cargando={lista.datos === null && lista.cargando}
          error={lista.datos === null ? lista.error : null}
          onReintentar={lista.recargar}
        />
      </div>
      {lista.datos && (
        <fieldset className="mt-3 grid gap-2">
          <legend className="sr-only">Quién cubre el puesto</legend>
          {libres.map((e) => (
            <label key={e.empleadoId} className={claseOpcion}>
              <input
                type="radio"
                name="empleado"
                value={e.empleadoId}
                checked={e.empleadoId === seleccionado?.empleadoId}
                onChange={() => setElegido(e.empleadoId)}
                className="mt-0.5 size-4 accent-accent"
              />
              <span className="grid min-w-0 text-sm leading-5">
                <span className="font-semibold text-ink [overflow-wrap:anywhere]">{e.nombre}</span>
                <span className="text-[13px] text-meta">
                  {e.horas.toLocaleString('es-AR')} de {e.horasMax.toLocaleString('es-AR')} horas
                  esa semana
                </span>
                {e.otrosServiciosDelDia.length > 0 && (
                  <span className="text-[13px] text-meta">
                    Ese día trabaja también en {formatoLista(e.otrosServiciosDelDia)}
                  </span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {lista.datos && (
        <p className="mt-3 text-[13px] leading-5 text-meta">{avisoDePublicacion(publicado)}</p>
      )}
      <div className="mt-3">
        <Aviso>{error}</Aviso>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Boton variante="secundario" onClick={cerrar} disabled={enviando}>
          Cancelar
        </Boton>
        <Boton onClick={() => void asignar()} disabled={enviando || !seleccionado}>
          {enviando ? 'Asignando…' : rol}
        </Boton>
      </div>
    </>
  );

  return (
    <Modal
      titulo={sinNadie ? sinNadie.titulo : `Asignar un ${singular(arquetipo)}`}
      onCerrar={cerrar}
      ancho="max-w-md"
    >
      <p className="text-sm text-meta">{mayuscula(servicioConDia(fecha, franja))}</p>
      {cuerpo}
    </Modal>
  );
}

// Estado y piezas para asignar turnos desde una vista: el modal, el botón de cada puesto con
// faltante en el detalle y lo que pasa al terminar (aviso, servicio elegido, foco).
export function useAsignacion({
  sel,
  publicado,
  onRecargar,
}: {
  sel: ReturnType<typeof useSeleccion>;
  publicado: boolean;
  // Vuelve a pedir la semana sin mostrar «cargando».
  onRecargar(): Promise<void>;
}) {
  const { tienePermiso } = useSesion();
  const { avisar } = useAvisos();
  const [asignando, setAsignando] = useState<Asignacion | null>(null);
  const puedeAsignar = tienePermiso('turno.planificar');
  // Los mismos permisos que abren /panel/stock.
  const permisosDeStock: CodigoPermiso[] = ['insumo.ver', 'stock.registrar', 'receta.ver'];
  const puedeVerStock = permisosDeStock.some(tienePermiso);

  async function alAsignar(nombre: string) {
    const a = asignando!;
    const k = clave(a);
    setAsignando(null);
    sel.fijar(k);
    avisar(avisoDeAsignacion(nombre, a.fecha, a.franja));
    await onRecargar();
    // Si mientras tanto se abrió otro diálogo, el foco es suyo.
    if (!document.querySelector('[role="dialog"]')) sel.enfocar(k);
  }

  return {
    puedeAsignar,
    puedeVerStock,
    pedir: setAsignando,
    // Botón junto a cada puesto con faltante, con las mismas reglas que los pendientes.
    accionPersonal: (p: PersonalVista, s: ServicioVista): ReactNode =>
      puedeAsignar && s.estado === 'POR_VENIR' && p.falta > 0 ? (
        <Boton
          variante="tonal"
          className="mt-1"
          onClick={() => setAsignando({ fecha: s.fecha, franja: s.franja, arquetipo: p.arquetipo })}
        >
          {textoAsignar(p.arquetipo)}
        </Boton>
      ) : null,
    modal: asignando && (
      <ModalAsignar
        asignacion={asignando}
        publicado={publicado}
        puedeVerPersonal={tienePermiso('personal.ver')}
        onAsignado={(nombre) => void alAsignar(nombre)}
        onCerrar={() => setAsignando(null)}
        onCambio={() => void onRecargar()}
      />
    ),
  };
}
