import { useState, type FormEvent } from 'react';
import { configuracionAperturaSchema, type ConfiguracionApertura } from '@pgim/shared';
import {
  Aviso,
  Boton,
  Campo,
  EstadoCarga,
  Modal,
  claseInput,
  propsDecimal,
} from '../../../components/ui';
import { aNumero } from '../../../lib/formato';
import { useGuardar } from '../../../lib/useGuardar';
import { useRecurso } from '../../../lib/useRecurso';
import { textoConfiguracion, type VistaSemana } from './servicios';

type CampoConfiguracion = keyof ConfiguracionApertura;

export function ModalConfiguracion({
  vista,
  confirmada,
  onCerrar,
  onGuardado,
}: {
  vista: VistaSemana;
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
          vista={vista}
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
  vista,
  confirmada,
  inicial,
  onCerrar,
  onGuardado,
}: {
  vista: VistaSemana;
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
      <p className="text-sm text-meta">{textoConfiguracion(vista, confirmada)}</p>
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
