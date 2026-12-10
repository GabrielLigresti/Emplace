import { useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import { hoyArgentina, type SemanaEnCurso as SemanaEnCursoDatos } from '@pgim/shared';
import { Aviso, Vacio } from '../../../components/ui';
import { sumarDias } from '../../../lib/formato';
import { DetalleServicio } from './DetalleServicio';
import { GrillaServicios, useSeleccion } from './GrillaServicios';
import { useAsignacion } from './ModalAsignar';
import { Pendientes } from './Pendientes';
import {
  lineaPersonalCompleto,
  pendientesEnCurso,
  serviciosEnCurso,
  tituloDePendientes,
} from './servicios';

// La semana en curso: lo que ya pasó, lo que está pasando y lo que viene.
export function SemanaEnCurso({
  semana,
  onRecargar,
}: {
  semana: SemanaEnCursoDatos;
  // Vuelve a pedir la semana sin mostrar «cargando».
  onRecargar(): Promise<void>;
}) {
  const servicios = useMemo(() => serviciosEnCurso(semana), [semana]);
  const sel = useSeleccion(servicios, 'actual');
  // Los turnos asignados acá se publican enseguida: solo se asigna con la semana confirmada.
  const asignar = useAsignacion({ sel, publicado: true, onRecargar });
  const pendientes = useMemo(() => pendientesEnCurso(semana), [semana]);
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

  // Sin confirmar o sin planificación, `personal` llega vacío: no se sabe si el personal está
  // completo, y no hay turnos para asignar.
  const estadoPlan = semana.planificacion?.estado ?? null;
  const confirmada = estadoPlan === 'CONFIRMADA';
  const hayPorVenir = servicios.some((s) => s.estado === 'POR_VENIR');

  return (
    <div className="grid gap-4">
      {hayPorVenir && !confirmada && (
        <Aviso tono="info">
          {estadoPlan === null
            ? 'Esta semana no tiene turnos planificados.'
            : 'Los turnos de esta semana no se confirmaron, así que el personal no los ve.'}
        </Aviso>
      )}
      {hayPorVenir && (
        <Pendientes
          titulo={tituloDePendientes('actual', confirmada)}
          pendientes={pendientes}
          linea={lineaPersonalCompleto({
            servicios,
            vista: 'actual',
            hayPendientes: pendientes.length > 0,
            personalConocido: confirmada,
          })}
          puedeAsignar={asignar.puedeAsignar}
          puedeVerStock={asignar.puedeVerStock}
          onAsignar={asignar.pedir}
        />
      )}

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
            detalleMovil={(s) => (
              <DetalleServicio servicio={s} insertado accionPersonal={asignar.accionPersonal} />
            )}
            leyenda={['Ya reservados o atendidos', 'Total estimado o previsto']}
            pie={<p>Los servicios por venir se recalculan al abrir la pantalla.</p>}
          />
        </div>
        {sel.servicio && (
          <DetalleServicio servicio={sel.servicio} accionPersonal={asignar.accionPersonal} />
        )}
      </div>
      {asignar.modal}
    </div>
  );
}
