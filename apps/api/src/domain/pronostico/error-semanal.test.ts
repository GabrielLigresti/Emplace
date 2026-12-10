import { sumarDias } from '../franjas/franjas';
import { errorSemanal } from './error-semanal';
import type { ReservaPronostico } from './parametros';
import type { ContextoPronostico } from './por-reservas';

// Miércoles 9/12/2026, 12:00 en Argentina. Las últimas 4 semanas completas
// empiezan los lunes 9/11, 16/11, 23/11 y 30/11.
const AHORA = new Date('2026-12-09T15:00:00Z');
const HOY = '2026-12-09';
const DIA_MS = 86_400_000;

const ALMUERZO = { id: 'f1', nombre: 'Almuerzo', orden: 1, horaInicio: '12:00', horaFin: '16:00' };

const inicioAR = (fecha: string, hhmm: string) => new Date(`${fecha}T${hhmm}:00-03:00`);
// 00:00 del lunes en Argentina.
const corte = (lunes: string) => new Date(`${lunes}T00:00:00-03:00`);

const reserva = (fecha: string, extra: Partial<ReservaPronostico> = {}): ReservaPronostico => {
  const inicio = inicioAR(fecha, '13:00');
  return {
    inicio,
    cantidadPersonas: 4,
    estado: 'PENDIENTE',
    creadaEn: new Date(inicio.getTime() - 3 * DIA_MS),
    canceladaEn: null,
    lineas: [],
    ...extra,
  };
};

const contexto = (extra: Partial<ContextoPronostico> = {}): ContextoPronostico => ({
  reservas: [],
  reservasRestaurante: [],
  horarios: [ALMUERZO],
  diasCierre: [],
  items: [],
  capacidadMesas: Array(10).fill(4),
  hermana: null,
  ...extra,
});

// Una reserva finalizada de `n` personas por día, de `desde` a ayer.
function historial(desde: string, n = 4): ReservaPronostico[] {
  const filas: ReservaPronostico[] = [];
  for (let f = desde; f < HOY; f = sumarDias(f, 1)) {
    filas.push(reserva(f, { estado: 'FINALIZADA', cantidadPersonas: n }));
  }
  return filas;
}

// Historial de las 4 semanas candidatas, y las reservas extra del test.
const conHistorial = (extra: ReservaPronostico[] = [], desde = '2026-11-02') => {
  const reservas = [...historial(desde), ...extra];
  return contexto({ reservas, reservasRestaurante: reservas });
};

describe('errorSemanal', () => {
  it('sin reservas es nulo', () => {
    expect(errorSemanal(contexto(), AHORA)).toBeNull();
  });

  it('con menos de 2 semanas completas es nulo', () => {
    // Primer servicio el lunes 30/11: solo esa semana es candidata.
    expect(errorSemanal(conHistorial([], '2026-11-30'), AHORA)).toBeNull();
    // Con el primer servicio el lunes 23/11 ya son dos.
    expect(errorSemanal(conHistorial([], '2026-11-23'), AHORA)).not.toBeNull();
  });

  it('si lo real suma 0 es nulo', () => {
    expect(errorSemanal(conHistorial([]), AHORA)).not.toBeNull();
    const reservas = historial('2026-11-02', 0);
    expect(errorSemanal(contexto({ reservas, reservasRestaurante: reservas }), AHORA)).toBeNull();
  });

  it('devuelve un porcentaje con 2 decimales y con tope', () => {
    const e = errorSemanal(conHistorial(), AHORA)!;
    expect(e).toBeGreaterThanOrEqual(0);
    expect(e).toBeLessThanOrEqual(999.99);
    expect(Math.round(e * 100) / 100).toBe(e);
    const enorme = historial('2026-11-02', 1);
    const c = contexto({
      reservas: enorme,
      reservasRestaurante: enorme,
      capacidadMesas: Array(500).fill(4),
    });
    expect(errorSemanal(c, AHORA)).toBeLessThanOrEqual(999.99);
  });

  it('una reserva creada después del lunes evaluado no influye en lo estimado', () => {
    const base = errorSemanal(conHistorial(), AHORA);
    const tarde = reserva('2026-11-17', {
      cantidadPersonas: 60,
      creadaEn: new Date(corte('2026-11-16').getTime() + 60_000),
    });
    expect(errorSemanal(conHistorial([tarde]), AHORA)).toBe(base);
    const temprano = reserva('2026-11-17', {
      cantidadPersonas: 60,
      creadaEn: new Date(corte('2026-11-16').getTime() - 60_000),
    });
    expect(errorSemanal(conHistorial([temprano]), AHORA)).not.toBe(base);
  });

  it('una cancelada después de ese lunes figura vigente en ese momento', () => {
    const base = errorSemanal(conHistorial(), AHORA);
    const lunes = corte('2026-11-16').getTime();
    const cancelada = (canceladaEn: Date) =>
      reserva('2026-11-17', {
        estado: 'CANCELADA',
        cantidadPersonas: 60,
        creadaEn: new Date(lunes - 60_000),
        canceladaEn,
      });
    const despues = errorSemanal(conHistorial([cancelada(new Date(lunes + 60_000))]), AHORA);
    const vigente = errorSemanal(
      conHistorial([
        reserva('2026-11-17', { cantidadPersonas: 60, creadaEn: new Date(lunes - 60_000) }),
      ]),
      AHORA,
    );
    expect(despues).toBe(vigente);
    expect(despues).not.toBe(base);
    // Cancelada antes del lunes, o sin fecha de cancelación: no cuenta.
    expect(errorSemanal(conHistorial([cancelada(new Date(lunes - 30_000))]), AHORA)).toBe(base);
    expect(errorSemanal(conHistorial([cancelada(null as never)]), AHORA)).toBe(base);
  });

  it('las de creadaEn nulo no cuentan como tomadas', () => {
    const base = errorSemanal(conHistorial(), AHORA);
    const sinFecha = reserva('2026-11-17', { cantidadPersonas: 60, creadaEn: null });
    expect(errorSemanal(conHistorial([sinFecha]), AHORA)).toBe(base);
  });

  it('saltea la semana con una finalizada de creadaEn nulo', () => {
    const sinFecha = (fecha: string) => reserva(fecha, { estado: 'FINALIZADA', creadaEn: null });
    // Dos semanas sin fecha de alta: quedan 2 evaluables.
    expect(
      errorSemanal(conHistorial([sinFecha('2026-11-24'), sinFecha('2026-12-01')]), AHORA),
    ).not.toBeNull();
    // Tres: queda 1 y no alcanza.
    expect(
      errorSemanal(
        conHistorial([sinFecha('2026-11-17'), sinFecha('2026-11-24'), sinFecha('2026-12-01')]),
        AHORA,
      ),
    ).toBeNull();
  });
});
