import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import {
  EVENTOS_SOCKET,
  tiposAlertaVisibles,
  type AlertaPanel,
  type EscaneoEnRevision,
  type TipoAlertaPanel,
} from '@pgim/shared';
import { Bell, Box, Package, UserX, UtensilsCrossed, X, type LucideIcon } from 'lucide-react';
import { useSesion } from '../auth/SesionProvider';
import { TEXTOS_ALERTA } from '../lib/alertas';
import { formatoHace } from '../lib/formato';
import { useEventoSocket } from '../lib/socket';
import { Etiqueta } from './ui';

// Avisos que aparecen arriba a la derecha cuando llega una alerta o termina de
// generarse un modelo 3D. Cerrarlos no resuelve nada: la alerta sigue en
// Alertas y el modelo, en Platos. Lo que llega sin conexión no se muestra.

type TonoAviso = 'bad' | 'warn' | 'acento' | 'neutro';

interface Aviso {
  // Identifica el origen: evita mostrar dos veces lo mismo.
  clave: string;
  tono: TonoAviso;
  icono: LucideIcon;
  etiqueta: string;
  // Instante ISO desde el que se cuenta "hace N min".
  desde: string;
  titulo: string;
  cuerpo: string;
  accion: { texto: string; ruta: string; primaria?: boolean };
  // Solo el modelo 3D ofrece "Más tarde".
  postergable?: boolean;
}

const ICONO_ALERTA: Record<TipoAlertaPanel, LucideIcon> = {
  STOCK_INSUFICIENTE: Package,
  PLATO_SIN_RECETA: UtensilsCrossed,
  INASISTENCIA: UserX,
};

const TONO_ALERTA: Record<TipoAlertaPanel, TonoAviso> = {
  STOCK_INSUFICIENTE: 'bad',
  PLATO_SIN_RECETA: 'warn',
  INASISTENCIA: 'warn',
};

const CLASE_ICONO: Record<TonoAviso, string> = {
  bad: 'bg-bad-soft text-bad',
  warn: 'bg-warn-soft text-warn',
  acento: 'bg-accent-soft text-accent-ink',
  neutro: 'bg-panel text-meta',
};

const MAXIMO_ESCRITORIO = 3;

const esModelo = (aviso: Aviso) => aviso.clave.startsWith('escaneo:');

function avisoDeAlerta(alerta: AlertaPanel): Aviso {
  const textos = TEXTOS_ALERTA[alerta.tipo];
  return {
    clave: `alerta:${alerta.id}`,
    tono: TONO_ALERTA[alerta.tipo],
    icono: ICONO_ALERTA[alerta.tipo],
    etiqueta: textos.etiqueta,
    desde: alerta.creadaEn,
    titulo: alerta.descripcion,
    cuerpo: textos.contexto,
    accion: { texto: textos.accion, ruta: textos.ruta },
  };
}

function avisoDeModelo(escaneo: EscaneoEnRevision): Aviso {
  return {
    clave: `escaneo:${escaneo.escaneoId}`,
    tono: 'acento',
    icono: Box,
    etiqueta: 'Para revisar',
    desde: new Date().toISOString(),
    titulo: 'Modelo 3D listo para revisar',
    cuerpo: `${escaneo.platoNombre} ya tiene su modelo. Revisalo antes de que aparezca en la carta.`,
    accion: {
      texto: 'Revisar modelo',
      ruta: `/panel/platos?modelo=${encodeURIComponent(escaneo.platoId)}`,
      primaria: true,
    },
    postergable: true,
  };
}

const CONSULTA_ESCRITORIO = '(min-width: 768px)';

function useEscritorio(): boolean {
  return useSyncExternalStore(
    (alCambiar) => {
      const consulta = window.matchMedia(CONSULTA_ESCRITORIO);
      consulta.addEventListener('change', alCambiar);
      return () => consulta.removeEventListener('change', alCambiar);
    },
    () => window.matchMedia(CONSULTA_ESCRITORIO).matches,
    () => true,
  );
}

// Se monta con key = sucursal de trabajo (como el proveedor de alertas): al
// cambiarla se descartan los avisos abiertos. Sin ningún permiso que dé avisos
// no abre el socket.
export function AvisosAlertas() {
  const { sesion } = useSesion();
  const permisos = sesion?.permisos ?? [];
  const veAlertas = tiposAlertaVisibles(permisos).length > 0;
  const veModelos = permisos.includes('menu.editar');
  if (!veAlertas && !veModelos) return null;
  return <AvisosConSocket veAlertas={veAlertas} veModelos={veModelos} />;
}

function AvisosConSocket({ veAlertas, veModelos }: { veAlertas: boolean; veModelos: boolean }) {
  const { sesion } = useSesion();
  const permisos = sesion?.permisos;
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  // Todo lo que ya se mostró, aunque se haya cerrado: una repetición no reabre el aviso.
  const vistos = useRef(new Set<string>());
  const [ahora, setAhora] = useState(() => new Date());
  const escritorio = useEscritorio();

  useEffect(() => {
    const id = setInterval(() => setAhora(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  function agregar(aviso: Aviso) {
    if (vistos.current.has(aviso.clave)) return;
    vistos.current.add(aviso.clave);
    setAvisos((actuales) => [...actuales, aviso]);
  }

  useEventoSocket<AlertaPanel>(
    EVENTOS_SOCKET.alertaNueva,
    (alerta) => {
      if (tiposAlertaVisibles(permisos ?? []).includes(alerta.tipo)) agregar(avisoDeAlerta(alerta));
    },
    undefined,
    veAlertas,
  );

  useEventoSocket<EscaneoEnRevision>(
    EVENTOS_SOCKET.escaneoEnRevision,
    (escaneo) => agregar(avisoDeModelo(escaneo)),
    undefined,
    veModelos,
  );

  const cerrar = (clave: string) => setAvisos((a) => a.filter((x) => x.clave !== clave));
  // Solo se agrupan las alertas: un modelo 3D no figura en la lista de alertas y se perdería.
  const cerrarAlertas = () => setAvisos((a) => a.filter(esModelo));

  if (avisos.length === 0) return null;

  const modelos = avisos.filter(esModelo);
  const alertas = avisos.filter((a) => !esModelo(a));
  const agrupado = escritorio && avisos.length > MAXIMO_ESCRITORIO && alertas.length > 1;
  const visibles = escritorio ? avisos.slice(0, MAXIMO_ESCRITORIO) : avisos.slice(0, 1);
  const detras = escritorio ? 0 : Math.min(avisos.length - 1, 2);

  return (
    <section
      aria-label="Avisos"
      className="pointer-events-none fixed inset-x-3 top-[4.5rem] z-30 flex flex-col gap-3 md:inset-x-auto md:right-4 md:w-96"
    >
      <div className="relative isolate">
        {detras >= 1 && (
          <span
            aria-hidden
            className="absolute inset-x-3 -z-10 h-full translate-y-2 rounded-panel border border-line bg-surface"
          />
        )}
        {detras >= 2 && (
          <span
            aria-hidden
            className="absolute inset-x-6 -z-20 h-full translate-y-4 rounded-panel border border-line bg-surface"
          />
        )}
        {agrupado ? (
          <div className="flex flex-col gap-3">
            {modelos.slice(0, MAXIMO_ESCRITORIO - 1).map((aviso) => (
              <Tarjeta
                key={aviso.clave}
                aviso={aviso}
                ahora={ahora}
                onCerrar={() => cerrar(aviso.clave)}
              />
            ))}
            <TarjetaAgrupada total={alertas.length} onCerrar={cerrarAlertas} />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {visibles.map((aviso) => (
              <Tarjeta
                key={aviso.clave}
                aviso={aviso}
                ahora={ahora}
                posicion={escritorio ? undefined : { numero: 1, total: avisos.length }}
                onCerrar={() => cerrar(aviso.clave)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

const CLASE_TARJETA =
  'pointer-events-auto grid grid-cols-[36px_1fr_36px] gap-3 rounded-panel border border-line bg-surface p-4 shadow-flotante';

const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center rounded-control px-3 text-sm font-semibold md:min-h-9';

function Tarjeta({
  aviso,
  ahora,
  posicion,
  onCerrar,
}: {
  aviso: Aviso;
  ahora: Date;
  posicion?: { numero: number; total: number };
  onCerrar: () => void;
}) {
  const Icono = aviso.icono;
  const meta = formatoHace(aviso.desde, ahora);
  return (
    <div role={aviso.tono === 'bad' ? 'alert' : 'status'} className={CLASE_TARJETA}>
      <span
        aria-hidden
        className={`grid size-9 place-items-center rounded-full ${CLASE_ICONO[aviso.tono]}`}
      >
        <Icono className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Etiqueta tono={aviso.tono}>{aviso.etiqueta}</Etiqueta>
          <span className="text-xs text-meta">
            {meta}
            {posicion && posicion.total > 1 && ` · ${posicion.numero} de ${posicion.total}`}
          </span>
        </div>
        <p className="mt-1.5 text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">
          {aviso.titulo}
        </p>
        <p className="mt-0.5 text-[13px] text-text">{aviso.cuerpo}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link
            to={aviso.accion.ruta}
            onClick={onCerrar}
            className={`${CLASE_BOTON} ${aviso.accion.primaria ? 'bg-accent text-white hover:bg-accent-hover' : 'bg-accent-soft text-accent-ink'}`}
          >
            {aviso.accion.texto}
          </Link>
          {aviso.postergable && (
            <button
              type="button"
              onClick={onCerrar}
              className={`${CLASE_BOTON} font-medium text-meta hover:bg-panel`}
            >
              Más tarde
            </button>
          )}
        </div>
      </div>
      <BotonCerrar onClick={onCerrar} />
    </div>
  );
}

function TarjetaAgrupada({ total, onCerrar }: { total: number; onCerrar: () => void }) {
  return (
    <div role="status" className={CLASE_TARJETA}>
      <span
        aria-hidden
        className={`grid size-9 place-items-center rounded-full ${CLASE_ICONO.neutro}`}
      >
        <Bell className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-ink">Tenés {total} alertas nuevas</p>
        <p className="mt-0.5 text-[13px] text-text">
          Se juntaron varios avisos. Revisalos en la lista de alertas.
        </p>
        <div className="mt-3">
          <Link
            to="/panel/alertas"
            onClick={onCerrar}
            className={`${CLASE_BOTON} bg-accent-soft text-accent-ink`}
          >
            Ver todas
          </Link>
        </div>
      </div>
      <BotonCerrar onClick={onCerrar} />
    </div>
  );
}

function BotonCerrar({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Cerrar aviso"
      onClick={onClick}
      className="-mr-2 -mt-2 inline-flex size-11 items-center justify-center self-start justify-self-end rounded-control text-meta hover:bg-panel md:size-9"
    >
      <X aria-hidden className="size-4" />
    </button>
  );
}
