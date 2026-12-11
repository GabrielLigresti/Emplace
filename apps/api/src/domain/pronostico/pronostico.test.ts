import type { FranjaRef } from '@pgim/shared';
import {
  ingresoEstimado,
  lunesDeSemana,
  semanaSiguiente,
  semanasCompletas,
  servicioDeReserva,
  type HorarioServicioDatos,
} from './pronostico';

const HORARIOS: HorarioServicioDatos[] = [
  { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0, horaInicio: '12:00', horaFin: '16:00' },
  { id: 'f-cena', nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' },
];
const ALMUERZO: FranjaRef = { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0 };
const CENA: FranjaRef = { id: 'f-cena', nombre: 'Cena', orden: 1 };

// Hora local de Argentina (UTC−3) de una fecha, como instante UTC.
const local = (fecha: string, hora: number, minuto = 0) => {
  const [a, m, d] = fecha.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d, hora + 3, minuto));
};

describe('servicioDeReserva', () => {
  it('una cena de las 23:00 locales (02:00 UTC del día siguiente) es del día local', () => {
    const inicio = new Date('2026-11-03T02:00:00.000Z');

    expect(servicioDeReserva(inicio, HORARIOS)).toEqual({ fecha: '2026-11-02', franja: CENA });
  });

  it('el almuerzo se ubica por la hora local y el fin del intervalo no entra', () => {
    expect(servicioDeReserva(local('2026-11-02', 12), HORARIOS)).toEqual({
      fecha: '2026-11-02',
      franja: ALMUERZO,
    });
    expect(servicioDeReserva(local('2026-11-02', 16), HORARIOS)).toBeNull();
  });

  it('una reserva a las 17:00 no cae en ninguna franja', () => {
    expect(servicioDeReserva(local('2026-11-02', 17), HORARIOS)).toBeNull();
  });

  it('con una cena que cruza la medianoche, las 00:30 son del servicio del día anterior', () => {
    const horarios: HorarioServicioDatos[] = [
      { id: 'f-cena', nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '01:00' },
    ];

    expect(servicioDeReserva(local('2026-11-03', 0, 30), horarios)).toEqual({
      fecha: '2026-11-02',
      franja: CENA,
    });
    expect(servicioDeReserva(local('2026-11-02', 21), horarios)).toEqual({
      fecha: '2026-11-02',
      franja: CENA,
    });
    expect(servicioDeReserva(local('2026-11-03', 1), horarios)).toBeNull();
  });
});

describe('semanasCompletas', () => {
  it('cuenta ambos días extremos y redondea a semanas completas', () => {
    expect(semanasCompletas('2026-10-01', '2026-10-14')).toBe(2);
    expect(semanasCompletas('2026-10-01', '2026-10-13')).toBe(1);
  });

  it('sin reservas válidas no hay semanas', () => {
    expect(semanasCompletas(null, '2026-10-13')).toBe(0);
  });
});

describe('lunesDeSemana', () => {
  it('un miércoles es el lunes anterior', () => {
    expect(lunesDeSemana(new Date('2026-11-11T15:00:00.000Z'))).toBe('2026-11-09');
  });

  it('un lunes es el mismo día', () => {
    expect(lunesDeSemana(new Date('2026-11-09T15:00:00.000Z'))).toBe('2026-11-09');
  });

  it('un domingo es el lunes anterior', () => {
    expect(lunesDeSemana(new Date('2026-11-15T15:00:00.000Z'))).toBe('2026-11-09');
  });

  it('un domingo a las 23:30 locales (ya lunes en UTC) sigue siendo de la semana que termina', () => {
    expect(lunesDeSemana(new Date('2026-11-16T02:30:00.000Z'))).toBe('2026-11-09');
  });
});

describe('semanaSiguiente', () => {
  it('desde un martes es el lunes siguiente y sus seis días', () => {
    const s = semanaSiguiente(new Date('2026-11-03T15:00:00.000Z'));

    expect(s.desde).toBe('2026-11-09');
    expect(s.fechas).toHaveLength(7);
    expect(s.fechas.at(-1)).toBe('2026-11-15');
  });

  it('desde un lunes es el lunes de la semana próxima', () => {
    expect(semanaSiguiente(new Date('2026-11-09T15:00:00.000Z')).desde).toBe('2026-11-16');
  });

  it('un domingo por la noche local (ya lunes en UTC) sigue siendo domingo', () => {
    expect(semanaSiguiente(new Date('2026-11-09T01:00:00.000Z')).desde).toBe('2026-11-09');
  });

  it('excluye los días de cierre', () => {
    const s = semanaSiguiente(new Date('2026-11-03T15:00:00.000Z'), ['LUNES', 'DOMINGO']);

    expect(s.desde).toBe('2026-11-09'); // el lunes cerrado sigue marcando el inicio de la semana
    expect(s.fechas).toEqual([
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
      '2026-11-13',
      '2026-11-14',
    ]);
  });
});

describe('ingresoEstimado', () => {
  const items = [
    { id: 'a', nombre: 'Milanesa', precio: 100, deCocina: true },
    { id: 'b', nombre: 'Ensalada', precio: 50.5, deCocina: true },
  ];

  it('es la suma de cantidad por precio vigente, a 2 decimales', () => {
    expect(
      ingresoEstimado(
        [
          { itemMenuId: 'a', cantidad: 15 },
          { itemMenuId: 'b', cantidad: 5 },
        ],
        items,
      ),
    ).toBe(1752.5);
  });
});
