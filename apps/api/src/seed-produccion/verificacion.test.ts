import {
  pagosCubrenCuentas,
  perfilesFueraDeRango,
  puntosCoinciden,
  reservasConCreacionCoherente,
  saldosCoinciden,
  saldosNuncaNegativos,
  sinFechasFuturas,
  sinMailsDePrueba,
  sinReservasSuperpuestas,
  totalesPorCuenta,
} from './verificacion';
import { instanteBA } from './reloj';

const HOY = '2026-11-27';
const t = (fecha: string, hhmm: string): Date => instanteBA(fecha, hhmm);

describe('saldosCoinciden', () => {
  it('no da errores cuando la existencia es la suma de sus movimientos', () => {
    const errores = saldosCoinciden(
      [{ id: 'e1', cantidadActual: 7.5 }],
      [
        { existenciaId: 'e1', cantidad: 10 },
        { existenciaId: 'e1', cantidad: -2.5 },
      ],
    );
    expect(errores).toEqual([]);
  });

  it('informa la existencia cuyo saldo no coincide', () => {
    const errores = saldosCoinciden(
      [
        { id: 'e1', cantidadActual: 8 },
        { id: 'e2', cantidadActual: 0 },
      ],
      [{ existenciaId: 'e1', cantidad: '7.5' }],
    );
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('e1');
  });

  it('informa un movimiento de una existencia que no existe', () => {
    const errores = saldosCoinciden([], [{ existenciaId: 'huérfana', cantidad: 1 }]);
    expect(errores[0]).toContain('huérfana');
  });
});

describe('saldosNuncaNegativos', () => {
  it('ordena por fecha y no se queja si el saldo nunca baja de 0', () => {
    const errores = saldosNuncaNegativos([
      { existenciaId: 'e1', cantidad: -5, fecha: t('2026-11-02', '12:00') },
      { existenciaId: 'e1', cantidad: 10, fecha: t('2026-11-01', '12:00') },
    ]);
    expect(errores).toEqual([]);
  });

  it('informa cuando un consumo deja el saldo por debajo de 0', () => {
    const errores = saldosNuncaNegativos([
      { existenciaId: 'e1', cantidad: 10, fecha: t('2026-11-01', '12:00') },
      { existenciaId: 'e1', cantidad: -11, fecha: t('2026-11-02', '12:00') },
    ]);
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('e1');
  });
});

describe('puntosCoinciden', () => {
  it('no da errores cuando los puntos son la suma de los movimientos', () => {
    const errores = puntosCoinciden(
      [{ id: 'c1', puntos: 1300 }],
      [
        { cuentaFidelidadId: 'c1', puntos: 2800 },
        { cuentaFidelidadId: 'c1', puntos: -1500 },
      ],
    );
    expect(errores).toEqual([]);
  });

  it('informa la cuenta que no coincide o que quedó en negativo', () => {
    const errores = puntosCoinciden(
      [
        { id: 'c1', puntos: 5 },
        { id: 'c2', puntos: -10 },
      ],
      [{ cuentaFidelidadId: 'c2', puntos: -10 }],
    );
    expect(errores.some((e) => e.includes('c1'))).toBe(true);
    expect(errores.some((e) => e.includes('c2'))).toBe(true);
  });
});

describe('sinReservasSuperpuestas', () => {
  const base = { sucursalId: 's1', estado: 'FINALIZADA' };

  it('acepta mesas distintas, horarios distintos y las canceladas en el mismo lugar', () => {
    const errores = sinReservasSuperpuestas([
      { ...base, id: 'r1', mesaId: 'm1', comensalId: 'a', inicio: t('2026-11-01', '20:00') },
      { ...base, id: 'r2', mesaId: 'm2', comensalId: 'b', inicio: t('2026-11-01', '20:00') },
      { ...base, id: 'r3', mesaId: 'm1', comensalId: 'c', inicio: t('2026-11-01', '21:00') },
      {
        ...base,
        id: 'r4',
        estado: 'CANCELADA',
        mesaId: 'm1',
        comensalId: 'd',
        inicio: t('2026-11-01', '20:00'),
      },
    ]);
    expect(errores).toEqual([]);
  });

  it('informa dos reservas en la misma mesa e inicio, aunque una esté finalizada', () => {
    const errores = sinReservasSuperpuestas([
      { ...base, id: 'r1', mesaId: 'm1', comensalId: 'a', inicio: t('2026-11-01', '20:00') },
      {
        ...base,
        id: 'r2',
        estado: 'PENDIENTE',
        mesaId: 'm1',
        comensalId: 'b',
        inicio: t('2026-11-01', '20:00'),
      },
    ]);
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('m1');
  });

  it('informa a un comensal con dos reservas al mismo inicio', () => {
    const errores = sinReservasSuperpuestas([
      { ...base, id: 'r1', mesaId: 'm1', comensalId: 'a', inicio: t('2026-11-01', '20:00') },
      { ...base, id: 'r2', mesaId: 'm2', comensalId: 'a', inicio: t('2026-11-01', '20:00') },
    ]);
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('comensal a');
  });
});

describe('pagosCubrenCuentas', () => {
  const cuentas = [{ id: 'k1' }, { id: 'k2' }];
  const totales = new Map([
    ['k1', 10000],
    ['k2', 20000],
  ]);

  it('acepta un pago aprobado por cuenta que, con su descuento, cubre el total', () => {
    const errores = pagosCubrenCuentas(
      cuentas,
      [
        { id: 'p0', cuentaMesaId: 'k1', monto: 10000, estado: 'RECHAZADO' },
        { id: 'p1', cuentaMesaId: 'k1', monto: 9000, estado: 'APROBADO' },
        { id: 'p2', cuentaMesaId: 'k2', monto: 20000, estado: 'APROBADO' },
      ],
      [{ pagoId: 'p1', montoDescontado: 1000 }],
      totales,
    );
    expect(errores).toEqual([]);
  });

  it('informa la cuenta sin pago aprobado y la que tiene dos', () => {
    const errores = pagosCubrenCuentas(
      cuentas,
      [
        { id: 'p1', cuentaMesaId: 'k2', monto: 20000, estado: 'APROBADO' },
        { id: 'p2', cuentaMesaId: 'k2', monto: 20000, estado: 'APROBADO' },
      ],
      [],
      totales,
    );
    expect(errores.some((e) => e.includes('k1'))).toBe(true);
    expect(errores.some((e) => e.includes('k2'))).toBe(true);
  });

  it('informa el pago que no cubre el total', () => {
    const errores = pagosCubrenCuentas(
      [{ id: 'k1' }],
      [{ id: 'p1', cuentaMesaId: 'k1', monto: 9000, estado: 'APROBADO' }],
      [],
      new Map([['k1', 10000]]),
    );
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('k1');
  });
});

describe('sinFechasFuturas', () => {
  it('acepta lo anterior a hoy', () => {
    const errores = sinFechasFuturas(
      [{ tabla: 'pago', id: 'p1', instante: t('2026-11-26', '23:50') }],
      HOY,
    );
    expect(errores).toEqual([]);
  });

  it('informa lo que cae en hoy o después', () => {
    const errores = sinFechasFuturas(
      [
        { tabla: 'pago', id: 'p1', instante: t(HOY, '00:00') },
        { tabla: 'pedido', id: 'x2', instante: t('2026-12-01', '12:00') },
      ],
      HOY,
    );
    expect(errores).toHaveLength(2);
  });

  it('informa un instante ausente, porque la base pondría la hora real', () => {
    const errores = sinFechasFuturas([{ tabla: 'pago', id: 'p1', instante: undefined }], HOY);
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('pago p1');
  });

  it('deja pasar solo las reservas PENDIENTES, entre mañana y dentro de 30 días', () => {
    const errores = sinFechasFuturas(
      [
        { tabla: 'reserva', id: 'r1', estado: 'PENDIENTE', instante: t('2026-11-28', '12:00') },
        { tabla: 'reserva', id: 'r2', estado: 'PENDIENTE', instante: t('2026-12-26', '23:00') },
        { tabla: 'reserva', id: 'r3', estado: 'PENDIENTE', instante: t('2026-12-28', '12:00') },
        { tabla: 'reserva', id: 'r4', estado: 'FINALIZADA', instante: t('2026-11-28', '12:00') },
        { tabla: 'reserva', id: 'r5', estado: 'PENDIENTE', instante: t('2026-11-27', '23:00') },
      ],
      HOY,
    );
    expect(errores).toHaveLength(3);
    expect(errores.some((e) => e.includes('r3') && e.includes('hoy + 30'))).toBe(true);
    expect(errores.some((e) => e.includes('r4'))).toBe(true);
    expect(errores.some((e) => e.includes('r5'))).toBe(true);
  });
});

describe('sinFechasFuturas con corte', () => {
  it('deja pasar las PENDIENTES de hoy después del corte y no las de antes', () => {
    const corte = t(HOY, '15:30').getTime();
    const errores = sinFechasFuturas(
      [
        { tabla: 'reserva', id: 'r1', estado: 'PENDIENTE', instante: t(HOY, '21:00') },
        { tabla: 'reserva', id: 'r2', estado: 'PENDIENTE', instante: t(HOY, '13:00') },
        { tabla: 'pago', id: 'p1', instante: t(HOY, '12:00') },
      ],
      HOY,
      corte,
    );
    expect(errores).toHaveLength(2);
    expect(errores.some((e) => e.includes('r2'))).toBe(true);
    expect(errores.some((e) => e.includes('p1'))).toBe(true);
  });
});

describe('reservasConCreacionCoherente', () => {
  const reserva = (id: string, estado: string, inicio: Date, creadaEn?: Date | null) => ({
    id,
    mesaId: 'm',
    comensalId: 'c',
    inicio,
    estado,
    creadaEn,
  });

  it('acepta las tomadas antes del turno y las pendientes tomadas antes de hoy', () => {
    expect(
      reservasConCreacionCoherente(
        [
          reserva('a', 'FINALIZADA', t('2026-11-20', '21:00'), t('2026-11-19', '10:00')),
          reserva('b', 'PENDIENTE', t('2026-12-03', '21:00'), t('2026-11-26', '23:59')),
        ],
        HOY,
      ),
    ).toEqual([]);
  });

  it('informa las que se tomaron en o después de su inicio', () => {
    const errores = reservasConCreacionCoherente(
      [reserva('a', 'FINALIZADA', t('2026-11-20', '21:00'), t('2026-11-20', '21:00'))],
      HOY,
    );
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('reserva a');
  });

  it('informa las pendientes tomadas en hoy o después', () => {
    const errores = reservasConCreacionCoherente(
      [reserva('b', 'PENDIENTE', t('2026-12-03', '21:00'), t('2026-11-27', '09:00'))],
      HOY,
    );
    expect(errores).toHaveLength(1);
  });

  it('informa las que no traen creadaEn', () => {
    expect(
      reservasConCreacionCoherente([reserva('a', 'FINALIZADA', t('2026-11-20', '21:00'))], HOY),
    ).toHaveLength(1);
  });
});

describe('sinFechasFuturas con fechas de servicio (columnas date)', () => {
  // HOY es viernes: la semana en curso va del lunes 23 al domingo 29 de noviembre.
  const dia = (fecha: string): Date => new Date(`${fecha}T00:00:00Z`);

  it('acepta turnos y alertas de la semana en curso, de hoy al domingo', () => {
    const errores = sinFechasFuturas(
      [
        { tabla: 'turno', id: 't1', instante: dia('2026-11-26'), soloFecha: true },
        { tabla: 'turno', id: 't2', instante: dia(HOY), soloFecha: true },
        { tabla: 'alerta (servicio)', id: 'a1', instante: dia('2026-11-29'), soloFecha: true },
      ],
      HOY,
    );
    expect(errores).toEqual([]);
  });

  it('informa lo que cae después del domingo de la semana en curso', () => {
    const errores = sinFechasFuturas(
      [
        { tabla: 'turno', id: 't3', instante: dia('2026-11-30'), soloFecha: true },
        { tabla: 'alerta (servicio)', id: 'a2', instante: dia('2026-12-02'), soloFecha: true },
      ],
      HOY,
    );
    expect(errores).toHaveLength(2);
  });

  it('con hoy lunes, la semana en curso llega al domingo siguiente', () => {
    const errores = sinFechasFuturas(
      [
        { tabla: 'turno', id: 't4', instante: dia('2026-12-06'), soloFecha: true },
        { tabla: 'turno', id: 't5', instante: dia('2026-12-07'), soloFecha: true },
      ],
      '2026-11-30',
    );
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('t5');
  });
});

describe('sinMailsDePrueba', () => {
  it('acepta mails comunes', () => {
    expect(sinMailsDePrueba(['juanperez@gmail.com', 'ana.gomez@fuegoquebracho.com.ar'])).toEqual(
      [],
    );
  });

  it('informa los .test, los que dicen demo o pgim y los repetidos', () => {
    const errores = sinMailsDePrueba([
      'a@demo.com',
      'b@pgim.com.ar',
      'c@empresa.test',
      'd@gmail.com',
      'D@gmail.com',
    ]);
    expect(errores).toHaveLength(4);
  });
});

describe('perfilesFueraDeRango', () => {
  it('cuenta los habituales con más de 48 reservas y los esporádicos sin ninguna', () => {
    const comensales = [
      { id: 'h1', perfil: 'HABITUAL' as const },
      { id: 'h2', perfil: 'HABITUAL' as const },
      { id: 'e1', perfil: 'ESPORADICO' as const },
      { id: 'e2', perfil: 'ESPORADICO' as const },
      { id: 'o1', perfil: 'OCASIONAL' as const },
    ];
    const reservas = new Map([
      ['h1', 56],
      ['h2', 40],
      ['e2', 4],
      ['o1', 0],
    ]);
    const r = perfilesFueraDeRango(comensales, reservas);
    expect(r.habitualesSobre48).toEqual({ cantidad: 1, maximo: 56 });
    expect(r.esporadicosEnCero).toBe(1);
  });
});

describe('totalesPorCuenta', () => {
  it('suma las líneas de cada cuenta y deja afuera los pedidos cancelados', () => {
    const totales = totalesPorCuenta(
      [
        { id: 'p1', cuentaMesaId: 'k1', estado: 'ENTREGADO' },
        { id: 'p2', cuentaMesaId: 'k1', estado: 'CANCELADO' },
        { id: 'p3', cuentaMesaId: 'k2', estado: 'ENTREGADO' },
      ],
      [
        { pedidoId: 'p1', cantidad: 2, precioUnitario: '1500.50' },
        { pedidoId: 'p2', cantidad: 1, precioUnitario: 9999 },
        { pedidoId: 'p3', cantidad: 1, precioUnitario: 800 },
      ],
    );
    expect(totales.get('k1')).toBe(3001);
    expect(totales.get('k2')).toBe(800);
  });
});

describe('reservasConCreacionCoherente con corte', () => {
  it('rechaza una PENDIENTE tomada en el corte o después, y acepta las anteriores', () => {
    const corte = t(HOY, '15:30').getTime();
    const reserva = (id: string, creadaEn: Date) => ({
      id,
      mesaId: 'm',
      comensalId: 'c',
      inicio: t(HOY, '21:00'),
      estado: 'PENDIENTE',
      creadaEn,
    });
    const errores = reservasConCreacionCoherente(
      [reserva('a', t(HOY, '15:00')), reserva('b', t(HOY, '15:30'))],
      HOY,
      corte,
    );
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain('reserva b');
  });
});
