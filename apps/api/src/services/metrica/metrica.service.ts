import {
  abreEl,
  DIAS_SEMANA,
  administraModulo,
  errorDePeriodo,
  hoyArgentina,
  periodoAnterior,
  resolverPeriodo,
  type CodigoPermiso,
  type ConsultaMetricas,
  type DiaSemana,
  type FranjaRef,
  type Metricas,
  type PlatoVendido,
  type ResumenPeriodo,
  type VentaDia,
  type Referencia,
} from '@pgim/shared';
import { capacidadDeFranja, horasDeFranja } from '../../domain/capacidad/capacidad';
import { diaOperativoDe, fechaDe, sumarDias } from '../../domain/franjas/franjas';
import {
  progresoDatos,
  semanaSiguiente,
  servicioDeReserva,
} from '../../domain/pronostico/pronostico';
import { AppError } from '../../lib/errors';
import {
  aperturaRepository,
  type AperturaRepository,
} from '../../repositories/apertura.repository';
import { metricaRepository, type MetricaRepository } from '../../repositories/metrica.repository';

export interface ContextoMetricas {
  restauranteId: string;
  permisos: readonly CodigoPermiso[];
  // Sucursales asignadas al usuario en Personal.
  sucursales: Referencia[];
}

const aCentavos = (monto: number) => Math.round(monto * 100);
const deCentavos = (centavos: number) => centavos / 100;
const redondear = (n: number, decimales: number) => {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
};
const porcentaje = (cubiertos: number, capacidad: number) =>
  capacidad > 0 ? redondear((cubiertos / capacidad) * 100, 1) : null;

function diasDelPeriodo(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) dias.push(d);
  return dias;
}

// Métricas del gerente (CU-19): solo lectura, nunca genera pronósticos. El
// alcance por sucursal se decide acá; los repositorios reciben la lista resuelta.
export function createMetricaService(repo: MetricaRepository, apertura: AperturaRepository) {
  async function alcanceDe(ctx: ContextoMetricas) {
    const todas = administraModulo(ctx.permisos, 'sucursal');
    const sucursales = todas ? await repo.sucursalesActivas(ctx.restauranteId) : ctx.sucursales;
    const etiquetaTotal =
      sucursales.length < 2 ? null : todas ? 'Todas las sucursales' : 'Mis sucursales';
    return { sucursales, etiquetaTotal } as const;
  }

  async function ocupacion(
    ctx: ContextoMetricas,
    ids: string[],
    desde: string,
    hastaPedido: string,
    ahora: Date,
  ): Promise<ResumenPeriodo['ocupacion']> {
    // Solo cuentan los días ya cerrados: hoy y el futuro no tienen reservas
    // finalizadas y bajarían el porcentaje.
    const ayer = sumarDias(hoyArgentina(ahora), -1);
    const hasta = hastaPedido < ayer ? hastaPedido : ayer;
    if (desde > hasta) return { porcentaje: null, porFranja: [] };
    const dias = diasDelPeriodo(desde, hasta);
    // Los servicios son de cada sucursal: para el total de varias se juntan por
    // nombre (sin distinguir mayúsculas) y queda la referencia de la primera.
    const claveDe = (f: FranjaRef) => f.nombre.trim().toLocaleLowerCase('es');
    const refs = new Map<string, FranjaRef>();
    const cubiertos = new Map<string, number>();
    const capacidad = new Map<string, number>();
    for (const s of await repo.datosDeOcupacion(ctx.restauranteId, ids, desde, hasta)) {
      // Un día cerrado tiene capacidad 0: no entra en el denominador.
      const diasAbiertos = dias.filter((d) => abreEl(s.diasCierre, d)).length;
      for (const h of s.horarios) {
        const clave = claveDe(h);
        const porDia = capacidadDeFranja(s.capacidadesMesas, horasDeFranja(h));
        if (!refs.has(clave)) refs.set(clave, { id: h.id, nombre: h.nombre, orden: h.orden });
        capacidad.set(clave, (capacidad.get(clave) ?? 0) + porDia * diasAbiertos);
        cubiertos.set(clave, cubiertos.get(clave) ?? 0);
      }
      for (const r of s.reservas) {
        const servicio = servicioDeReserva(r.inicio, s.horarios);
        if (!servicio || servicio.fecha < desde || servicio.fecha > hasta) continue;
        if (!abreEl(s.diasCierre, servicio.fecha)) continue;
        const clave = claveDe(servicio.franja);
        cubiertos.set(clave, (cubiertos.get(clave) ?? 0) + r.cantidadPersonas);
      }
    }
    const suma = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
    return {
      porcentaje: porcentaje(suma(cubiertos), suma(capacidad)),
      porFranja: [...refs]
        .sort(([, a], [, b]) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'))
        .map(([clave, franja]) => ({
          franja,
          porcentaje: porcentaje(cubiertos.get(clave) ?? 0, capacidad.get(clave) ?? 0),
        })),
    };
  }

  async function proyeccion(
    ctx: ContextoMetricas,
    seleccion: Referencia[],
    ahora: Date,
  ): Promise<Metricas['proyeccion']> {
    const { desde: semanaDesde } = semanaSiguiente(ahora);
    const ayer = sumarDias(fechaDe(ahora), -1);
    let total = 0;
    const excluidas: Metricas['proyeccion']['excluidas'] = [];
    const sinPronostico: string[] = [];
    for (const s of seleccion) {
      const config = await apertura.obtenerConfiguracion(ctx.restauranteId, s.id);
      if (!config) continue;
      const historial = await apertura.historial(ctx.restauranteId, s.id);
      let inicio: string | null = null;
      for (const r of historial.reservas) {
        const servicio = servicioDeReserva(r.inicio, historial.horarios);
        if (servicio && servicio.fecha <= ayer && (inicio === null || servicio.fecha < inicio)) {
          inicio = servicio.fecha;
        }
      }
      const progreso = progresoDatos(inicio, ayer, config.semanasHistoricoMinimo);
      if (!progreso.suficiente) {
        excluidas.push({ sucursal: s.nombre, semanas: progreso.semanas, minimo: progreso.minimo });
        continue;
      }
      const filas = await apertura.pronosticosDeSemana(ctx.restauranteId, s.id, semanaDesde);
      // Un pronóstico viejo de un día que la sucursal ya no abre no suma.
      const abiertas = filas.filter((f) => abreEl(historial.diasCierre, f.fecha));
      if (abiertas.length === 0) sinPronostico.push(s.nombre);
      for (const f of abiertas) total += aCentavos(f.ingresoEstimado);
    }
    return { total: deCentavos(total), semanaDesde, excluidas, sinPronostico };
  }

  // Todo lo que depende del período: resumen, ventas por día, platos y merma.
  // `hayPagos` dice si el rango tuvo pagos aprobados (punto de comparación).
  async function calcularPeriodo(
    ctx: ContextoMetricas,
    ids: string[],
    desde: string,
    hasta: string,
    ahora: Date,
  ) {
    const r = ctx.restauranteId;
    // Sin sucursales no hay nada que consultar: ceros y listas vacías.
    const [pagos, lineas, merma] = ids.length
      ? await Promise.all([
          repo.pagosAprobados(r, ids, desde, hasta),
          repo.lineasEntregadas(r, ids, desde, hasta),
          repo.mermaPorMotivo(r, ids, desde, hasta),
        ])
      : [[], [], []];
    const costos = await repo.costosDePlatos(
      r,
      lineas.map((l) => l.itemMenuId),
    );

    const porDiaCentavos = new Map<string, number>();
    for (const p of pagos) {
      const dia = diaOperativoDe(p.fecha);
      porDiaCentavos.set(dia, (porDiaCentavos.get(dia) ?? 0) + aCentavos(p.monto));
    }
    const totalVentas = [...porDiaCentavos.values()].reduce((a, b) => a + b, 0);
    const porDia: VentaDia[] = [...porDiaCentavos]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([fecha, monto]) => ({ fecha, monto: deCentavos(monto) }));

    const platos: PlatoVendido[] = lineas.map((l) => {
      const costo = costos.get(l.itemMenuId) ?? null;
      const precioPromedio = l.unidades > 0 ? l.ingresos / l.unidades : 0;
      return {
        itemMenuId: l.itemMenuId,
        nombre: l.nombre,
        categoria: l.categoria,
        unidades: l.unidades,
        precioPromedio: redondear(precioPromedio, 2),
        costo: costo === null ? null : redondear(costo, 2),
        margenUnitario: costo === null ? null : redondear(precioPromedio - costo, 2),
        margenTotal: costo === null ? null : redondear(l.ingresos - costo * l.unidades, 2),
      };
    });
    platos.sort((a, b) => b.unidades - a.unidades || a.nombre.localeCompare(b.nombre));

    const conCosto = platos.filter((p) => p.margenTotal !== null);
    const margen = conCosto.length
      ? redondear(conCosto.reduce((suma, p) => suma + aCentavos(p.margenTotal ?? 0), 0) / 100, 2)
      : null;
    const totalMerma = merma.reduce((suma, m) => suma + m.valor, 0);

    const resumen: ResumenPeriodo = {
      ventas: deCentavos(totalVentas),
      margen,
      platosSinCosto: platos.length - conCosto.length,
      diasConVentas: porDiaCentavos.size,
      merma: redondear(totalMerma, 2),
      ocupacion: ids.length
        ? await ocupacion(ctx, ids, desde, hasta, ahora)
        : { porcentaje: null, porFranja: [] },
    };
    return {
      resumen,
      porDia,
      platos,
      mermaPorMotivo: merma
        .map((m) => ({ motivo: m.motivo, valor: redondear(m.valor, 2) }))
        .sort((a, b) => b.valor - a.valor),
      hayPagos: pagos.length > 0,
    };
  }

  return {
    async consultar(
      ctx: ContextoMetricas,
      consulta: ConsultaMetricas,
      ahora: Date,
    ): Promise<Metricas> {
      const periodo = resolverPeriodo(consulta, hoyArgentina(ahora));
      const errorPeriodo = errorDePeriodo(periodo.desde, periodo.hasta);
      if (errorPeriodo) throw new AppError(400, errorPeriodo);

      const alcance = await alcanceDe(ctx);
      let seleccion = alcance.sucursales;
      if (consulta.sucursalId) {
        const elegida = alcance.sucursales.find((s) => s.id === consulta.sucursalId);
        if (!elegida) throw new AppError(403, 'No tenés acceso a esa sucursal');
        seleccion = [elegida];
      }
      const ids = seleccion.map((s) => s.id);
      const anterior = periodoAnterior(periodo.desde, periodo.hasta);
      const [cierres, actual, previo] = await Promise.all([
        ids.length ? repo.diasCierreDe(ctx.restauranteId, ids) : Promise.resolve([]),
        calcularPeriodo(ctx, ids, periodo.desde, periodo.hasta, ahora),
        calcularPeriodo(ctx, ids, anterior.desde, anterior.hasta, ahora),
      ]);
      const cierreDe = (id: string): DiaSemana[] =>
        cierres.find((c) => c.sucursalId === id)?.diasCierre ?? [];
      // El total cierra un día solo si cierran todas las sucursales de la selección.
      const diasCierre = ids.length
        ? DIAS_SEMANA.filter((d) => ids.every((id) => cierreDe(id).includes(d)))
        : [];

      // Desglose: una tanda de consultas por sucursal y período. Si el total
      // pasa a ser lento, acá es donde se agrupa en el repositorio.
      let porSucursal: Metricas['porSucursal'] = null;
      if (alcance.etiquetaTotal !== null && !consulta.sucursalId) {
        porSucursal = await Promise.all(
          seleccion.map(async (s) => {
            const [act, ant] = await Promise.all([
              calcularPeriodo(ctx, [s.id], periodo.desde, periodo.hasta, ahora),
              calcularPeriodo(ctx, [s.id], anterior.desde, anterior.hasta, ahora),
            ]);
            return {
              sucursal: s,
              actual: act.resumen,
              anterior: ant.hayPagos ? ant.resumen : null,
              porDia: act.porDia,
              diasCierre: DIAS_SEMANA.filter((d) => cierreDe(s.id).includes(d)),
            };
          }),
        );
      }

      return {
        periodo,
        periodoAnterior: anterior,
        alcance: { sucursales: alcance.sucursales, etiquetaTotal: alcance.etiquetaTotal },
        resumen: { actual: actual.resumen, anterior: previo.hayPagos ? previo.resumen : null },
        ventas: { porDia: actual.porDia, porDiaAnterior: previo.porDia },
        diasCierre,
        porSucursal,
        platos: actual.platos,
        merma: { porMotivo: actual.mermaPorMotivo },
        proyeccion: await proyeccion(ctx, seleccion, ahora),
      };
    },
  };
}

export const metricaService = createMetricaService(metricaRepository, aperturaRepository);
