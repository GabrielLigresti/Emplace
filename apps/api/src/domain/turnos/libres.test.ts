import type { FranjaRef } from '@pgim/shared';
import { empleadosLibres } from './libres';
import type { EmpleadoAsignable } from './turnos';

const ALMUERZO: FranjaRef = { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0 };
const CENA: FranjaRef = { id: 'f-cena', nombre: 'Cena', orden: 1 };
const horas = new Map([
  [ALMUERZO.id, 4],
  [CENA.id, 4],
]);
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

const consultar = (
  empleados: EmpleadoAsignable[],
  turnos: { empleadoId: string; fecha: string; franja: FranjaRef }[] = [],
  arquetipo: 'MOZO' | 'COCINERO' = 'MOZO',
) =>
  empleadosLibres({
    empleados,
    turnos,
    servicio: { fecha: FECHA, franjaId: CENA.id },
    arquetipo,
    horas,
  });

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
      [
        { empleadoId: 'a', fecha: '2026-11-02', franja: ALMUERZO },
        { empleadoId: 'a', fecha: '2026-11-03', franja: CENA },
      ],
    );
    expect(r.libres[0]!.horas).toBe(12);
  });

  it('informa los otros servicios del mismo día', () => {
    const r = consultar([emp('a')], [{ empleadoId: 'a', fecha: FECHA, franja: ALMUERZO }]);
    expect(r.libres[0]!.otrosServiciosDelDia).toEqual(['Almuerzo']);
  });

  it('el ya asignado a ese servicio no figura y cuenta como ocupado', () => {
    const r = consultar([emp('a')], [{ empleadoId: 'a', fecha: FECHA, franja: CENA }]);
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
});
