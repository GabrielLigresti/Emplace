import { estadoServicio } from './semana-en-curso';

const horario = (horaInicio: string, horaFin: string) => ({
  id: 'f',
  nombre: 'Cena',
  orden: 1,
  horaInicio,
  horaFin,
});
// Las horas son de Argentina (UTC-3).
const en = (iso: string) => new Date(`${iso}-03:00`);

describe('estadoServicio', () => {
  const cena = horario('20:00', '00:00');

  it('antes de abrir es por venir', () => {
    expect(estadoServicio('2026-11-04', cena, en('2026-11-04T19:59:00'))).toBe('POR_VENIR');
    expect(estadoServicio('2026-11-04', cena, en('2026-11-03T22:00:00'))).toBe('POR_VENIR');
  });

  it('justo al inicio y hasta el cierre está en curso', () => {
    expect(estadoServicio('2026-11-04', cena, en('2026-11-04T20:00:00'))).toBe('EN_CURSO');
    expect(estadoServicio('2026-11-04', cena, en('2026-11-04T23:30:00'))).toBe('EN_CURSO');
  });

  it('justo al fin (00:00 del día siguiente) ya terminó', () => {
    expect(estadoServicio('2026-11-04', cena, en('2026-11-05T00:00:00'))).toBe('TERMINADO');
    expect(estadoServicio('2026-11-04', cena, en('2026-11-05T10:00:00'))).toBe('TERMINADO');
  });

  it('un servicio que cruza la medianoche sigue en curso después de las 00:00', () => {
    const tarde = horario('20:00', '02:00');
    expect(estadoServicio('2026-11-04', tarde, en('2026-11-05T01:00:00'))).toBe('EN_CURSO');
    expect(estadoServicio('2026-11-04', tarde, en('2026-11-05T02:00:00'))).toBe('TERMINADO');
  });

  it('un servicio de día termina el mismo día', () => {
    const almuerzo = horario('12:00', '16:00');
    expect(estadoServicio('2026-11-04', almuerzo, en('2026-11-04T15:59:00'))).toBe('EN_CURSO');
    expect(estadoServicio('2026-11-04', almuerzo, en('2026-11-04T16:00:00'))).toBe('TERMINADO');
  });
});
