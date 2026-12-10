import { useState, type FormEvent } from 'react';
import { Check, RefreshCw, Settings2, TrendingUp } from 'lucide-react';
import {
  ETIQUETA_METODO_PRONOSTICO,
  configuracionAperturaSchema,
  type AsistenteApertura,
  type ConfiguracionApertura,
  type PlanificacionSemana,
  type PronosticoFranja,
  abreEl,
} from '@pgim/shared';
import { useSesion } from '../../auth/SesionProvider';
import {
  Aviso,
  Boton,
  Campo,
  Estado,
  EncabezadoPagina,
  EstadoCarga,
  Kpi,
  Modal,
  Panel,
  Vacio,
  claseInput,
  propsDecimal,
} from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { aNumero, formatoPesosEnteros, sumarDias } from '../../lib/formato';
import { useGuardar } from '../../lib/useGuardar';
import { useRecurso } from '../../lib/useRecurso';
import { AlertasSemana } from './apertura/AlertasSemana';
import { GrillaTurnos, cantidadFaltantes } from './apertura/GrillaTurnos';
import { CeldaCerrada } from './apertura/CeldaCerrada';
import { clave, diaCorto, diaLargo, diaMinuscula } from './apertura/semana';

const cubiertos = (n: number) => `${n} ${n === 1 ? 'cubierto' : 'cubiertos'}`;
const porciones = (n: number) => `${n} ${n === 1 ? 'porción' : 'porciones'}`;

// Pronóstico de la semana siguiente de la sucursal de trabajo (CU-09).
export function AperturaPage() {
  const recurso = useRecurso<AsistenteApertura>('/apertura/pronostico');
  const [configurando, setConfigurando] = useState(false);
  const [regenerando, setRegenerando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const { sesion } = useSesion();
  const puedePlanificar = sesion?.permisos.includes('turno.planificar') ?? false;
  const [aviso, setAviso] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState<AsistenteApertura | null>(null);
  const asistente = nuevo ?? recurso.datos;

  const fin = asistente ? sumarDias(asistente.semanaDesde, 6) : null;
  const plan = asistente?.planificacion ?? null;
  // Con la semana confirmada la pantalla queda en modo lectura.
  const editable = puedePlanificar && plan?.estado !== 'CONFIRMADA';
  const confirmada = plan?.estado === 'CONFIRMADA';

  // Otra sesión confirmó o regeneró la semana (409) o la planificación ya no
  // existe (404): se cierra el modal y se recarga lo vigente.
  async function alCambiarLaSemana() {
    setConfirmando(false);
    setRegenerando(false);
    try {
      setNuevo(await api<AsistenteApertura>('/apertura/pronostico'));
    } catch {
      recurso.recargar();
    }
    setAviso('La semana cambió. Revisala antes de confirmar.');
  }

  return (
    <section className={editable && plan ? 'pb-24 md:pb-0' : undefined}>
      <EncabezadoPagina
        titulo="Asistente de apertura"
        descripcion={
          asistente && fin
            ? `Semana del ${diaMinuscula(asistente.semanaDesde)} al ${diaMinuscula(fin)}`
            : 'Pronóstico de la semana siguiente'
        }
        accion={
          <div className="flex flex-wrap items-center gap-2">
            {plan && <Estado entidad="planificacion" valor={plan.estado} />}
            <Boton variante="secundario" onClick={() => setConfigurando(true)}>
              <Settings2 aria-hidden className="size-4" />
              Configuración
            </Boton>
            {editable && (
              <Boton variante="secundario" onClick={() => setRegenerando(true)}>
                <RefreshCw aria-hidden className="size-4" />
                Regenerar
              </Boton>
            )}
            {editable && plan && (
              <Boton className="max-md:hidden" onClick={() => setConfirmando(true)}>
                <Check aria-hidden className="size-4" />
                Confirmar turnos
              </Boton>
            )}
          </div>
        }
      />
      <EstadoCarga
        cargando={recurso.cargando && !asistente}
        error={asistente ? null : recurso.error}
      />
      {aviso && (
        <div className="mb-3">
          <Aviso tono="ok">{aviso}</Aviso>
        </div>
      )}
      {asistente && <Pronostico asistente={asistente} />}
      {editable && plan && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-3 md:hidden">
          <Boton densidad="comensal" className="w-full" onClick={() => setConfirmando(true)}>
            <Check aria-hidden className="size-4" />
            Confirmar turnos
          </Boton>
        </div>
      )}

      {confirmando && plan && (
        <ModalConfirmar
          plan={plan}
          onCerrar={() => setConfirmando(false)}
          onCambio={() => void alCambiarLaSemana()}
          onConfirmada={(datos) => {
            setNuevo(datos);
            setAviso('Turnos confirmados.');
            setConfirmando(false);
          }}
        />
      )}

      {regenerando && (
        <ModalRegenerar
          onCerrar={() => setRegenerando(false)}
          onCambio={() => void alCambiarLaSemana()}
          onRegenerado={(datos) => {
            setNuevo(datos);
            setAviso(null);
            setRegenerando(false);
          }}
        />
      )}
      {configurando && (
        <ModalConfiguracion
          confirmada={confirmada}
          onCerrar={() => setConfigurando(false)}
          onGuardado={() => {
            setConfigurando(false);
            // Los coeficientes (mozos, cocineros) no entran en el pronóstico: alcanza con
            // avisar que se guardaron, y valen para la próxima planificación.
            setAviso('Configuración guardada.');
          }}
        />
      )}
    </section>
  );
}

function Pronostico({ asistente }: { asistente: AsistenteApertura }) {
  const { pronosticos, semanaDesde, planificacion, franjas, diasCierre } = asistente;
  const [elegida, setElegida] = useState<string | null>(null);

  if (franjas.length === 0) {
    return (
      <Vacio
        icono={TrendingUp}
        titulo="La sucursal no tiene servicios activos."
        texto="Configurá los servicios de la sucursal para poder pronosticar la semana."
      />
    );
  }

  if (pronosticos.length === 0) {
    return (
      <Vacio
        icono={TrendingUp}
        titulo="Todavía no hay pronóstico guardado."
        texto="Tocá Regenerar para calcular la semana."
      />
    );
  }

  const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(semanaDesde, i));
  const porClave = new Map(pronosticos.map((p) => [clave(p), p]));

  const mayor = pronosticos.reduce((a, b) => (b.cubiertosEstimados > a.cubiertosEstimados ? b : a));
  const seleccionada = (elegida && porClave.get(elegida)) || mayor;

  const totalCubiertos = pronosticos.reduce((s, p) => s + p.cubiertosEstimados, 0);
  const totalIngreso = pronosticos.reduce((s, p) => s + p.ingresoEstimado, 0);
  const porDia = fechas.map((f) => ({
    fecha: f,
    total: pronosticos.filter((p) => p.fecha === f).reduce((s, p) => s + p.cubiertosEstimados, 0),
  }));
  const diaMayor = porDia.reduce((a, b) => (b.total > a.total ? b : a));

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Cubiertos estimados" valor={totalCubiertos} detalle="En la semana" />
        <Kpi
          etiqueta="Ingreso estimado"
          valor={formatoPesosEnteros(totalIngreso)}
          detalle="En la semana"
        />
        <Kpi
          etiqueta="Día de más demanda"
          valor={diaLargo(diaMayor.fecha)}
          detalle={cubiertos(diaMayor.total)}
        />
      </div>

      {planificacion && <AlertasSemana planificacion={planificacion} />}

      <div className="grid gap-4">
        <div className="min-w-0">
          <Panel titulo="Demanda de la semana">
            <div className="hidden md:block">
              <table className="w-full table-fixed border-separate border-spacing-1 text-left">
                <thead>
                  <tr>
                    <th scope="col" className="w-24" />
                    {fechas.map((f) => (
                      <th key={f} scope="col" className="px-1 pb-1 text-xs font-medium text-meta">
                        {diaCorto(f)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {franjas.map((franja) => (
                    <tr key={franja.id}>
                      <th scope="row" className="pr-2 text-sm font-medium text-ink">
                        {franja.nombre}
                      </th>
                      {fechas.map((f) => {
                        const p = porClave.get(clave({ fecha: f, franja }));
                        return (
                          <td key={f} className="align-top">
                            {!abreEl(diasCierre, f) ? (
                              <CeldaCerrada />
                            ) : p ? (
                              <Celda
                                p={p}
                                activa={clave(p) === clave(seleccionada)}
                                onElegir={() => setElegida(clave(p))}
                              />
                            ) : null}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="grid gap-3 md:hidden">
              {fechas.map((f) => (
                <li key={f} className="rounded-panel border border-line p-2">
                  <h3 className="px-1 pb-1 text-sm font-semibold text-ink">{diaLargo(f)}</h3>
                  {!abreEl(diasCierre, f) && <CeldaCerrada />}
                  <div className="grid gap-1">
                    {franjas.map((franja) => {
                      const p = porClave.get(clave({ fecha: f, franja }));
                      if (!p) return null;
                      return (
                        <Celda
                          key={franja.id}
                          fila
                          p={p}
                          activa={clave(p) === clave(seleccionada)}
                          onElegir={() => setElegida(clave(p))}
                        />
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>

            <ul className="mt-4 grid gap-2 border-t border-line pt-3">
              {franjas.map((franja) => {
                const p = pronosticos.find((x) => x.franja.id === franja.id);
                if (!p) return null;
                return (
                  <li key={franja.id} className="grid gap-0.5 text-sm">
                    <span className="font-medium text-ink">{franja.nombre}</span>
                    <span className="text-meta">{ETIQUETA_METODO_PRONOSTICO[p.metodo]}</span>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </div>

        <Detalle p={seleccionada} />
      </div>

      {planificacion && (
        <GrillaTurnos
          plan={planificacion}
          fechas={fechas}
          franjas={franjas}
          diasCierre={diasCierre}
        />
      )}
    </div>
  );
}

function Celda({
  p,
  activa,
  fila = false,
  onElegir,
}: {
  p: PronosticoFranja;
  activa: boolean;
  // En el celular, cada franja es una fila baja; en la grilla, una celda.
  fila?: boolean;
  onElegir(): void;
}) {
  const color = activa
    ? 'border-accent bg-accent-soft'
    : 'border-transparent bg-surface hover:bg-panel';
  const etiqueta = `${diaLargo(p.fecha)}, ${p.franja.nombre}: ${cubiertos(p.cubiertosEstimados)}`;
  if (fila) {
    return (
      <button
        type="button"
        onClick={onElegir}
        aria-pressed={activa}
        aria-label={etiqueta}
        className={`grid min-h-11 w-full grid-cols-[5.5rem_1fr_auto] items-center gap-2 rounded-control border-2 px-2 py-1 text-left ${color}`}
      >
        <span className="text-sm font-medium text-ink">{p.franja.nombre}</span>
        <span className="text-[20px] font-semibold text-ink tabular-nums">
          {p.cubiertosEstimados}
        </span>
        <span className="grid text-right text-xs leading-4 text-meta tabular-nums">
          <span>
            entre {p.limiteInferior} y {p.limiteSuperior}
          </span>
          <span>{formatoPesosEnteros(p.ingresoEstimado)}</span>
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onElegir}
      aria-pressed={activa}
      aria-label={etiqueta}
      className={`grid w-full min-w-0 gap-0.5 rounded-control border-2 px-2 py-2 text-left ${color}`}
    >
      <span className="text-[22px] font-semibold leading-7 text-ink tabular-nums">
        {p.cubiertosEstimados}
      </span>
      <span className="text-xs text-meta">
        entre {p.limiteInferior} y {p.limiteSuperior}
      </span>
      <span className="text-sm text-text tabular-nums">
        {formatoPesosEnteros(p.ingresoEstimado)}
      </span>
    </button>
  );
}

function Detalle({ p }: { p: PronosticoFranja }) {
  const platos = [...p.demanda].sort((a, b) => b.cantidad - a.cantidad);
  const maxima = platos[0]?.cantidad ?? 0;
  return (
    <Panel titulo={`${diaLargo(p.fecha)} · ${p.franja.nombre}`} className="min-w-0 content-start">
      <p className="text-sm text-text">
        <span className="font-semibold text-ink tabular-nums">
          {cubiertos(p.cubiertosEstimados)}
        </span>{' '}
        <span className="text-meta">
          (entre {p.limiteInferior} y {p.limiteSuperior})
        </span>
      </p>
      <div className="mt-3">
        {platos.length === 0 ? (
          <Vacio icono={TrendingUp} titulo="Sin platos estimados para este servicio" />
        ) : (
          <ul className="grid gap-x-8 gap-y-3 md:grid-cols-2">
            {platos.map((d) => (
              <li key={d.itemMenuId} className="grid gap-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 text-ink [overflow-wrap:anywhere]">{d.nombre}</span>
                  <span className="shrink-0 text-meta tabular-nums">{porciones(d.cantidad)}</span>
                </div>
                <div aria-hidden className="h-1.5 rounded-full bg-panel">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${maxima > 0 ? (d.cantidad / maxima) * 100 : 0}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function ModalRegenerar({
  onCerrar,
  onCambio,
  onRegenerado,
}: {
  onCerrar(): void;
  onCambio(): void;
  onRegenerado(datos: AsistenteApertura): void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmar() {
    setEnviando(true);
    setError(null);
    try {
      onRegenerado(
        await api<AsistenteApertura>('/apertura/pronostico/regenerar', { method: 'POST' }),
      );
    } catch (e) {
      // 409: otra sesión ya confirmó la semana, que ya no se puede regenerar.
      if (e instanceof ApiError && e.status === 409) onCambio();
      else setError(e instanceof ApiError ? e.message : 'No se pudo regenerar');
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="¿Regenerar la semana?" onCerrar={onCerrar} ancho="max-w-md">
      <p className="text-sm text-text">
        Se vuelve a calcular el pronóstico con las reservas y la configuración actuales, y se
        rehacen los turnos y las alertas de la semana. Lo que había quedado guardado se reemplaza.
      </p>
      <div className="mt-3">
        <Aviso>{error}</Aviso>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
          Cancelar
        </Boton>
        <Boton onClick={() => void confirmar()} disabled={enviando}>
          {enviando ? 'Regenerando…' : 'Regenerar'}
        </Boton>
      </div>
    </Modal>
  );
}

function ModalConfirmar({
  plan,
  onCerrar,
  onCambio,
  onConfirmada,
}: {
  plan: PlanificacionSemana;
  onCerrar(): void;
  onCambio(): void;
  onConfirmada(datos: AsistenteApertura): void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const faltan = cantidadFaltantes(plan);

  async function confirmar() {
    setEnviando(true);
    setError(null);
    try {
      await api(`/apertura/planificacion/${plan.id}/confirmar`, { method: 'POST' });
    } catch (e) {
      // 404: otra sesión regeneró la semana y esta planificación ya no existe;
      // 409: otra sesión la confirmó. En los dos casos hay que revisar lo vigente.
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) {
        onCambio();
      } else {
        setError(e instanceof ApiError ? e.message : 'No se pudo confirmar');
        setEnviando(false);
      }
      return;
    }
    try {
      onConfirmada(await api<AsistenteApertura>('/apertura/pronostico'));
    } catch {
      onCerrar();
    }
    setEnviando(false);
  }

  return (
    <Modal titulo="¿Confirmar los turnos?" onCerrar={onCerrar} ancho="max-w-md">
      <p className="text-sm text-text">
        Los empleados asignados van a ver sus turnos de la semana. Después de confirmar no se pueden
        regenerar.
      </p>
      {faltan > 0 && (
        <p className="mt-2 text-sm font-semibold text-warn">
          Todavía falta cubrir {faltan} {faltan === 1 ? 'puesto' : 'puestos'}.
        </p>
      )}
      <div className="mt-3">
        <Aviso>{error}</Aviso>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
          Cancelar
        </Boton>
        <Boton onClick={() => void confirmar()} disabled={enviando}>
          {enviando ? 'Confirmando…' : 'Confirmar turnos'}
        </Boton>
      </div>
    </Modal>
  );
}

type CampoConfiguracion = keyof ConfiguracionApertura;

function ModalConfiguracion({
  confirmada,
  onCerrar,
  onGuardado,
}: {
  confirmada: boolean;
  onCerrar(): void;
  onGuardado(): void;
}) {
  const config = useRecurso<ConfiguracionApertura>('/apertura/configuracion');
  return (
    <Modal titulo="Configuración" onCerrar={onCerrar} ancho="max-w-md">
      <EstadoCarga cargando={config.cargando && !config.datos} error={config.error} />
      {config.datos && (
        <FormularioConfiguracion
          confirmada={confirmada}
          inicial={config.datos}
          onCerrar={onCerrar}
          onGuardado={onGuardado}
        />
      )}
    </Modal>
  );
}

function FormularioConfiguracion({
  confirmada,
  inicial,
  onCerrar,
  onGuardado,
}: {
  confirmada: boolean;
  inicial: ConfiguracionApertura;
  onCerrar(): void;
  onGuardado(): void;
}) {
  const [valores, setValores] = useState({
    cubiertosPorMozo: String(inicial.cubiertosPorMozo),
    platosPorCocineroHora: String(inicial.platosPorCocineroHora),
  });
  const [errores, setErrores] = useState<Partial<Record<CampoConfiguracion, string>>>({});
  const { enviar, enviando, error } = useGuardar();

  const cambiar = (campo: CampoConfiguracion) => (e: { target: { value: string } }) =>
    setValores((v) => ({ ...v, [campo]: e.target.value }));

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const resultado = configuracionAperturaSchema.safeParse({
      cubiertosPorMozo: aNumero(valores.cubiertosPorMozo),
      platosPorCocineroHora: aNumero(valores.platosPorCocineroHora),
    });
    if (!resultado.success) {
      const nuevos: Partial<Record<CampoConfiguracion, string>> = {};
      for (const issue of resultado.error.issues) {
        const campo = issue.path[0] as CampoConfiguracion;
        nuevos[campo] ??= mensaje(aNumero(valores[campo]), issue.message);
      }
      setErrores(nuevos);
      return;
    }
    setErrores({});
    const r = await enviar('/apertura/configuracion', 'PUT', resultado.data);
    if (r) onGuardado();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      {confirmada && (
        <p className="text-sm text-meta">
          Los cambios se aplican desde la próxima semana planificada; esta ya está confirmada.
        </p>
      )}
      <Campo
        etiqueta="Cubiertos que atiende un mozo por servicio"
        ayuda="Se usan para planificar los turnos"
        error={errores.cubiertosPorMozo}
      >
        <input
          {...propsDecimal}
          value={valores.cubiertosPorMozo}
          onChange={cambiar('cubiertosPorMozo')}
          className={claseInput}
        />
      </Campo>
      <Campo
        etiqueta="Platos que prepara un cocinero por hora"
        ayuda="Se usan para planificar los turnos"
        error={errores.platosPorCocineroHora}
      >
        <input
          {...propsDecimal}
          value={valores.platosPorCocineroHora}
          onChange={cambiar('platosPorCocineroHora')}
          className={claseInput}
        />
      </Campo>
      <Aviso>{error}</Aviso>
      <div className="flex justify-end gap-2">
        <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
          Cancelar
        </Boton>
        <Boton type="submit" disabled={enviando}>
          {enviando ? 'Guardando…' : 'Guardar'}
        </Boton>
      </div>
    </form>
  );
}

// Los mensajes de zod para números vacíos o inválidos no están pensados para la pantalla.
function mensaje(valor: number, original: string): string {
  if (Number.isNaN(valor)) return 'Ingresá un número';
  return original.includes('mayor que 0') ? original : 'Ingresá un número mayor que 0 y hasta 999';
}
