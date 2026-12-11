import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  DIAS_ANTICIPACION_RESERVA,
  MAX_PERSONAS_RESERVA,
  abreEl,
  hoyArgentina,
  EVENTOS_SOCKET,
  type CambioSalon,
  type FranjaDisponible,
  type MapaDeFranja,
  type MapaEditado,
  type MenuSucursal,
  type ReservaComensal,
} from '@pgim/shared';
import { LayoutComensal, TituloComensal } from '../../components/LayoutComensal';
import { LeyendaSalon, MapaSalon, type EstadoMesaDibujo } from '../../components/MapaSalon';
import { Aviso, Boton, Campo, Chip, EstadoCarga, claseInput } from '../../components/ui';
import { DiasReservables } from './DiasReservables';
import { formatoDiaYHora, formatoHora, sumarDias } from '../../lib/formato';
import { useEventoSocket } from '../../lib/socket';
import { useAhora } from '../../lib/useAhora';
import { useGuardar } from '../../lib/useGuardar';
import { useRecurso } from '../../lib/useRecurso';

// La leyenda lista solo los estados que el plano muestra. Para el comensal,
// ocupada e inasistencia se ven como «No disponible» (reservada).
function estadosPresentes(mesas: MapaDeFranja['mesas']): EstadoMesaDibujo[] {
  const hay = (f: (m: MapaDeFranja['mesas'][number]) => boolean) => mesas.some(f);
  const estados: EstadoMesaDibujo[] = ['LIBRE'];
  if (hay((m) => m.estado !== 'LIBRE' && m.estado !== 'CHICA')) estados.push('RESERVADA');
  if (hay((m) => m.estado === 'CHICA')) estados.push('CHICA');
  return estados;
}

// CU-03: fecha y personas → franja → mesa en el mapa (o asignación automática).
export function ReservarPage() {
  const { sucursalId } = useParams();
  const hoy = hoyArgentina();
  const [elegida, setElegida] = useState<string | null>(null);
  const [personas, setPersonas] = useState(2);
  const [franja, setFranja] = useState<string | null>(null);
  const [mesaId, setMesaId] = useState<string | null>(null);
  const [confirmada, setConfirmada] = useState<ReservaComensal | null>(null);
  const { enviar, enviando, error, setError } = useGuardar();

  const base = `/comensal/sucursales/${sucursalId}`;
  // El nombre sale de la carta pública, que no tiene límite por IP.
  const carta = useRecurso<MenuSucursal>(`/publico/sucursales/${sucursalId}/menu`);
  const sucursal = carta.datos?.sucursal;
  // Solo se ofrecen los días en que la sucursal abre, hasta donde se puede reservar. Si
  // la carta no cargó, no se sabe qué días cierra y la API rechaza los que no corresponden.
  const cartaLista = Boolean(carta.datos) || carta.error !== null;
  const dias = useMemo(
    () =>
      !cartaLista
        ? []
        : Array.from({ length: DIAS_ANTICIPACION_RESERVA + 1 }, (_, i) => sumarDias(hoy, i)).filter(
            (d) => abreEl(sucursal?.diasCierre ?? [], d),
          ),
    [hoy, sucursal, cartaLista],
  );
  const fecha = elegida && dias.includes(elegida) ? elegida : (dias[0] ?? null);
  const franjas = useRecurso<FranjaDisponible[]>(
    fecha ? `${base}/franjas?fecha=${fecha}&personas=${personas}` : null,
  );
  // Una franja que empieza mientras la pantalla está abierta deja de ofrecerse.
  const ahora = useAhora();
  const ofrecidas = franjas.datos?.filter((f) => Date.parse(f.inicio) > ahora);
  const franjaVigente = franja !== null && Date.parse(franja) > ahora;
  // La franja elegida empezó con la pantalla abierta: se descarta y se avisa.
  useEffect(() => {
    if (franja === null || franjaVigente) return;
    setFranja(null);
    setMesaId(null);
    setError(`El turno de las ${formatoHora(franja)} ya empezó. Elegí otro horario.`);
  }, [franja, franjaVigente, setError]);
  const mapa = useRecurso<MapaDeFranja>(
    franja ? `${base}/mapa?inicio=${encodeURIComponent(franja)}&personas=${personas}` : null,
  );
  // Otro comensal reservó o canceló: se actualizan el mapa (si es la misma
  // franja) y la cantidad de mesas libres.
  useEventoSocket<CambioSalon>(
    EVENTOS_SOCKET.cambioSalon,
    (cambio) => {
      if (cambio.inicio === franja) mapa.recargar();
      franjas.recargar();
    },
    sucursalId,
  );
  // El gerente editó el salón: se recarga el plano y la cantidad de mesas libres.
  useEventoSocket<MapaEditado>(
    EVENTOS_SOCKET.mapaEditado,
    () => {
      mapa.recargar();
      franjas.recargar();
    },
    sucursalId,
  );
  // Llegó un mapa nuevo: si la mesa elegida ya no está o dejó de estar libre, se
  // descarta y se avisa. Si sigue libre (aunque la hayan movido), se conserva.
  // Solo mira el mapa que llega, no cada clic, para no pisar la elección del usuario.
  const mesaIdActual = useRef(mesaId);
  mesaIdActual.current = mesaId;
  useEffect(() => {
    const elegida = mesaIdActual.current;
    if (!mapa.datos || elegida === null) return;
    if (mapa.datos.mesas.some((m) => m.id === elegida && m.estado === 'LIBRE')) return;
    setMesaId(null);
    setError('La mesa que elegías cambió. Elegí otra.');
  }, [mapa.datos, setError]);
  const mesaElegida = mapa.datos?.mesas.find((m) => m.id === mesaId && m.estado === 'LIBRE');

  function cambiarDatos(cambio: () => void) {
    cambio();
    setFranja(null);
    setMesaId(null);
    setError(null);
  }

  async function reservar(mesa: string | null) {
    if (!franja) return;
    const respuesta = await enviar<ReservaComensal>('/comensal/reservas', 'POST', {
      sucursalId,
      inicio: franja,
      personas,
      mesaId: mesa,
    });
    if (respuesta) {
      setConfirmada(respuesta.datos);
      return;
    }
    // La mesa o la franja pudieron ocuparse mientras tanto: se recarga lo que se ve.
    setMesaId(null);
    mapa.recargar();
    franjas.recargar();
  }

  const volver = { a: `/s/${sucursalId}/menu`, texto: sucursal?.nombre ?? 'Menú' };

  if (confirmada) {
    return (
      <LayoutComensal volver={volver}>
        <div className="space-y-3 rounded-panel border border-line bg-surface p-5">
          <TituloComensal>¡Reserva confirmada!</TituloComensal>
          <p className="text-text">
            Mesa {confirmada.mesa.numero} en{' '}
            {sucursal
              ? `${sucursal.restaurante.nombre} · ${sucursal.nombre}`
              : confirmada.sucursal.nombre}
            , el {formatoDiaYHora(confirmada.inicio)} h, para {confirmada.cantidadPersonas}{' '}
            {confirmada.cantidadPersonas === 1 ? 'persona' : 'personas'}.
          </p>
          <p className="text-sm text-meta">
            Tenés tolerancia hasta las {formatoHora(confirmada.limiteLlegada)}.
          </p>
          <Link
            to="/reservas"
            className="inline-block font-medium text-accent-ink underline underline-offset-2"
          >
            Ver mis reservas
          </Link>
        </div>
      </LayoutComensal>
    );
  }

  const acciones = franjaVigente && (
    <>
      <Boton
        densidad="comensal"
        className="flex-1"
        disabled={!mesaElegida || enviando}
        onClick={() => reservar(mesaId)}
      >
        {mesaElegida ? `Reservar mesa ${mesaElegida.numero}` : 'Tocá una mesa libre'}
      </Boton>
      <Boton
        densidad="comensal"
        variante="secundario"
        disabled={enviando}
        onClick={() => reservar(null)}
      >
        Asignarme una mesa
      </Boton>
    </>
  );

  return (
    <LayoutComensal volver={volver} accionFija={acciones}>
      <div className="mb-1">
        <TituloComensal>Reservar mesa</TituloComensal>
      </div>
      <p className="mb-4 text-sm text-meta">
        {sucursal ? `${sucursal.restaurante.nombre} · ${sucursal.nombre} · ` : ''}Turnos de una
        hora, hasta {DIAS_ANTICIPACION_RESERVA} días antes.
      </p>

      <section className="mb-4">
        <h2 className="mb-2 text-sm font-medium text-text">Fecha</h2>
        <DiasReservables
          dias={dias}
          elegido={fecha}
          hoy={hoy}
          onElegir={(f) => cambiarDatos(() => setElegida(f))}
        />
        {cartaLista && dias.length === 0 && (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-meta">
            Esta sucursal no tiene días disponibles para reservar.
          </p>
        )}
      </section>
      <div className="mb-5 max-w-48">
        <Campo etiqueta="Personas">
          <select
            value={personas}
            onChange={(e) => cambiarDatos(() => setPersonas(Number(e.target.value)))}
            className={claseInput}
          >
            {Array.from({ length: MAX_PERSONAS_RESERVA }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Campo>
      </div>

      <EstadoCarga cargando={franjas.cargando && !franjas.datos} error={franjas.error} />
      {ofrecidas?.length === 0 && (
        <p className="rounded-panel border border-line bg-surface p-4 text-sm text-meta">
          No hay mesas disponibles para esa fecha y cantidad de personas. Probá con otra fecha.
        </p>
      )}
      {ofrecidas && ofrecidas.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-sm font-medium text-text">Horario</h2>
          <div className="flex flex-wrap gap-2">
            {ofrecidas.map((f) => (
              <Chip
                key={f.inicio}
                seleccionado={f.inicio === franja}
                onClick={() => {
                  setFranja(f.inicio);
                  setMesaId(null);
                  setError(null);
                }}
              >
                {f.hora}
              </Chip>
            ))}
          </div>
        </section>
      )}

      {/* Sin mapa a la vista (por ejemplo, la franja ya empezó), el aviso va acá. */}
      {error && !franjaVigente && (
        <div className="mb-3">
          <Aviso>{error}</Aviso>
        </div>
      )}
      {franjaVigente && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-text">Elegí tu mesa</h2>
          <EstadoCarga cargando={mapa.cargando && !mapa.datos} error={mapa.error} />
          {mapa.datos && (
            <>
              <MapaSalon
                mesas={mapa.datos.mesas}
                seleccionadaId={mesaId}
                onElegir={setMesaId}
                ajustarAncho
                vistaComensal
              />
              <LeyendaSalon estados={estadosPresentes(mapa.datos.mesas)} vistaComensal />
            </>
          )}
          <Aviso>{error}</Aviso>
        </section>
      )}
    </LayoutComensal>
  );
}
