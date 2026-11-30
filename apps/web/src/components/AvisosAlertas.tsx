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
    titulo: `${escaneo.platoNombre}: modelo listo para revisar`,
    cuerpo: 'Revisalo antes de que aparezca en la carta.',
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
export function AvisosAlertas({ ocultarEnCelular = false }: { ocultarEnCelular?: boolean }) {
  const { sesion } = useSesion();
  const permisos = sesion?.permisos ?? [];
  const veAlertas = tiposAlertaVisibles(permisos).length > 0;
  const veModelos = permisos.includes('menu.editar');
  if (!veAlertas && !veModelos) return null;
  return (
    <AvisosConSocket
      veAlertas={veAlertas}
      veModelos={veModelos}
      ocultarEnCelular={ocultarEnCelular}
    />
  );
}

function AvisosConSocket({
  veAlertas,
  veModelos,
  ocultarEnCelular,
}: {
  veAlertas: boolean;
  veModelos: boolean;
  ocultarEnCelular: boolean;
}) {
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

  // Primero las alertas y después los modelos 3D; en cada grupo, el más nuevo arriba.
  // `avisos` está en orden de llegada, así que alcanza con darlo vuelta.
  const nuevosPrimero = [...avisos].reverse();
  const alertas = nuevosPrimero.filter((a) => !esModelo(a));
  const modelos = nuevosPrimero.filter(esModelo);
  const ordenados = [...alertas, ...modelos];
  const agrupado = escritorio && ordenados.length > MAXIMO_ESCRITORIO && alertas.length > 1;
  const visibles = escritorio ? ordenados.slice(0, MAXIMO_ESCRITORIO) : ordenados.slice(0, 1);
  const detras = escritorio ? 0 : Math.min(ordenados.length - 1, 2);
  // Tarjetas que quedaron fuera de la pila: agrupado, lo que no entra tras la tarjeta de alertas.
  const modelosVisibles = modelos.slice(0, MAXIMO_ESCRITORIO - 1);
  const ocultos = escritorio
    ? agrupado
      ? modelos.length - modelosVisibles.length
      : ordenados.length - visibles.length
    : 0;

  return (
    <section
      aria-label="Avisos"
      className={`pointer-events-none fixed inset-x-3 top-[4.5rem] z-[25] flex-col gap-3 md:inset-x-auto md:right-4 md:flex md:w-96 ${ocultarEnCelular ? 'hidden' : 'flex'}`}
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
        {agrupado ? (
          <div className="flex flex-col gap-3">
            <TarjetaAgrupada total={alertas.length} onCerrar={cerrarAlertas} />
            {modelosVisibles.map((aviso) => (
              <Tarjeta
                key={aviso.clave}
                aviso={aviso}
                ahora={ahora}
                onCerrar={() => cerrar(aviso.clave)}
              />
            ))}
          </div>
        ) : (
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
        )}
      </div>
      {ocultos > 0 && (
        <p className="px-1 text-sm text-meta">
          y {ocultos} {ocultos === 1 ? 'aviso más' : 'avisos más'}
        </p>
      )}
    </section>
  );
}

const CLASE_TARJETA =
  'pointer-events-auto grid grid-cols-[36px_1fr_36px] gap-x-3 rounded-panel border border-line bg-surface p-4 shadow-flotante';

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
          {posicion && posicion.total > 1 && (
            <Etiqueta>
              {posicion.numero} de {posicion.total}
            </Etiqueta>
          )}
          <span className="text-xs text-meta">{meta}</span>
        </div>
        <p className="mt-1.5 text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">
          {aviso.titulo}
        </p>
      </div>
      <BotonCerrar onClick={onCerrar} />
      <div className="col-span-3 mt-1">
        <p className="text-[13px] text-text">{aviso.cuerpo}</p>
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
      <div className="min-w-0 self-center">
        <p className="text-[15px] font-semibold text-ink">Llegaron {total} alertas nuevas</p>
      </div>
      <BotonCerrar onClick={onCerrar} />
      <div className="col-span-3 mt-1">
        <p className="text-[13px] text-text">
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
