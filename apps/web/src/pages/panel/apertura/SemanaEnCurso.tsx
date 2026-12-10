import { useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import { hoyArgentina, type SemanaEnCurso as SemanaEnCursoDatos } from '@pgim/shared';
import { Vacio } from '../../../components/ui';
import { sumarDias } from '../../../lib/formato';
import { DetalleServicio } from './DetalleServicio';
import { GrillaServicios, useSeleccion } from './GrillaServicios';
import { serviciosEnCurso } from './servicios';

// La semana en curso: lo que ya pasó, lo que está pasando y lo que viene.
export function SemanaEnCurso({ semana }: { semana: SemanaEnCursoDatos }) {
  const servicios = useMemo(() => serviciosEnCurso(semana), [semana]);
  const sel = useSeleccion(servicios, 'actual');
  const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(semana.semanaDesde, i));
  const hoy = hoyArgentina(new Date());

  if (servicios.length === 0) {
    return (
      <Vacio
        icono={TrendingUp}
        titulo="La sucursal no tiene servicios esta semana."
        texto="Configurá los servicios de la sucursal para ver la semana."
      />
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="grid min-w-0 gap-4">
          <GrillaServicios
            servicios={servicios}
            fechas={fechas}
            franjas={semana.franjas}
            diasCierre={semana.diasCierre}
            hoy={hoy}
            elegida={sel.elegida}
            onElegir={sel.elegir}
            abierta={sel.abierta}
            onAbrir={sel.abrir}
            detalleMovil={(s) => <DetalleServicio servicio={s} insertado />}
            leyenda={['Ya reservados o atendidos', 'Total estimado o previsto']}
            pie={<p>Los servicios por venir se recalculan al abrir la pantalla.</p>}
          />
        </div>
        {sel.servicio && <DetalleServicio servicio={sel.servicio} />}
      </div>
    </div>
  );
}
