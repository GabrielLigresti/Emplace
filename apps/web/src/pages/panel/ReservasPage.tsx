import { useEffect, useRef, useState } from 'react';
import {
  ESTADOS_RESERVA,
  EVENTOS_SOCKET,
  hoyArgentina,
  type EstadoReserva,
  type PaginaReservasPanel,
  type ReservaPanel,
} from '@pgim/shared';
import { useSesion } from '../../auth/SesionProvider';
import { useAvisos } from '../../components/AvisoEmergente';
import { useConfirmar } from '../../components/Confirmacion';
import { Lista } from '../../components/Lista';
import {
  Aviso,
  Boton,
  Campo,
  Chip,
  EncabezadoPagina,
  EstadoCarga,
  Estado,
  claseInput,
} from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { infoEstado } from '../../lib/estados';
import { formatoDiaRelativo, formatoFecha, formatoHora } from '../../lib/formato';
import { agruparPorDia, esActivable, esActivableAntesDeHora } from '../../lib/reservas';
import { useEventoSocket } from '../../lib/socket';
import { useAhora } from '../../lib/useAhora';
import { useCerrarMesa } from '../../lib/useCerrarMesa';
import { useGuardar } from '../../lib/useGuardar';
import { useRecurso } from '../../lib/useRecurso';

// CU-12: reservas de hoy en adelante de la sucursal de trabajo, paginadas y en
// un bloque por día. Al llegar el comensal se activa la reserva, lo que abre su
// cuenta de mesa; al irse, se cierra la mesa (CU-18). Una reserva pendiente se
// puede cancelar hasta que vence.
export function ReservasPage() {
  const { sesion, tienePermiso } = useSesion();
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [estado, setEstado] = useState<EstadoReserva | null>(null);
  const [pagina, setPagina] = useState(1);
  const q = new URLSearchParams({ pagina: String(pagina) });
  if (desde) q.set('desde', desde);
  if (hasta) q.set('hasta', hasta);
  if (estado) q.set('estado', estado);
  const { datos, cargando, error, recargar } = useRecurso<PaginaReservasPanel>(`/reservas?${q}`);
  const activacion = useGuardar();
  const ahora = useAhora();
  const hoy = hoyArgentina(new Date(ahora));
  const confirmar = useConfirmar();
  const { avisar } = useAvisos();
  const [cancelando, setCancelando] = useState(false);
  const [errorCancelar, setErrorCancelar] = useState<string | null>(null);
  const cierre = useCerrarMesa(recargar);
  const avisoRef = useRef<HTMLDivElement>(null);
  const mensajeError = activacion.error ?? cierre.error ?? errorCancelar;
  // A 390 px el aviso queda fuera de pantalla: al aparecer un error, se trae a la
  // vista, debajo de la barra superior fija (scroll-mt-20).
  useEffect(() => {
    if (mensajeError) avisoRef.current?.scrollIntoView({ block: 'nearest' });
  }, [mensajeError]);
  // El personal ya está en la sala de su sucursal: cualquier alta, baja,
  // activación o vencimiento refresca la lista.
  useEventoSocket(EVENTOS_SOCKET.cambioSalon, recargar);

  const filas = datos?.filas;
  const totalConteos = datos ? ESTADOS_RESERVA.reduce((n, e) => n + datos.conteos[e], 0) : 0;
  const ultimaPagina = datos ? Math.max(1, Math.ceil(datos.total / datos.porPagina)) : 1;

  function filtrar(accion: () => void) {
    accion();
    setPagina(1);
  }

  function limpiarErroresAjenos() {
    cierre.limpiarError();
    setErrorCancelar(null);
  }

  async function activar(r: ReservaPanel) {
    limpiarErroresAjenos();
    if (await activacion.enviar(`/reservas/${r.id}/activar`, 'POST')) recargar();
  }

  async function activarAntesDeHora(r: ReservaPanel) {
    limpiarErroresAjenos();
    const faltan = Math.ceil((new Date(r.inicio).getTime() - ahora) / 60_000);
    const ok = await confirmar({
      mensaje: `¿Marcar la llegada a la mesa ${r.mesa.numero} antes de hora?`,
      detalle: `La reserva es a las ${formatoHora(r.inicio)} (faltan ${faltan} min).`,
      accion: 'Marcar llegada',
      principal: true,
    });
    if (!ok) return;
    if (await activacion.enviar(`/reservas/${r.id}/activar`, 'POST', { antesDeHora: true })) {
      recargar();
    }
  }

  async function cancelar(r: ReservaPanel) {
    const ok = await confirmar({
      mensaje: `¿Cancelar la reserva de ${r.comensal.nombre} del ${formatoFecha(hoyArgentina(new Date(r.inicio)))} a las ${formatoHora(r.inicio)}?`,
      detalle: `La mesa ${r.mesa.numero} queda libre.`,
      accion: 'Cancelar reserva',
    });
    if (!ok) return;
    limpiarErroresAjenos();
    activacion.setError(null);
    setCancelando(true);
    try {
      await api(`/reservas/${r.id}/cancelar`, { method: 'POST' });
      avisar(`Reserva de ${r.comensal.nombre} cancelada`);
      recargar();
    } catch (e) {
      setErrorCancelar(e instanceof ApiError ? e.message : 'No se pudo cancelar la reserva');
    } finally {
      setCancelando(false);
    }
  }

  return (
    <section>
      <EncabezadoPagina
        titulo="Reservas"
        descripcion={`Reservas de hoy en adelante de ${sesion?.sucursalActiva?.nombre ?? 'la sucursal'}.`}
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Campo etiqueta="Desde">
          <input
            type="date"
            min={hoy}
            max={hasta || undefined}
            value={desde}
            onChange={(e) => filtrar(() => setDesde(e.target.value))}
            className={claseInput}
          />
        </Campo>
        <Campo etiqueta="Hasta">
          <input
            type="date"
            min={desde || hoy}
            value={hasta}
            onChange={(e) => filtrar(() => setHasta(e.target.value))}
            className={claseInput}
          />
        </Campo>
        {(desde || hasta) && (
          <Boton
            variante="fantasma"
            onClick={() =>
              filtrar(() => {
                setDesde('');
                setHasta('');
              })
            }
          >
            Quitar fechas
          </Boton>
        )}
      </div>
      <div role="group" aria-label="Filtrar por estado" className="mb-4 flex flex-wrap gap-2">
        <Chip seleccionado={estado === null} onClick={() => filtrar(() => setEstado(null))}>
          Todas{datos && ` · ${totalConteos}`}
        </Chip>
        {ESTADOS_RESERVA.map((e) => (
          <Chip key={e} seleccionado={estado === e} onClick={() => filtrar(() => setEstado(e))}>
            {infoEstado('reserva', e).etiqueta}
            {datos && ` · ${datos.conteos[e]}`}
          </Chip>
        ))}
      </div>
      <EstadoCarga cargando={cargando && !datos} error={error} />
      <div ref={avisoRef} className="mb-3 scroll-mt-20">
        <Aviso>{mensajeError}</Aviso>
      </div>
      {filas?.length === 0 && (
        <p className="text-sm text-meta">
          {estado
            ? 'No hay reservas con este estado en las fechas elegidas.'
            : 'No hay reservas para mostrar.'}
        </p>
      )}
      {filas && filas.length > 0 && (
        <div className="space-y-6">
          {agruparPorDia(filas).map((dia) => (
            <section key={dia.fecha} aria-label={formatoDiaRelativo(dia.fecha, hoy)}>
              <h2 className="mb-2 text-lg font-semibold text-ink">
                {formatoDiaRelativo(dia.fecha, hoy)}
              </h2>
              <Lista
                filas={dia.filas}
                inactiva={(r) => r.estado !== 'PENDIENTE' && r.estado !== 'ACTIVA'}
                clave={(r) => r.id}
                columnas={[
                  { titulo: 'Hora', className: 'w-[9%]', valor: (r) => formatoHora(r.inicio) },
                  { titulo: 'Mesa', className: 'w-[7%]', valor: (r) => r.mesa.numero },
                  { titulo: 'A nombre de', className: 'w-[20%]', valor: (r) => r.comensal.nombre },
                  {
                    titulo: 'Teléfono',
                    className: 'w-[13%]',
                    valor: (r) => r.comensal.telefono ?? '—',
                  },
                  { titulo: 'Personas', className: 'w-[9%]', valor: (r) => r.cantidadPersonas },
                  {
                    titulo: 'Estado',
                    className: 'w-[26%]',
                    valor: (r) => (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <Estado entidad="reserva" valor={r.estado} />
                        {r.pagoEnCurso && <Estado entidad="pago" valor="PENDIENTE" />}
                        {r.estado === 'PENDIENTE' && (
                          <span className="text-xs text-meta">
                            Tolerancia hasta {formatoHora(r.limiteLlegada)}
                          </span>
                        )}
                        {r.motivoCancelacion && (
                          <span className="text-xs text-meta [overflow-wrap:anywhere]">
                            Cancelada: {r.motivoCancelacion}
                          </span>
                        )}
                        {r.estado === 'ACTIVA' && r.llegadaEn && (
                          <span className="text-xs text-meta">
                            Llegó {formatoHora(r.llegadaEn)}
                          </span>
                        )}
                      </span>
                    ),
                  },
                ]}
                acciones={(r) => (
                  <span className="inline-flex flex-wrap justify-end gap-2">
                    {(esActivable(r, ahora) || esActivableAntesDeHora(r, ahora)) &&
                      tienePermiso('reserva.activar') && (
                        <Boton
                          variante="tonal"
                          disabled={activacion.enviando}
                          onClick={() =>
                            void (esActivable(r, ahora) ? activar(r) : activarAntesDeHora(r))
                          }
                        >
                          Marcar llegada
                        </Boton>
                      )}
                    {r.cerrable && r.id !== cierre.cerradaId && tienePermiso('mesa.cerrar') && (
                      <Boton
                        variante="tonal"
                        disabled={cierre.enviando || cancelando}
                        onClick={() => {
                          setErrorCancelar(null);
                          activacion.setError(null);
                          void cierre.cerrar(r);
                        }}
                      >
                        Cerrar mesa
                      </Boton>
                    )}
                    {r.cancelable && tienePermiso('reserva.activar') && (
                      <Boton
                        variante="fantasma"
                        disabled={cierre.enviando || cancelando}
                        onClick={() => void cancelar(r)}
                      >
                        Cancelar
                      </Boton>
                    )}
                  </span>
                )}
              />
            </section>
          ))}
          {ultimaPagina > 1 && (
            <div className="flex items-center justify-between gap-3 text-sm text-meta">
              <Boton
                variante="secundario"
                disabled={pagina <= 1}
                onClick={() => setPagina((p) => p - 1)}
              >
                Anteriores
              </Boton>
              <span>
                Página {datos?.pagina} de {ultimaPagina}
              </span>
              <Boton
                variante="secundario"
                disabled={pagina >= ultimaPagina}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguientes
              </Boton>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
