import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Check, RefreshCw, Settings2 } from 'lucide-react';
import type { AsistenteApertura, SemanaEnCurso as SemanaEnCursoDatos } from '@pgim/shared';
import { useSesion } from '../../auth/SesionProvider';
import {
  Aviso,
  Boton,
  EncabezadoPagina,
  Estado,
  EstadoCarga,
  Segmentado,
} from '../../components/ui';
import { formatoPesosEnteros, sumarDias } from '../../lib/formato';
import { ModalConfiguracion } from './apertura/ModalConfiguracion';
import { ModalConfirmar, ModalRegenerar } from './apertura/ModalesPlanificacion';
import { BarraSemana, Cifra } from './apertura/GrillaServicios';
import { SemanaEnCurso } from './apertura/SemanaEnCurso';
import { SemanaSiguiente } from './apertura/SemanaSiguiente';
import { diaMinuscula } from './apertura/semana';
import { useSemana } from './apertura/useSemana';
import {
  pendientesDeSiguiente,
  serviciosDeSiguiente,
  serviciosEnCurso,
} from './apertura/servicios';

type Vista = 'actual' | 'siguiente';

// Asistente de apertura de la sucursal de trabajo (CU-09): la semana que viene, que se
// planifica y se confirma, y la semana en curso.
export function AperturaPage() {
  const [params, setParams] = useSearchParams();
  const vista: Vista = params.get('semana') === 'actual' ? 'actual' : 'siguiente';
  // Cada vista pide solo su semana.
  const siguiente = useSemana<AsistenteApertura>(
    vista === 'siguiente' ? '/apertura/pronostico' : null,
  );
  const actual = useSemana<SemanaEnCursoDatos>(
    vista === 'actual' ? '/apertura/semana-en-curso' : null,
  );
  const [configurando, setConfigurando] = useState(false);
  const [regenerando, setRegenerando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const { sesion } = useSesion();
  const puedePlanificar = sesion?.permisos.includes('turno.planificar') ?? false;
  const [aviso, setAviso] = useState<string | null>(null);

  // La vista también cambia desde el enlace del menú: los avisos y las ventanas de la otra
  // vista no pasan a esta.
  useEffect(() => {
    setAviso(null);
    setConfigurando(false);
    setRegenerando(false);
    setConfirmando(false);
  }, [vista]);

  const asistente = siguiente.datos;
  const semana = actual.datos;
  const recurso = vista === 'siguiente' ? siguiente : actual;

  const desde = asistente?.semanaDesde ?? semana?.semanaDesde ?? null;
  const plan = asistente?.planificacion ?? null;
  // Con la semana confirmada la pantalla queda en modo lectura.
  const editable = puedePlanificar && plan?.estado !== 'CONFIRMADA';
  const confirmada = plan?.estado === 'CONFIRMADA';
  // Con reservas nuevas, Regenerar se muestra en el aviso y no en el encabezado.
  const nuevas = (asistente?.reservasNuevas ?? 0) > 0;

  // Totales de la fila del selector; mientras carga o sin servicios, no se muestran.
  const totales = useMemo(() => {
    if (asistente) {
      if (asistente.franjas.length === 0 || asistente.pronosticos.length === 0) return null;
      const servicios = serviciosDeSiguiente(asistente);
      const cubiertos = servicios.reduce((n, s) => n + s.cubiertos, 0);
      const ingreso = servicios.reduce((n, s) => n + (s.ingreso ?? 0), 0);
      return (
        <>
          <Cifra>{cubiertos}</Cifra> cubiertos estimados ·{' '}
          <Cifra>{formatoPesosEnteros(ingreso)}</Cifra> de ingreso
        </>
      );
    }
    if (semana) {
      const servicios = serviciosEnCurso(semana);
      if (servicios.length === 0) return null;
      const hastaAhora = servicios
        .filter((s) => s.estado !== 'POR_VENIR')
        .reduce((n, s) => n + s.cubiertos, 0);
      const porVenir = servicios.filter((s) => s.estado === 'POR_VENIR');
      const estimados = porVenir.reduce((n, s) => n + s.cubiertos, 0);
      const ingreso = porVenir.reduce((n, s) => n + (s.ingreso ?? 0), 0);
      return (
        <>
          <Cifra>{hastaAhora}</Cifra> cubiertos hasta ahora · <Cifra>{estimados}</Cifra> estimados
          por venir, <Cifra>{formatoPesosEnteros(ingreso)}</Cifra>
        </>
      );
    }
    return null;
  }, [asistente, semana]);

  function cambiarVista(v: Vista) {
    setParams(v === 'actual' ? { semana: 'actual' } : {}, { replace: true });
  }

  // Otra sesión confirmó o regeneró la semana (409) o la planificación ya no
  // existe (404): se cierra el modal y se recarga lo vigente.
  async function alCambiarLaSemana() {
    setConfirmando(false);
    setRegenerando(false);
    setAviso('La semana cambió. Revisala antes de confirmar.');
    await siguiente.recargar();
  }

  const selector = (
    <Segmentado
      etiqueta="Semana"
      completo
      alta
      valor={vista}
      onCambiar={cambiarVista}
      opciones={[
        { valor: 'actual', texto: 'Esta semana' },
        { valor: 'siguiente', texto: 'Semana que viene' },
      ]}
    />
  );

  return (
    <section className={editable && plan ? 'pb-24 md:pb-0' : undefined}>
      <EncabezadoPagina
        titulo="Asistente de apertura"
        descripcion={
          desde
            ? `Semana del ${diaMinuscula(desde)} al ${diaMinuscula(sumarDias(desde, 6))}`
            : 'Servicios y personal de la semana'
        }
        accion={
          // En el celular, el estado va en su línea y Configuración y Regenerar se reparten la
          // siguiente en partes iguales; sin Regenerar, Configuración ocupa toda la fila.
          <div className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto md:flex-wrap md:items-center">
            {plan && (
              <span className="col-span-2 justify-self-start md:col-span-1">
                <Estado entidad="planificacion" valor={plan.estado} />
              </span>
            )}
            <Boton
              variante="secundario"
              className={`w-full md:w-auto ${editable && plan && !nuevas ? '' : 'max-md:col-span-2'}`}
              onClick={() => setConfigurando(true)}
            >
              <Settings2 aria-hidden className="size-4" />
              Configuración
            </Boton>
            {editable && plan && !nuevas && (
              <Boton
                variante="secundario"
                className="w-full md:w-auto"
                onClick={() => setRegenerando(true)}
              >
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
      {aviso && (
        <div className="mb-3">
          <Aviso tono="ok">{aviso}</Aviso>
        </div>
      )}
      {/* Si falla una recarga con datos a la vista, la pantalla sigue y el error va arriba. */}
      {recurso.datos && recurso.error && (
        <div className="mb-3">
          <Aviso
            accion={
              <Boton variante="tonal" onClick={() => void recurso.recargar()}>
                Reintentar
              </Boton>
            }
          >
            {recurso.error}
          </Aviso>
        </div>
      )}
      <div className="grid gap-4">
        {/* El selector no se desmonta al cambiar de semana: así conserva el foco con las flechas. */}
        <BarraSemana selector={selector}>{totales}</BarraSemana>
        {!asistente && !semana && (
          <EstadoCarga
            cargando={recurso.cargando}
            error={recurso.error}
            onReintentar={recurso.reintentar}
          />
        )}
        {asistente && (
          <SemanaSiguiente
            asistente={asistente}
            puedeRegenerar={editable}
            onRegenerar={() => setRegenerando(true)}
            onRecargar={recurso.recargar}
          />
        )}
        {semana && <SemanaEnCurso semana={semana} onRecargar={recurso.recargar} />}
      </div>
      {editable && plan && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-3 md:hidden">
          <Boton densidad="comensal" className="w-full" onClick={() => setConfirmando(true)}>
            <Check aria-hidden className="size-4" />
            Confirmar turnos
          </Boton>
        </div>
      )}

      {confirmando && plan && asistente && (
        <ModalConfirmar
          plan={plan}
          servicios={serviciosDeSiguiente(asistente)}
          pendientes={pendientesDeSiguiente(asistente)}
          reservasNuevas={asistente.reservasNuevas}
          onCerrar={() => setConfirmando(false)}
          onCambio={() => void alCambiarLaSemana()}
          onConfirmada={(datos) => {
            siguiente.fijar(datos);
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
            siguiente.fijar(datos);
            setAviso(null);
            setRegenerando(false);
          }}
        />
      )}
      {configurando && (
        <ModalConfiguracion
          vista={vista}
          confirmada={confirmada}
          onCerrar={() => setConfigurando(false)}
          onGuardado={() => {
            setConfigurando(false);
            setAviso('Configuración guardada.');
            // El personal necesario depende de la configuración: se recalcula al guardar.
            void recurso.recargar();
          }}
        />
      )}
    </section>
  );
}
