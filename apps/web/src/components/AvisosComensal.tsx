import { useEffect, useRef, useState } from 'react';
import { EVENTOS_SOCKET, type CambioReserva } from '@pgim/shared';
import { CalendarX } from 'lucide-react';
import { useSesion } from '../auth/SesionProvider';
import { formatoHora } from '../lib/formato';
import { useEventoSocket } from '../lib/socket';
import { Tarjeta, useEscritorio, type Aviso } from './TarjetaAviso';

// Aviso que le llega al comensal cuando el restaurante le cancela una reserva
// (por el personal, un día de cierre o un cambio de horario). No se cierra solo:
// cerrarlo no cambia nada, la reserva queda en "Mis reservas" con el motivo. Lo que
// llega sin conexión no se muestra como aviso. Usa la conexión de siempre: el
// servidor ya deja al comensal en su sala.

const MAXIMO_ESCRITORIO = 3;

const formatoDia = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires',
  weekday: 'long',
  day: 'numeric',
});

function avisoDeCancelacion(cambio: CambioReserva): Aviso {
  const dia = formatoDia.format(new Date(cambio.inicio)).replace(',', '');
  const motivo = cambio.motivoCancelacion ?? 'La canceló el restaurante.';
  return {
    clave: `reserva:${cambio.id}`,
    tono: 'warn',
    icono: CalendarX,
    etiqueta: 'Reserva cancelada',
    desde: new Date().toISOString(),
    titulo: 'Se canceló tu reserva',
    cuerpo: `${cambio.sucursal}, ${dia} a las ${formatoHora(cambio.inicio)}. ${motivo}`,
    accion: { texto: 'Ver mis reservas', ruta: '/reservas', primaria: true },
  };
}

// Se monta en el marco del comensal; sin sesión de comensal no abre el socket.
export function AvisosComensal() {
  const { sesion } = useSesion();
  if (sesion?.usuario.tipo !== 'COMENSAL') return null;
  return <AvisosConSocket />;
}

function AvisosConSocket() {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  // Lo ya mostrado, aunque se haya cerrado: una repetición no reabre el aviso.
  const vistos = useRef(new Set<string>());
  const [ahora, setAhora] = useState(() => new Date());
  const escritorio = useEscritorio();

  useEffect(() => {
    const id = setInterval(() => setAhora(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEventoSocket<CambioReserva>(EVENTOS_SOCKET.cambioReserva, (cambio) => {
    if (cambio.estado !== 'CANCELADA' || !cambio.porRestaurante) return;
    const aviso = avisoDeCancelacion(cambio);
    if (vistos.current.has(aviso.clave)) return;
    vistos.current.add(aviso.clave);
    setAvisos((actuales) => [...actuales, aviso]);
  });

  if (avisos.length === 0) return null;

  // El más nuevo arriba. En celular, una sola tarjeta con "1 de N".
  const ordenados = [...avisos].reverse();
  const visibles = escritorio ? ordenados.slice(0, MAXIMO_ESCRITORIO) : ordenados.slice(0, 1);
  const detras = escritorio ? 0 : Math.min(ordenados.length - 1, 2);
  const ocultos = escritorio ? ordenados.length - visibles.length : 0;
  const cerrar = (clave: string) => setAvisos((a) => a.filter((x) => x.clave !== clave));

  return (
    <section
      aria-label="Avisos"
      className="pointer-events-none fixed inset-x-3 top-[4.5rem] z-[25] mx-auto flex max-w-[480px] flex-col gap-3 md:inset-x-auto md:right-4 md:mx-0 md:w-96"
    >
      <div className="relative isolate">
        {detras >= 1 && (
          <span
            aria-hidden
            className="absolute inset-x-3 -z-10 h-full translate-y-[10px] rounded-panel border border-line-strong bg-surface shadow-flotante"
          />
        )}
        {detras >= 2 && (
          <span
            aria-hidden
            className="absolute inset-x-6 -z-20 h-full translate-y-[20px] rounded-panel border border-line-strong bg-surface shadow-flotante"
          />
        )}
        <div className="flex flex-col gap-3">
          {visibles.map((aviso) => (
            <Tarjeta
              key={aviso.clave}
              aviso={aviso}
              ahora={ahora}
              posicion={escritorio ? undefined : { numero: 1, total: ordenados.length }}
              onCerrar={() => cerrar(aviso.clave)}
            />
          ))}
        </div>
      </div>
      {ocultos > 0 && (
        <p className="px-1 text-sm text-meta">
          y {ocultos} {ocultos === 1 ? 'aviso más' : 'avisos más'}
        </p>
      )}
    </section>
  );
}
