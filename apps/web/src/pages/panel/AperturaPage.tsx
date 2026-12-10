import { useState } from 'react';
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
import { api } from '../../lib/api';
import { sumarDias } from '../../lib/formato';
import { useRecurso } from '../../lib/useRecurso';
import { ModalConfiguracion } from './apertura/ModalConfiguracion';
import { ModalConfirmar, ModalRegenerar } from './apertura/ModalesPlanificacion';
import { SemanaEnCurso } from './apertura/SemanaEnCurso';
import { SemanaSiguiente } from './apertura/SemanaSiguiente';
import { diaMinuscula } from './apertura/semana';

type Vista = 'actual' | 'siguiente';

// Asistente de apertura de la sucursal de trabajo (CU-09): la semana que viene, que se
// planifica y se confirma, y la semana en curso.
export function AperturaPage() {
  const [params, setParams] = useSearchParams();
  const vista: Vista = params.get('semana') === 'actual' ? 'actual' : 'siguiente';
  // Cada vista pide solo su recurso.
  const siguiente = useRecurso<AsistenteApertura>(
    vista === 'siguiente' ? '/apertura/pronostico' : null,
  );
  const actual = useRecurso<SemanaEnCursoDatos>(
    vista === 'actual' ? '/apertura/semana-en-curso' : null,
  );
  const [configurando, setConfigurando] = useState(false);
  const [regenerando, setRegenerando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const { sesion } = useSesion();
  const puedePlanificar = sesion?.permisos.includes('turno.planificar') ?? false;
  const [aviso, setAviso] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState<AsistenteApertura | null>(null);

  const asistente = vista === 'siguiente' ? (nuevo ?? siguiente.datos) : null;
  const semana = vista === 'actual' ? actual.datos : null;
  const recurso = vista === 'siguiente' ? siguiente : actual;

  const desde = asistente?.semanaDesde ?? semana?.semanaDesde ?? null;
  const plan = asistente?.planificacion ?? null;
  // Con la semana confirmada la pantalla queda en modo lectura.
  const editable = puedePlanificar && plan?.estado !== 'CONFIRMADA';
  const confirmada = plan?.estado === 'CONFIRMADA';
  // Con reservas nuevas, Regenerar se muestra en el aviso y no en el encabezado.
  const nuevas = (asistente?.reservasNuevas ?? 0) > 0;

  function cambiarVista(v: Vista) {
    setParams(v === 'actual' ? { semana: 'actual' } : {}, { replace: true });
    setNuevo(null);
    setAviso(null);
  }

  // Otra sesión confirmó o regeneró la semana (409) o la planificación ya no
  // existe (404): se cierra el modal y se recarga lo vigente.
  async function alCambiarLaSemana() {
    setConfirmando(false);
    setRegenerando(false);
    try {
      setNuevo(await api<AsistenteApertura>('/apertura/pronostico'));
    } catch {
      siguiente.recargar();
    }
    setAviso('La semana cambió. Revisala antes de confirmar.');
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
          <div className="flex flex-wrap items-center gap-2">
            {plan && <Estado entidad="planificacion" valor={plan.estado} />}
            <Boton variante="secundario" onClick={() => setConfigurando(true)}>
              <Settings2 aria-hidden className="size-4" />
              Configuración
            </Boton>
            {editable && plan && !nuevas && (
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
      {aviso && (
        <div className="mb-3">
          <Aviso tono="ok">{aviso}</Aviso>
        </div>
      )}
      {!asistente && !semana && (
        <div className="grid gap-4">
          <div className="md:w-fit">{selector}</div>
          <EstadoCarga cargando={recurso.cargando} error={recurso.error} />
        </div>
      )}
      {asistente && (
        <SemanaSiguiente
          asistente={asistente}
          selector={selector}
          puedeRegenerar={editable}
          onRegenerar={() => setRegenerando(true)}
        />
      )}
      {semana && <SemanaEnCurso semana={semana} selector={selector} />}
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
