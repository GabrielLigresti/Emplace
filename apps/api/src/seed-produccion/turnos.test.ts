import { horasDeFranja } from '../domain/capacidad/capacidad';
import { crearAzar, uuidDesde } from './azar';
import type { EmpleadoGenerado } from './personas';
import { diasDelHistorial, fechaAMs, instanteBA, sumarDias } from './reloj';
import {
  claveDiaFranja,
  crearUsoEmpleados,
  cubiertosPorDiaFranja,
  generarTurnos,
  HORAS_SEMANALES_MAX,
  type EntradaTurnos,
} from './turnos';

const HOY = '2026-11-27';
const HORARIOS = [
  { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0, horaInicio: '12:00', horaFin: '16:00' },
  { id: 'f-cena', nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' },
] as const;

// 26 lunes seguidos, el último dentro del historial.
const SEMANAS = Array.from({ length: 26 }, (_, i) => sumarDias('2026-06-01', i * 7));

function plantel(azar: ReturnType<typeof crearAzar>, mozos: number, cocineros: number) {
  const nuevo = (arquetipo: EmpleadoGenerado['arquetipo']): EmpleadoGenerado => ({
    id: uuidDesde(azar),
    email: `x${azar.entero(0, 1e9)}@x.com`,
    nombreCompleto: 'Persona Ficticia',
    rol: arquetipo === 'MOZO' ? 'Mozo' : 'Cocinero',
    sucursales: [0],
    arquetipo,
  });
  return [
    ...Array.from({ length: mozos }, () => nuevo('MOZO')),
    ...Array.from({ length: cocineros }, () => nuevo('COCINERO')),
  ];
}

function cubiertos(azar: ReturnType<typeof crearAzar>): Map<string, number> {
  const mapa = new Map<string, number>();
  for (const fecha of diasDelHistorial(HOY)) {
    const dia = new Date(fechaAMs(fecha)).getUTCDay();
    const fuerte = dia === 5 || dia === 6 ? 2 : 1;
    mapa.set(claveDiaFranja(fecha, 'f-almuerzo'), azar.entero(6, 14) * (dia === 0 ? 2 : 1));
    mapa.set(claveDiaFranja(fecha, 'f-cena'), azar.entero(10, 24) * fuerte);
  }
  // De hoy al domingo de la semana en curso el orquestador copia los cubiertos del mismo día de
  // la semana anterior (no hay historial de esos días).
  for (let f = HOY; f < sumarDias(SEMANAS[SEMANAS.length - 1]!, 7); f = sumarDias(f, 1)) {
    for (const franja of ['f-almuerzo', 'f-cena']) {
      const previo = mapa.get(claveDiaFranja(sumarDias(f, -7), franja));
      if (previo !== undefined) mapa.set(claveDiaFranja(f, franja), previo);
    }
  }
  return mapa;
}

function entrada(azar: ReturnType<typeof crearAzar>, extra: Partial<EntradaTurnos> = {}) {
  return {
    sucursalId: uuidDesde(azar),
    hoy: HOY,
    semanas: SEMANAS,
    empleados: plantel(azar, 7, 4),
    cubiertosPorDiaFranja: cubiertos(azar),
    horarios: [...HORARIOS],
    ...extra,
  } satisfies EntradaTurnos;
}

describe('generarTurnos', () => {
  it('arma 26 planificaciones CONFIRMADA confirmadas antes de la semana', () => {
    const { planificaciones } = generarTurnos(crearAzar(1), entrada(crearAzar(2)));
    expect(planificaciones).toHaveLength(26);
    for (const p of planificaciones) {
      expect(p.estado).toBe('CONFIRMADA');
      expect(new Date(p.confirmadaEn as Date).getTime()).toBeLessThan(
        new Date(p.semanaDesde as Date).getTime(),
      );
      expect((p.generadaEn as Date).getTime()).toBeLessThan((p.confirmadaEn as Date).getTime());
    }
  });

  it('no repite empleado en fecha y franja ni pasa sus horas semanales', () => {
    const azar = crearAzar(3);
    const e = entrada(azar);
    const { turnos, planificaciones } = generarTurnos(azar, e);
    const horas = new Map(e.horarios.map((h) => [h.id, horasDeFranja(h)]));
    const vistos = new Set<string>();
    const porSemana = new Map<string, number>();
    const lunesDe = new Map(
      planificaciones.map((p) => [p.id, (p.semanaDesde as Date).toISOString().slice(0, 10)]),
    );
    for (const t of turnos) {
      const fecha = (t.fecha as Date).toISOString().slice(0, 10);
      const clave = `${t.empleadoId}|${fecha}|${t.franjaId}`;
      expect(vistos.has(clave)).toBe(false);
      vistos.add(clave);
      const semana = `${t.empleadoId}|${lunesDe.get(t.planificacionId)}`;
      porSemana.set(semana, (porSemana.get(semana) ?? 0) + horas.get(t.franjaId)!);
    }
    expect(turnos.length).toBeGreaterThan(0);
    for (const h of porSemana.values()) expect(h).toBeLessThanOrEqual(HORAS_SEMANALES_MAX);
  });

  it('comparte el uso entre sucursales: sin choques ni horas de más', () => {
    const azar = crearAzar(4);
    const compartidos = plantel(azar, 2, 0);
    const uso = crearUsoEmpleados();
    const a = generarTurnos(
      azar,
      entrada(azar, { empleados: [...compartidos, ...plantel(azar, 3, 3)], uso }),
    );
    const b = generarTurnos(
      azar,
      entrada(azar, { empleados: [...compartidos, ...plantel(azar, 2, 3)], uso }),
    );
    const vistos = new Set<string>();
    for (const t of [...a.turnos, ...b.turnos]) {
      const clave = `${t.empleadoId}|${(t.fecha as Date).toISOString()}|${t.franjaId}`;
      expect(vistos.has(clave)).toBe(false);
      vistos.add(clave);
    }
    for (const h of uso.horas.values()) expect(h).toBeLessThanOrEqual(HORAS_SEMANALES_MAX);
  });

  it('con ids de franja distintos por sucursal, nadie repite fecha con horarios superpuestos', () => {
    const azar = crearAzar(6);
    // Un solo mozo compartido y cenas de 20:00 a 00:00 en las dos sucursales.
    const compartido = plantel(azar, 1, 0);
    const otros = [
      { id: 'g-almuerzo', nombre: 'Almuerzo', orden: 0, horaInicio: '12:00', horaFin: '16:00' },
      { id: 'g-cena', nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' },
    ] as const;
    const cubiertosOtra = new Map<string, number>();
    for (const [k, v] of cubiertos(azar)) {
      const [fecha, franja] = k.split('|') as [string, string];
      cubiertosOtra.set(claveDiaFranja(fecha, franja === 'f-cena' ? 'g-cena' : 'g-almuerzo'), v);
    }
    const uso = crearUsoEmpleados();
    const a = generarTurnos(azar, entrada(azar, { empleados: compartido, uso }));
    const b = generarTurnos(
      azar,
      entrada(azar, {
        empleados: compartido,
        uso,
        horarios: [...otros],
        cubiertosPorDiaFranja: cubiertosOtra,
      }),
    );
    expect(a.turnos.length).toBeGreaterThan(0);
    expect(b.turnos.length).toBeGreaterThan(0);
    const franjas = new Map<string, string>([
      ['f-almuerzo', 'almuerzo'],
      ['f-cena', 'cena'],
      ['g-almuerzo', 'almuerzo'],
      ['g-cena', 'cena'],
    ]);
    const vistos = new Set<string>();
    for (const t of [...a.turnos, ...b.turnos]) {
      const clave = `${t.empleadoId}|${(t.fecha as Date).toISOString()}|${franjas.get(t.franjaId as string)}`;
      expect(vistos.has(clave)).toBe(false);
      vistos.add(clave);
    }
  });

  it('pone más mozos donde hay más cubiertos', () => {
    const azar = crearAzar(5);
    const e = entrada(azar, { empleados: plantel(azar, 12, 6) });
    const { turnos } = generarTurnos(azar, e);
    const mozos = new Set(e.empleados.filter((x) => x.arquetipo === 'MOZO').map((x) => x.id));
    const porSlot = new Map<string, number>();
    for (const t of turnos) {
      if (!mozos.has(t.empleadoId)) continue;
      const clave = claveDiaFranja((t.fecha as Date).toISOString().slice(0, 10), t.franjaId);
      porSlot.set(clave, (porSlot.get(clave) ?? 0) + 1);
    }
    const prom = (filtro: (c: number) => boolean): number => {
      const xs = [...porSlot].filter(([k]) => filtro(e.cubiertosPorDiaFranja.get(k) ?? 0));
      return xs.reduce((s, [, n]) => s + n, 0) / xs.length;
    };
    expect(prom((c) => c >= 25)).toBeGreaterThan(prom((c) => c <= 12));
  });

  it('genera 0 a 3 alertas por mes y sucursal, casi todas resueltas, dentro del historial', () => {
    let total = 0;
    let resueltas = 0;
    const tipos = new Set<string>();
    for (let s = 0; s < 12; s++) {
      const azar = crearAzar(100 + s);
      const { alertas, planificaciones } = generarTurnos(azar, entrada(azar));
      const lunesDe = new Map(
        planificaciones.map((p) => [p.id, (p.semanaDesde as Date).toISOString().slice(0, 7)]),
      );
      const porMes = new Map<string, number>();
      for (const a of alertas) {
        tipos.add(a.tipo);
        expect(a.tipo).toBe('FALTANTE_PERSONAL');
        const fecha = (a.fechaServicio as Date).toISOString().slice(0, 10);
        // Solo la semana en curso (de hoy al domingo) puede tener fechas desde hoy.
        expect(fecha < sumarDias(SEMANAS[SEMANAS.length - 1]!, 7)).toBe(true);
        const mes = lunesDe.get(a.planificacionId as string)!;
        porMes.set(mes, (porMes.get(mes) ?? 0) + 1);
        total++;
        if (a.resuelta) resueltas++;
      }
      for (const n of porMes.values()) expect(n).toBeLessThanOrEqual(3);
    }
    expect(tipos).toEqual(new Set(['FALTANTE_PERSONAL']));
    expect(total).toBeGreaterThan(20);
    expect(resueltas / total).toBeGreaterThan(0.8);
    expect(resueltas / total).toBeLessThan(0.98);
  });

  it('un faltante de un servicio de hoy en adelante nunca está resuelto', () => {
    let futuras = 0;
    for (let s = 0; s < 60; s++) {
      const azar = crearAzar(500 + s);
      const { alertas } = generarTurnos(azar, entrada(azar));
      for (const a of alertas) {
        const fecha = (a.fechaServicio as Date).toISOString().slice(0, 10);
        if (fecha >= HOY) {
          futuras++;
          expect(a.resuelta).toBe(false);
        }
      }
    }
    expect(futuras).toBeGreaterThan(0);
  });

  it('es determinista', () => {
    const a = generarTurnos(crearAzar(9), entrada(crearAzar(8)));
    const b = generarTurnos(crearAzar(9), entrada(crearAzar(8)));
    expect(a).toEqual(b);
  });
});

describe('cubiertosPorDiaFranja', () => {
  it('suma las personas por día y franja de servicio, sin las canceladas ni otras sucursales', () => {
    const sucursal = { id: 's1', horarios: [...HORARIOS] };
    const mapa = cubiertosPorDiaFranja(
      [
        {
          sucursalId: 's1',
          inicio: instanteBA('2026-11-20', '12:00'),
          cantidadPersonas: 3,
          estado: 'FINALIZADA',
        },
        {
          sucursalId: 's1',
          inicio: instanteBA('2026-11-20', '15:00'),
          cantidadPersonas: 2,
          estado: 'VENCIDA',
        },
        {
          sucursalId: 's1',
          inicio: instanteBA('2026-11-20', '21:00'),
          cantidadPersonas: 4,
          estado: 'FINALIZADA',
        },
        {
          sucursalId: 's1',
          inicio: instanteBA('2026-11-20', '23:00'),
          cantidadPersonas: 2,
          estado: 'FINALIZADA',
        },
        {
          sucursalId: 's1',
          inicio: instanteBA('2026-11-20', '21:00'),
          cantidadPersonas: 9,
          estado: 'CANCELADA',
        },
        {
          sucursalId: 's2',
          inicio: instanteBA('2026-11-20', '21:00'),
          cantidadPersonas: 7,
          estado: 'FINALIZADA',
        },
      ],
      sucursal,
    );
    expect(mapa.get('2026-11-20|f-almuerzo')).toBe(5);
    expect(mapa.get('2026-11-20|f-cena')).toBe(6);
    expect(mapa.size).toBe(2);
  });
});
