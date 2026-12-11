import { sumarDias } from '../franjas/franjas';
import type { ReservaPronostico } from './parametros';
import {
  distribucionServicio,
  pronosticarPorReservas,
  repartirPorSemana,
  semanasHistorial,
  type ContextoPronostico,
} from './por-reservas';

// Miércoles 9/12/2026, 12:00 en Argentina.
const AHORA = new Date('2026-12-09T15:00:00Z');
const HOY = '2026-12-09';
const LUNES = '2026-12-14';
const MARTES = '2026-12-15';

const ALMUERZO = { id: 'f1', nombre: 'Almuerzo', orden: 1, horaInicio: '12:00', horaFin: '16:00' };
const CENA = { id: 'f2', nombre: 'Cena', orden: 2, horaInicio: '20:00', horaFin: '00:00' };

const inicioAR = (fecha: string, hhmm: string) => new Date(`${fecha}T${hhmm}:00-03:00`);

const reserva = (
  fecha: string,
  extra: Partial<ReservaPronostico> & { hora?: string } = {},
): ReservaPronostico => {
  const { hora = '13:00', ...resto } = extra;
  const inicio = inicioAR(fecha, hora);
  return {
    inicio,
    cantidadPersonas: 4,
    estado: 'PENDIENTE',
    creadaEn: new Date(inicio.getTime() - 3 * 86_400_000),
    canceladaEn: null,
    lineas: [],
    ...resto,
  };
};

const contexto = (extra: Partial<ContextoPronostico> = {}): ContextoPronostico => ({
  reservas: [],
  reservasRestaurante: [],
  horarios: [ALMUERZO],
  diasCierre: [],
  items: [
    { id: 'a', nombre: 'Milanesa', precio: 100, deCocina: true },
    { id: 'b', nombre: 'Ensalada', precio: 50, deCocina: true },
  ],
  capacidadMesas: Array(10).fill(4), // 40 lugares
  hermana: null,
  ...extra,
});

// Una reserva finalizada de `n` personas por día, a las 13:00, de `desde` a ayer.
function historial(desde: string, n: number, hora = '13:00'): ReservaPronostico[] {
  const filas: ReservaPronostico[] = [];
  for (let f = desde; f < HOY; f = sumarDias(f, 1)) {
    filas.push(reserva(f, { estado: 'FINALIZADA', cantidadPersonas: n, hora }));
  }
  return filas;
}

const sinNaN = (valor: unknown) => expect(JSON.stringify(valor)).not.toMatch(/NaN|null/);

describe('distribucionServicio', () => {
  it('suma lo que asiste de lo reservado y lo que falta reservar', () => {
    const d = distribucionServicio({
      grupos: [2, 4],
      asistencia: 0.9,
      curva: 0.4,
      habitual: { media: 10, varianza: 0 },
      dispersion: 3,
    });
    expect(d.media).toBeCloseTo(11.4, 10);
    expect(d.varianza).toBeCloseTo(19.8, 10);
  });

  it('con curva 1 no suma nada a lo reservado', () => {
    const d = distribucionServicio({
      grupos: [2, 4],
      asistencia: 0.9,
      curva: 1,
      habitual: { media: 10, varianza: 5 },
      dispersion: 3,
    });
    expect(d.media).toBeCloseTo(5.4, 10);
    expect(d.varianza).toBeCloseTo(1.8, 10);
  });
});

describe('repartirPorSemana', () => {
  it('14 cuotas de 0,44 suman 6', () => {
    const r = repartirPorSemana(Array(14).fill(0.44));
    expect(r.reduce((s, n) => s + n, 0)).toBe(6);
    expect(r.every((n) => n === 0 || n === 1)).toBe(true);
  });

  it('con ceros devuelve ceros', () => {
    expect(repartirPorSemana([0, 0])).toEqual([0, 0]);
  });

  it('la suma es siempre la del total redondeado y el resto va a la mayor fracción', () => {
    const cuotas = [1.4, 2.7, 0.9, 3.3, 0.05];
    const r = repartirPorSemana(cuotas);
    expect(r.reduce((s, n) => s + n, 0)).toBe(Math.round(cuotas.reduce((s, n) => s + n, 0)));
    expect(r).toEqual([1, 3, 1, 3, 0]);
  });
});

describe('pronosticarPorReservas', () => {
  it('sin historial ni hermana usa el 15 % de la capacidad y deja demanda', () => {
    const [fila] = pronosticarPorReservas(contexto(), [LUNES], AHORA);
    expect(fila!.cubiertosEstimados).toBeGreaterThan(0);
    expect(fila!.demanda.length).toBeGreaterThan(0);
    expect(fila!.limiteInferior).toBeLessThanOrEqual(fila!.cubiertosEstimados);
    expect(fila!.cubiertosEstimados).toBeLessThanOrEqual(fila!.limiteSuperior);
    expect(fila!.cubiertosPersonal).toBeGreaterThanOrEqual(fila!.cubiertosEstimados);
    expect(fila!.metodo).toBe('RESERVAS_Y_PATRON');
    expect(fila!.ingresoEstimado).toBeGreaterThan(0);
  });

  it('más reservas vigentes suben el estimado', () => {
    const base = pronosticarPorReservas(contexto(), [LUNES], AHORA)[0]!;
    const con = pronosticarPorReservas(
      contexto({
        reservas: [reserva(LUNES), reserva(LUNES), reserva(LUNES)],
      }),
      [LUNES],
      AHORA,
    )[0]!;
    expect(con.cubiertosReservados).toBe(12);
    expect(con.cubiertosEstimados).toBeGreaterThan(base.cubiertosEstimados);
  });

  it('ordena por fecha y, dentro de cada fecha, por franja', () => {
    const filas = pronosticarPorReservas(
      contexto({ horarios: [CENA, ALMUERZO] }),
      [LUNES, MARTES],
      AHORA,
    );
    expect(filas.map((f) => `${f.fecha} ${f.franja.nombre}`)).toEqual([
      `${LUNES} Almuerzo`,
      `${LUNES} Cena`,
      `${MARTES} Almuerzo`,
      `${MARTES} Cena`,
    ]);
  });

  it('toma el nivel de la hermana por nombre de franja y, si no hay igual, usa el 15 %', () => {
    const desde = sumarDias(HOY, -56);
    const hermana = {
      reservas: historial(desde, 50),
      horarios: [ALMUERZO],
      diasCierre: [],
    };
    const igual = pronosticarPorReservas(contexto({ hermana }), [LUNES], AHORA)[0]!;
    const otroNombre = pronosticarPorReservas(
      contexto({ hermana: { ...hermana, horarios: [{ ...ALMUERZO, nombre: 'Mediodía' }] } }),
      [LUNES],
      AHORA,
    )[0]!;
    const sinHermana = pronosticarPorReservas(contexto(), [LUNES], AHORA)[0]!;
    expect(igual.cubiertosEstimados).toBeGreaterThan(30);
    expect(otroNombre.cubiertosEstimados).toBeLessThan(25);
    expect(otroNombre.cubiertosEstimados).toBeGreaterThan(sinHermana.cubiertosEstimados * 0.7);
  });

  it('sin mesas y sin historial, el estimado es lo reservado por la asistencia', () => {
    const [fila] = pronosticarPorReservas(
      contexto({ capacidadMesas: [], reservas: [reserva(LUNES), reserva(LUNES)] }),
      [LUNES],
      AHORA,
    );
    expect(fila!.cubiertosReservados).toBe(8);
    expect(fila!.cubiertosEstimados).toBe(Math.round(0.88 * 8));
    expect(fila!.limiteInferior).toBeLessThanOrEqual(fila!.cubiertosEstimados);
  });

  it('sin mesas queda solo lo reservado aunque haya historial', () => {
    const [fila] = pronosticarPorReservas(
      contexto({ capacidadMesas: [], reservas: historial(sumarDias(HOY, -56), 30) }),
      [LUNES],
      AHORA,
    );
    expect(fila!.cubiertosEstimados).toBe(0);
  });

  it('sin carta devuelve demanda vacía', () => {
    const [fila] = pronosticarPorReservas(contexto({ items: [] }), [LUNES], AHORA);
    expect(fila!.demanda).toEqual([]);
    expect(fila!.ingresoEstimado).toBe(0);
    expect(fila!.cubiertosEstimados).toBeGreaterThan(0);
  });

  it('sin nada devuelve ceros y ningún NaN', () => {
    const filas = pronosticarPorReservas(
      contexto({ capacidadMesas: [], items: [], horarios: [ALMUERZO] }),
      [LUNES],
      AHORA,
    );
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      cubiertosReservados: 0,
      cubiertosEstimados: 0,
      limiteInferior: 0,
      limiteSuperior: 0,
      cubiertosPersonal: 0,
      desvio: 0,
      ingresoEstimado: 0,
      demanda: [],
    });
    sinNaN(filas);
  });

  it('sin horarios no devuelve filas', () => {
    expect(pronosticarPorReservas(contexto({ horarios: [] }), [LUNES], AHORA)).toEqual([]);
  });

  it('ignora reservas de días cerrados o fuera de los servicios activos', () => {
    const base = pronosticarPorReservas(contexto(), [LUNES], AHORA);
    const fuera = pronosticarPorReservas(
      contexto({
        reservas: [reserva(LUNES, { hora: '18:00' }), reserva(LUNES, { hora: '23:00' })],
      }),
      [LUNES],
      AHORA,
    );
    expect(fuera[0]!.cubiertosReservados).toBe(0);
    expect(fuera[0]!.cubiertosEstimados).toBe(base[0]!.cubiertosEstimados);

    const cerrado = pronosticarPorReservas(
      contexto({ diasCierre: ['LUNES'], reservas: [reserva(LUNES)] }),
      [LUNES, MARTES],
      AHORA,
    );
    expect(cerrado.map((f) => f.fecha)).toEqual([MARTES]);
  });

  it('una reserva vigente con creadaEn nulo cuenta', () => {
    const [fila] = pronosticarPorReservas(
      contexto({ capacidadMesas: [], reservas: [reserva(LUNES, { creadaEn: null })] }),
      [LUNES],
      AHORA,
    );
    expect(fila!.cubiertosReservados).toBe(4);
    expect(fila!.cubiertosEstimados).toBeGreaterThan(0);
  });

  it('no cuenta las reservas canceladas, vencidas ni finalizadas como vigentes', () => {
    const [fila] = pronosticarPorReservas(
      contexto({
        capacidadMesas: [],
        reservas: [
          reserva(LUNES, { estado: 'CANCELADA' }),
          reserva(LUNES, { estado: 'VENCIDA' }),
          reserva(LUNES, { estado: 'ACTIVA' }),
        ],
      }),
      [LUNES],
      AHORA,
    );
    expect(fila!.cubiertosReservados).toBe(4);
  });

  it('con historial reparte los platos por la participación observada', () => {
    const desde = sumarDias(HOY, -28);
    const reservas = historial(desde, 10).map((r) => ({
      ...r,
      lineas: [{ itemMenuId: 'a', cantidad: 10 }],
    }));
    const [fila] = pronosticarPorReservas(contexto({ reservas }), [LUNES], AHORA);
    const a = fila!.demanda.find((d) => d.itemMenuId === 'a')?.cantidad ?? 0;
    const b = fila!.demanda.find((d) => d.itemMenuId === 'b')?.cantidad ?? 0;
    expect(a).toBeGreaterThan(b);
  });

  it('conserva el total semanal de cada plato', () => {
    const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(LUNES, i));
    const filas = pronosticarPorReservas(contexto({ capacidadMesas: [4, 4] }), fechas, AHORA);
    const media = filas.reduce((s, f) => s + f.cubiertosEstimados, 0);
    const platos = filas.flatMap((f) => f.demanda).reduce((s, d) => s + d.cantidad, 0);
    expect(media).toBeGreaterThan(0);
    // 2 platos por cubierto, sin historial.
    expect(Math.abs(platos - 2 * media)).toBeLessThanOrEqual(fechas.length);
  });

  it('con reservas ya empezadas no espera a nadie más', () => {
    const ya = new Date('2026-12-09T16:00:00Z'); // 13:00 de hoy
    const [fila] = pronosticarPorReservas(
      contexto({ reservas: [reserva(HOY, { hora: '12:30' })] }),
      [HOY],
      ya,
    );
    expect(fila!.cubiertosReservados).toBe(4);
    expect(fila!.cubiertosEstimados).toBe(Math.round(0.88 * 4));
  });
});

describe('semanasHistorial', () => {
  it('sin reservas finalizadas es 0', () => {
    expect(semanasHistorial(contexto(), AHORA)).toBe(0);
  });

  it('cuenta semanas completas desde la primera fecha de servicio hasta ayer', () => {
    // 20 días: del 19/11 al 8/12.
    const c = contexto({ reservas: historial(sumarDias(HOY, -20), 4) });
    expect(semanasHistorial(c, AHORA)).toBe(2);
  });

  it('ignora lo anterior a 26 semanas y lo que no está finalizado', () => {
    const viejo = reserva(sumarDias(HOY, -400), { estado: 'FINALIZADA' });
    const pendiente = reserva(sumarDias(HOY, -30), { estado: 'PENDIENTE' });
    expect(semanasHistorial(contexto({ reservas: [viejo, pendiente] }), AHORA)).toBe(0);
  });
});
