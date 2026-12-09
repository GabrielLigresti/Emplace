import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  EVENTOS_SOCKET,
  tiposAlertaVisibles,
  type AlertaPanel,
  type EscaneoEnRevision,
  type TipoAlertaPanel,
} from '@pgim/shared';
import { Bell, Box, Package, UserX, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useSesion } from '../auth/SesionProvider';
import { TEXTOS_ALERTA } from '../lib/alertas';
import { useEventoSocket } from '../lib/socket';
import {
  BotonCerrar,
  CLASE_BOTON,
  CLASE_ICONO,
  CLASE_TARJETA,
  Tarjeta,
  useEscritorio,
  type Aviso,
  type TonoAviso,
} from './TarjetaAviso';

// Avisos que aparecen arriba a la derecha cuando llega una alerta o termina de
// generarse un modelo 3D. Cerrarlos no resuelve nada: la alerta sigue en
// Alertas y el modelo, en Platos. Lo que llega sin conexión no se muestra.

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
