import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  administraModulo,
  BARRIOS,
  DIAS_SEMANA,
  NOMBRE_DIA_PLURAL,
  nombreBarrio,
  estaVigente,
  hoyArgentina,
  sucursalInputSchema,
  type Barrio,
  type ConflictoReservas,
  type DiaSemana,
  type Menu,
  type Sucursal,
  type SucursalInput,
} from '@pgim/shared';
import { useSesion } from '../../auth/SesionProvider';
import { Lista } from '../../components/Lista';
import {
  Aviso,
  Boton,
  Campo,
  Casilla,
  EncabezadoPagina,
  EstadoCarga,
  Etiqueta,
  Modal,
  claseInput,
} from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { aNumero, formatoDiaYHora, formatoLista } from '../../lib/formato';
import {
  erroresDeServicios,
  hayErroresServicios,
  sinErroresServicios,
} from '../../lib/erroresServicios';
import { useGuardar } from '../../lib/useGuardar';
import { useRecurso } from '../../lib/useRecurso';
import { QrMenuModal } from './QrMenuModal';
import { useConfirmar } from '../../components/Confirmacion';
import {
  ServiciosEditor,
  serviciosAEnviar,
  serviciosIniciales,
} from '../../components/ServiciosEditor';

function servicios(s: Sucursal) {
  return s.franjas.map((f) => `${f.nombre} ${f.horaInicio}–${f.horaFin}`).join(' · ');
}

function horario(s: Sucursal) {
  const rango = s.horarioApertura ? `${s.horarioApertura}–${s.horarioCierre}` : '—';
  if (s.diasCierre.length === 0) return rango;
  const dias = formatoLista(
    DIAS_SEMANA.filter((d) => s.diasCierre.includes(d)).map((d) => NOMBRE_DIA_PLURAL[d]),
  );
  return (
    <span>
      <span className="whitespace-nowrap">{rango}</span>
      <span className="block text-xs text-meta">Cierra los {dias}</span>
    </span>
  );
}

const cantidadPersonas = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;

// Pide confirmar la cancelación de las reservas que el cambio deja afuera.
function pedidoDeConflicto(c: ConflictoReservas) {
  const n = c.reservasAfectadas.length;
  const una = n === 1;
  return {
    mensaje: `Hay ${n} ${una ? 'reserva pendiente que queda fuera' : 'reservas pendientes que quedan fuera'} de los días u horarios nuevos`,
    detalle: una
      ? 'Si guardás, se cancela y se avisa al comensal.'
      : 'Si guardás, se cancelan y se avisa a cada comensal.',
    lista: c.reservasAfectadas.map(
      (r) =>
        `${formatoDiaYHora(r.inicio)} · ${r.comensal} · ${cantidadPersonas(r.cantidadPersonas)}`,
    ),
    accion: una ? 'Guardar y cancelar la reserva' : 'Guardar y cancelar las reservas',
  };
}

function esConflicto(e: unknown): e is ApiError & { cuerpo: ConflictoReservas } {
  return (
    e instanceof ApiError &&
    e.status === 409 &&
    typeof e.cuerpo === 'object' &&
    e.cuerpo !== null &&
    'reservasAfectadas' in e.cuerpo &&
    Array.isArray(e.cuerpo.reservasAfectadas)
  );
}

// CU-13: sucursales, horarios de servicio y menú activo.
export function SucursalesPage() {
  const { sesion, tienePermiso, recargarSesion } = useSesion();
  const navigate = useNavigate();
  const acotada = !administraModulo(sesion?.permisos ?? [], 'sucursal');
  const { datos, cargando, error, recargar } = useRecurso<Sucursal[]>('/sucursales');
  const [editando, setEditando] = useState<Sucursal | 'nueva' | null>(null);
  const [qr, setQr] = useState<Sucursal | null>(null);
  const baja = useGuardar();
  const [aviso, setAviso] = useState<string | null>(null);

  async function guardado(mensaje?: string) {
    setAviso(mensaje ?? null);
    setEditando(null);
    recargar();
    // La sucursal nueva queda asignada a quien la crea, y una baja puede sacar la activa.
    await recargarSesion();
  }

  const confirmar = useConfirmar();

  async function darDeBaja(s: Sucursal) {
    if (
      !(await confirmar({
        mensaje: `¿Dar de baja la sucursal ${s.nombre}?`,
        detalle: 'Deja de recibir reservas. Su historial se conserva.',
        accion: 'Dar de baja',
      }))
    )
      return;
    if (await baja.enviar(`/sucursales/${s.id}`, 'DELETE'))
      await guardado('Se dio de baja la sucursal.');
  }

  return (
    <section>
      <EncabezadoPagina
        titulo="Sucursales"
        descripcion={
          acotada
            ? 'Mostrando las sucursales que tenés asignadas.'
            : 'Locales del restaurante, los días que abren y sus servicios.'
        }
        accion={
          tienePermiso('sucursal.crear') && (
            <Boton onClick={() => setEditando('nueva')}>Nueva sucursal</Boton>
          )
        }
      />
      <EstadoCarga cargando={cargando && !datos} error={error} />
      <div className="mb-3">
        <Aviso>{baja.error}</Aviso>
      </div>
      {aviso && (
        <div className="mb-3">
          <Aviso tono="ok">{aviso}</Aviso>
        </div>
      )}
      {datos && (
        <Lista
          filas={datos}
          clave={(s) => s.id}
          inactiva={(s) => !s.activa}
          columnas={[
            {
              titulo: 'Sucursal',
              valor: (s) => (
                <span>
                  {s.nombre} {!s.activa && <Etiqueta>Dada de baja</Etiqueta>}
                </span>
              ),
            },
            { titulo: 'Dirección', valor: (s) => `${s.direccion}, ${nombreBarrio(s.barrio)}` },
            { titulo: 'Horario', valor: horario, className: 'min-w-44' },
            { titulo: 'Servicios', valor: (s) => servicios(s) || '—' },
            { titulo: 'Tolerancia', valor: (s) => `${s.toleranciaNoShowMin} min` },
            { titulo: 'Menú activo', valor: (s) => s.menuActivo?.nombre ?? '—' },
          ]}
          acciones={(s) => (
            <span className="inline-flex flex-wrap justify-end gap-x-6 gap-y-2">
              <Boton
                variante="secundario"
                onClick={() => navigate(`/panel/sucursales/${s.id}/salon`)}
              >
                Salón
              </Boton>
              {s.activa && (
                <Boton variante="secundario" onClick={() => setQr(s)}>
                  QR del menú
                </Boton>
              )}
              {tienePermiso('sucursal.editar') && (
                <Boton variante="secundario" onClick={() => setEditando(s)}>
                  Editar
                </Boton>
              )}
              {tienePermiso('sucursal.eliminar') && s.activa && (
                <Boton variante="peligro" onClick={() => darDeBaja(s)}>
                  Dar de baja
                </Boton>
              )}
            </span>
          )}
        />
      )}

      {qr && <QrMenuModal sucursal={qr} onCerrar={() => setQr(null)} />}
      {editando && (
        <FormularioSucursal
          sucursal={editando === 'nueva' ? null : editando}
          onCerrar={() => setEditando(null)}
          onGuardado={guardado}
        />
      )}
    </section>
  );
}

function FormularioSucursal({
  sucursal,
  onCerrar,
  onGuardado,
}: {
  sucursal: Sucursal | null;
  onCerrar(): void;
  onGuardado(mensaje: string): void;
}) {
  const [nombre, setNombre] = useState(sucursal?.nombre ?? '');
  const [direccion, setDireccion] = useState(sucursal?.direccion ?? '');
  const [barrio, setBarrio] = useState<Barrio | ''>(sucursal?.barrio ?? '');
  const [tolerancia, setTolerancia] = useState(String(sucursal?.toleranciaNoShowMin ?? 15));
  const [activa, setActiva] = useState(sucursal?.activa ?? true);
  const [menuActivoId, setMenuActivoId] = useState(sucursal?.menuActivo?.id ?? '');
  // Sin menu.ver no se pueden listar los menús: el menú activo queda como está.
  const { tienePermiso } = useSesion();
  const puedeElegirMenu = tienePermiso('menu.ver');
  const menus = useRecurso<Menu[]>(puedeElegirMenu ? '/menus' : null);
  const hoy = hoyArgentina();
  const [serviciosEditables, setServicios] = useState(() => serviciosIniciales(sucursal?.franjas));
  const [diasCierre, setDiasCierre] = useState<DiaSemana[]>(sucursal?.diasCierre ?? []);
  const [erroresServicios, setErroresServicios] = useState(sinErroresServicios);
  const [enviando, setEnviando] = useState(false);
  // Con el diálogo de confirmación abierto no se está guardando nada todavía.
  const [esperandoDecision, setEsperandoDecision] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmar = useConfirmar();

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const datos: SucursalInput = {
      nombre,
      direccion,
      barrio: barrio as Barrio,
      toleranciaNoShowMin: aNumero(tolerancia),
      franjas: serviciosAEnviar(serviciosEditables),
      diasCierre,
      ...(puedeElegirMenu && { menuActivoId: menuActivoId || null }),
      ...(sucursal && { activa }),
    };
    // Las reglas de los servicios son las de shared, las mismas que aplica la API.
    const validacion = sucursalInputSchema.safeParse(datos);
    const claves = serviciosEditables.map((x) => x.clave);
    const delServicio = erroresDeServicios(
      validacion.success ? [] : validacion.error.issues,
      [],
      claves,
    );
    setErroresServicios(delServicio);
    if (!validacion.success) {
      if (!hayErroresServicios(delServicio)) setError(validacion.error.issues[0]?.message ?? null);
      return;
    }
    setEnviando(true);
    try {
      const canceladas = await guardar(datos);
      if (canceladas !== null) {
        onGuardado(
          canceladas === 0
            ? 'Se guardó la sucursal.'
            : `Se guardó la sucursal y se ${canceladas === 1 ? 'canceló 1 reserva' : `cancelaron ${canceladas} reservas`}.`,
        );
      }
    } catch (err) {
      if (!(err instanceof ApiError)) setError('No se pudo guardar');
      else if (err.status === 400) {
        const delServidor = erroresDeServicios(err.detalles, [], claves);
        setErroresServicios(delServidor);
        setError(hayErroresServicios(delServidor) ? null : err.message);
      } else setError(err.message);
    } finally {
      setEnviando(false);
      setEsperandoDecision(false);
    }
  }

  // Si el cambio deja reservas afuera, la API responde 409 con la lista: se
  // reenvía lo mismo con cancelarReservas cuando el gerente confirma.
  // Devuelve la cantidad de reservas canceladas, o null si el gerente se volvió atrás.
  async function guardar(datos: SucursalInput): Promise<number | null> {
    const ruta = sucursal ? `/sucursales/${sucursal.id}` : '/sucursales';
    try {
      await api(ruta, { method: sucursal ? 'PUT' : 'POST', body: datos });
      return 0;
    } catch (err) {
      if (!esConflicto(err)) throw err;
      setEsperandoDecision(true);
      const acepto = await confirmar(pedidoDeConflicto(err.cuerpo));
      setEsperandoDecision(false);
      if (!acepto) return null;
      await api(ruta, {
        method: sucursal ? 'PUT' : 'POST',
        body: { ...datos, cancelarReservas: true },
      });
      return err.cuerpo.reservasAfectadas.length;
    }
  }

  return (
    <Modal titulo={sucursal ? `Editar ${sucursal.nombre}` : 'Nueva sucursal'} onCerrar={onCerrar}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Campo etiqueta="Nombre">
          <input
            required
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className={claseInput}
          />
        </Campo>
        <Campo etiqueta="Dirección">
          <input
            required
            value={direccion}
            onChange={(e) => setDireccion(e.target.value)}
            className={claseInput}
          />
        </Campo>
        <Campo etiqueta="Barrio">
          <select
            required
            value={barrio}
            onChange={(e) => setBarrio(e.target.value as Barrio)}
            className={claseInput}
          >
            <option value="" disabled>
              Elegí un barrio
            </option>
            {BARRIOS.map((b) => (
              <option key={b.valor} value={b.valor}>
                {b.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Tolerancia para inasistencias (minutos)">
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={240}
            required
            value={tolerancia}
            onChange={(e) => setTolerancia(e.target.value)}
            className={claseInput}
          />
        </Campo>

        <ServiciosEditor
          servicios={serviciosEditables}
          onChange={setServicios}
          diasCierre={diasCierre}
          onChangeDiasCierre={setDiasCierre}
          errores={erroresServicios}
        />

        <Campo
          etiqueta="Menú activo"
          ayuda="Es el que ven los clientes; fuera de su vigencia deja de mostrarse"
        >
          {puedeElegirMenu ? (
            <select
              value={menuActivoId}
              onChange={(e) => setMenuActivoId(e.target.value)}
              className={claseInput}
            >
              <option value="">Sin menú</option>
              {menus.datos?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre}
                  {!estaVigente(m, hoy) && ' (fuera de vigencia)'}
                </option>
              ))}
            </select>
          ) : (
            <p className="py-2 text-sm text-text">{sucursal?.menuActivo?.nombre ?? '—'}</p>
          )}
        </Campo>

        {sucursal && <Casilla etiqueta="Sucursal activa" checked={activa} onChange={setActiva} />}

        <Aviso>{error}</Aviso>
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando && !esperandoDecision}>
            {enviando && !esperandoDecision ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
