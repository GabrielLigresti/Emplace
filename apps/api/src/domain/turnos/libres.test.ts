import type { FranjaRef } from '@pgim/shared';
import { empleadosLibres, type TurnoPropio } from './libres';
import type { EmpleadoAsignable } from './turnos';

const ALMUERZO: FranjaRef = { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0 };
const CENA: FranjaRef = { id: 'f-cena', nombre: 'Cena', orden: 1 };
const horarios = [
  { id: ALMUERZO.id, horaInicio: '12:00', horaFin: '16:00' },
  { id: CENA.id, horaInicio: '20:00', horaFin: '00:00' },
];
const FECHA = '2026-11-05';

function emp(id: string, extra: Partial<EmpleadoAsignable> = {}): EmpleadoAsignable {
  return {
    id,
    nombre: `Mozo ${id}`,
    arquetipo: 'MOZO',
    horasSemanalesMax: 48,
    horasYaAsignadas: 0,
    ocupado: new Set(),
    ...extra,
  };
}

// Un turno propio con el horario de su franja.
const turno = (empleadoId: string, fecha: string, franja: FranjaRef): TurnoPropio => ({
  empleadoId,
  fecha,
  franja,
  ...horarios.find((h) => h.id === franja.id)!,
});

const consultar = (
  empleados: EmpleadoAsignable[],
  turnos: TurnoPropio[] = [],
  arquetipo: 'MOZO' | 'COCINERO' = 'MOZO',
  servicio = { fecha: FECHA, franjaId: CENA.id },
  activos = horarios,
) => empleadosLibres({ empleados, turnos, servicio, arquetipo, horarios: activos });

describe('empleadosLibres', () => {
  it('sin turnos figura con 0 horas', () => {
    expect(consultar([emp('a')])).toEqual({
      libres: [
        { empleadoId: 'a', nombre: 'Mozo a', horas: 0, horasMax: 48, otrosServiciosDelDia: [] },
      ],
      ocupados: 0,
      sinHoras: 0,
    });
  });

  it('suma los turnos propios a las horas de otras sucursales', () => {
    const r = consultar(
      [emp('a', { horasYaAsignadas: 4 })],
      [turno('a', '2026-11-02', ALMUERZO), turno('a', '2026-11-03', CENA)],
    );
    expect(r.libres[0]!.horas).toBe(12);
  });

  it('informa los otros servicios del mismo día', () => {
    const r = consultar([emp('a')], [turno('a', FECHA, ALMUERZO)]);
    expect(r.libres[0]!.otrosServiciosDelDia).toEqual(['Almuerzo']);
  });

  it('el ya asignado a ese servicio no figura y cuenta como ocupado', () => {
    const r = consultar([emp('a')], [turno('a', FECHA, CENA)]);
    expect(r).toEqual({ libres: [], ocupados: 1, sinHoras: 0 });
  });

  it('el ocupado en otra sucursal a esa hora no figura', () => {
    const r = consultar([emp('a', { ocupado: new Set([`${FECHA}|${CENA.id}`]) })]);
    expect(r).toEqual({ libres: [], ocupados: 1, sinHoras: 0 });
  });

  it('con 48 de 48 horas no figura; con 44 de 48 sí', () => {
    const r = consultar([emp('a', { horasYaAsignadas: 48 }), emp('b', { horasYaAsignadas: 44 })]);
    expect(r.libres.map((l) => l.empleadoId)).toEqual(['b']);
    expect(r.sinHoras).toBe(1);
  });

  it('un cocinero no figura ni se cuenta al pedir mozos', () => {
    const r = consultar([emp('c', { arquetipo: 'COCINERO', horasYaAsignadas: 48 })]);
    expect(r).toEqual({ libres: [], ocupados: 0, sinHoras: 0 });
  });

  it('ordena por menos horas y después por nombre', () => {
    const r = consultar([
      emp('a', { nombre: 'Zoe', horasYaAsignadas: 8 }),
      emp('b', { nombre: 'Ana' }),
      emp('c', { nombre: 'Beto' }),
    ]);
    expect(r.libres.map((l) => l.nombre)).toEqual(['Ana', 'Beto', 'Zoe']);
  });

  describe('un turno en una franja dada de baja', () => {
    // «Cena» se dio de baja y se creó «Noche» en el mismo horario.
    const CENA_VIEJA: FranjaRef = { id: 'f-cena-vieja', nombre: 'Cena', orden: 1 };
    const NOCHE: FranjaRef = { id: 'f-noche', nombre: 'Noche', orden: 2 };
    const activos = [horarios[0]!, { id: NOCHE.id, horaInicio: '20:00', horaFin: '00:00' }];
    const enCenaVieja = (empleadoId: string, fecha = FECHA): TurnoPropio => ({
      empleadoId,
      fecha,
      franja: CENA_VIEJA,
      horaInicio: '20:00',
      horaFin: '00:00',
    });
    const noche = { fecha: FECHA, franjaId: NOCHE.id };

    it('sigue ocupando el mismo horario', () => {
      const r = consultar([emp('a')], [enCenaVieja('a')], 'MOZO', noche, activos);
      expect(r).toEqual({ libres: [], ocupados: 1, sinHoras: 0 });
    });

    it('suma sus horas', () => {
      const r = consultar([emp('a')], [enCenaVieja('a', '2026-11-03')], 'MOZO', noche, activos);
      expect(r.libres[0]!.horas).toBe(4);
      const tope = consultar(
        [emp('b', { horasSemanalesMax: 6 })],
        [enCenaVieja('b', '2026-11-03')],
        'MOZO',
        noche,
        activos,
      );
      expect(tope).toEqual({ libres: [], ocupados: 0, sinHoras: 1 });
    });
  });
});
