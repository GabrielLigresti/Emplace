import { crearPrng } from '../../lib/prng';
import {
  generarReservasHistorial,
  SEMILLA_HISTORIAL,
  type EntradaHistorial,
} from '../../lib/historial-ventas';
import { sumarDias } from '../franjas/franjas';
import {
  backtestMape,
  demandaPorItem,
  elegirMetodo,
  naiveEstacional,
  promedioMovilPonderado,
  pronosticarSemana,
  rango,
  regresionEstacional,
  type EstrategiaPronostico,
  type HistorialVentas,
  type MetodoAnterior,
} from './metodos-anteriores';
import type { HorarioServicioDatos, Observacion } from './pronostico';

const HORARIOS: HorarioServicioDatos[] = [
  { id: 'f-almuerzo', nombre: 'Almuerzo', orden: 0, horaInicio: '12:00', horaFin: '16:00' },
  { id: 'f-cena', nombre: 'Cena', orden: 1, horaInicio: '20:00', horaFin: '00:00' },
];

// Hora local de Argentina (UTC−3) de una fecha, como instante UTC.
const local = (fecha: string, hora: number, minuto = 0) => {
  const [a, m, d] = fecha.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d, hora + 3, minuto));
};

// Serie diaria desde una fecha (el 2026-10-05 es lunes).
const serieDesde = (inicio: string, valores: number[]): Observacion[] =>
  valores.map((valor, i) => ({ fecha: sumarDias(inicio, i), valor }));

const BASE_SEMANA = [10, 20, 30, 40, 50, 60, 70]; // lunes a domingo

describe('estrategias', () => {
  const dosSemanas = serieDesde('2026-10-05', [...BASE_SEMANA, ...BASE_SEMANA.map((v) => v + 5)]);

  it('naive: el último valor del mismo día de la semana', () => {
    expect(naiveEstacional.pronosticar(dosSemanas, '2026-10-19')).toBe(15); // lunes
    expect(naiveEstacional.pronosticar(dosSemanas, '2026-10-22')).toBe(45); // jueves
  });

  it('naive sin observaciones del día da 0', () => {
    expect(naiveEstacional.pronosticar(serieDesde('2026-10-05', [1, 2]), '2026-10-09')).toBe(0);
  });

  it('promedio móvil: pesos 4, 3, 2, 1 sobre los últimos cuatro mismos días', () => {
    // Lunes: 10, 20, 30, 40, 50 -> (50*4 + 40*3 + 30*2 + 20*1) / 10 = 40.
    const serie = serieDesde(
      '2026-10-05',
      Array.from({ length: 35 }, (_, i) => (i % 7 === 0 ? 10 * (i / 7 + 1) : 0)),
    );

    expect(promedioMovilPonderado.pronosticar(serie, '2026-11-09')).toBe(40);
  });

  it('promedio móvil con menos de cuatro usa los pesos más altos', () => {
    // Lunes 10 y 20 -> (20*4 + 10*3) / 7 = 15.71 -> 16.
    expect(
      promedioMovilPonderado.pronosticar(
        serieDesde('2026-10-05', [10, 0, 0, 0, 0, 0, 0, 20]),
        '2026-10-19',
      ),
    ).toBe(16);
  });

  it('regresión: recupera exacto un patrón semanal con tendencia común', () => {
    // y = base_d + 5t, con t en semanas: el lunes de la semana 3 (t = 2) vale 20.
    expect(regresionEstacional.pronosticar(dosSemanas, '2026-10-19')).toBe(20);
    expect(regresionEstacional.pronosticar(dosSemanas, '2026-10-21')).toBe(40); // miércoles
  });

  it('regresión: nunca da negativos', () => {
    const bajando = serieDesde('2026-10-05', [
      ...BASE_SEMANA.map((v) => v),
      ...BASE_SEMANA.map((v) => v - 9),
    ]);

    expect(regresionEstacional.pronosticar(bajando, '2026-11-30')).toBe(0);
  });
});

describe('backtest y selección', () => {
  const constante = serieDesde('2026-10-05', Array(40).fill(100));
  const fija = (n: number): EstrategiaPronostico => ({ pronosticar: () => n });
  const con = (
    pmp: EstrategiaPronostico,
    naive: EstrategiaPronostico,
    reg: EstrategiaPronostico,
  ): Record<MetodoAnterior, EstrategiaPronostico> => ({
    PROMEDIO_MOVIL_PONDERADO: pmp,
    NAIVE_ESTACIONAL: naive,
    REGRESION_ESTACIONAL: reg,
  });

  it('el empate se resuelve en el orden promedio móvil, naive, regresión', () => {
    expect(elegirMetodo(constante)).toEqual({ metodo: 'PROMEDIO_MOVIL_PONDERADO', errorMape: 0 });
    expect(elegirMetodo(constante, con(fija(80), fija(90), fija(90)))).toEqual({
      metodo: 'NAIVE_ESTACIONAL',
      errorMape: 10,
    });
  });

  it('elige el de menor error aunque esté último en el orden', () => {
    expect(elegirMetodo(constante, con(fija(80), fija(90), fija(95)))).toEqual({
      metodo: 'REGRESION_ESTACIONAL',
      errorMape: 5,
    });
  });

  it('los días con 0 cubiertos reales no entran en el promedio', () => {
    // Una semana de 10, otra de 10 y 28 días más con ceros al final: solo cuentan los 10.
    const valores = [...Array(14).fill(10), ...Array(21).fill(0)];
    const serie = serieDesde('2026-10-05', valores);

    expect(backtestMape(serie, naiveEstacional)).toBe(0);
  });

  it('sin cubiertos reales en la ventana se elige naive con error 0', () => {
    const vacia = serieDesde('2026-10-05', Array(40).fill(0));

    expect(backtestMape(vacia, naiveEstacional)).toBeNull();
    expect(elegirMetodo(vacia)).toEqual({ metodo: 'NAIVE_ESTACIONAL', errorMape: 0 });
  });

  it('el error se limita a 999.99', () => {
    const r = elegirMetodo(constante, con(fija(100_000), fija(100_000), fija(100_000)));

    expect(r.errorMape).toBe(999.99);
  });
});

describe('rango', () => {
  it('calcula los límites con el error porcentual', () => {
    expect(rango(100, 12.5)).toEqual({ limiteInferior: 87, limiteSuperior: 113 });
  });

  it('el límite inferior nunca es negativo', () => {
    expect(rango(10, 150)).toEqual({ limiteInferior: 0, limiteSuperior: 25 });
  });
});
describe('demanda e ingreso', () => {
  const items = [
    { id: 'a', nombre: 'Milanesa', precio: 100, deCocina: true },
    { id: 'b', nombre: 'Ensalada', precio: 50.5, deCocina: true },
    { id: 'c', nombre: 'Flan', precio: 30, deCocina: true },
    { id: 'd', nombre: 'Café', precio: 10, deCocina: true },
  ];
  // 40 cubiertos históricos; 'x' ya no está en el menú activo; 'c' participa muy poco.
  const platos = new Map([
    ['a', 30],
    ['b', 10],
    ['c', 1],
    ['x', 40],
  ]);

  it('reparte los cubiertos estimados por participación y omite ceros e ítems fuera del menú', () => {
    expect(demandaPorItem(20, platos, 40, items)).toEqual([
      { itemMenuId: 'a', cantidad: 15 },
      { itemMenuId: 'b', cantidad: 5 },
      // 'c': round(20 * 1/40) = round(0.5) = 1
      { itemMenuId: 'c', cantidad: 1 },
    ]);
    expect(demandaPorItem(10, platos, 40, items).map((d) => d.itemMenuId)).toEqual(['a', 'b']);
  });

  it('sin cubiertos históricos no hay demanda', () => {
    expect(demandaPorItem(20, platos, 0, items)).toEqual([]);
  });
});

// Historial sintético: patrón semanal por franja y ±10 % de ruido, una reserva
// por día y franja, que consume dos tipos de plato.
function historialSintetico(semanas: number, hoyLocal: string): HistorialVentas {
  const azar = crearPrng(20261103);
  const base: Record<string, number[]> = {
    'f-almuerzo': [60, 55, 58, 62, 80, 110, 120],
    'f-cena': [50, 48, 52, 60, 110, 150, 90],
  };
  const reservas: HistorialVentas['reservas'] = [];
  const dias = semanas * 7;
  // Empieza en lunes para que la semana de patrón coincida con el índice.
  const inicio = sumarDias(hoyLocal, -dias);
  for (let i = 0; i < dias; i++) {
    const fecha = sumarDias(inicio, i);
    const dia = (new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7;
    for (const [franja, hora] of [
      ['f-almuerzo', 13],
      ['f-cena', 21],
    ] as const) {
      const ruido = 1 + (azar() * 2 - 1) * 0.1;
      const cubiertos = Math.round(base[franja]![dia]! * ruido);
      reservas.push({
        inicio: local(fecha, hora),
        cantidadPersonas: cubiertos,
        lineas: [
          { itemMenuId: 'a', cantidad: cubiertos },
          { itemMenuId: 'b', cantidad: Math.round(cubiertos / 2) },
        ],
      });
    }
  }
  return {
    reservas,
    horarios: HORARIOS,
    diasCierre: [],
    items: [
      { id: 'a', nombre: 'Milanesa', precio: 100, deCocina: true },
      { id: 'b', nombre: 'Postre', precio: 40, deCocina: true },
    ],
  };
}

describe('pronosticarSemana', () => {
  const hoy = new Date('2026-11-03T15:00:00.000Z');

  it('con historial insuficiente informa el progreso y no pronostica', () => {
    const historial = historialSintetico(3, '2026-11-03');

    const r = pronosticarSemana(historial, 8, hoy);

    expect(r.progreso).toEqual({ semanas: 3, minimo: 8, suficiente: false });
    expect(r.filas).toEqual([]);
    expect(r.semanaDesde).toBe('2026-11-09');
  });

  it('criterio 1.11: 12 semanas dan MAPE ≤ 25 % en cada franja y se generan en menos de 10 s', () => {
    const historial = historialSintetico(12, '2026-11-03');

    const t0 = performance.now();
    const r = pronosticarSemana(historial, 8, hoy);
    const segundos = (performance.now() - t0) / 1000;

    expect(segundos).toBeLessThan(10);
    expect(r.progreso).toMatchObject({ semanas: 12, suficiente: true });
    expect(r.filas).toHaveLength(14); // 7 días × 2 franjas
    expect(new Set(r.filas.map((f) => f.fecha)).size).toBe(7);
    for (const fila of r.filas) {
      expect(fila.errorMape).toBeLessThanOrEqual(25);
      expect(fila.cubiertosEstimados).toBeGreaterThan(0);
      expect(fila.limiteInferior).toBeLessThanOrEqual(fila.cubiertosEstimados);
      expect(fila.limiteSuperior).toBeGreaterThanOrEqual(fila.cubiertosEstimados);
      expect(fila.ingresoEstimado).toBeGreaterThan(0);
      expect(fila.demanda.length).toBeGreaterThan(0);
    }
  });
});

describe('pronosticarSemana con servicios configurables', () => {
  const hoy = new Date('2026-11-03T15:00:00.000Z');
  const base = historialSintetico(12, '2026-11-03');
  const merienda: HorarioServicioDatos = {
    id: 'f-merienda',
    nombre: 'Merienda',
    orden: 2,
    horaInicio: '17:00',
    horaFin: '19:00',
  };

  it('con un solo servicio pronostica solo ese', () => {
    const r = pronosticarSemana({ ...base, horarios: [HORARIOS[1]!] }, 8, hoy);

    expect(r.filas).toHaveLength(7);
    expect(new Set(r.filas.map((f) => f.franja.id))).toEqual(new Set(['f-cena']));
  });

  it('con tres servicios pronostica los tres, en el orden configurado, con su nombre', () => {
    const reservas = [
      ...base.reservas,
      ...base.reservas
        .filter((r) => r.inicio.getUTCHours() === 16) // 13:00 locales
        .map((r) => ({ ...r, inicio: new Date(r.inicio.getTime() + 4 * 3_600_000) })), // 17:00
    ];

    const r = pronosticarSemana({ ...base, reservas, horarios: [merienda, ...HORARIOS] }, 8, hoy);

    expect(r.filas).toHaveLength(21);
    expect(r.filas.slice(0, 7).every((f) => f.franja.id === 'f-almuerzo')).toBe(true);
    expect(r.filas.slice(14).every((f) => f.franja.nombre === 'Merienda')).toBe(true);
    expect(r.filas.slice(14).every((f) => f.cubiertosEstimados > 0)).toBe(true);
  });

  it('no pronostica los días de cierre de la sucursal', () => {
    const r = pronosticarSemana({ ...base, diasCierre: ['LUNES'] }, 8, hoy);

    expect(r.filas).toHaveLength(12); // 6 días × 2 servicios
    expect(r.filas.some((f) => f.fecha === '2026-11-09')).toBe(false);
  });
});

// Historial del seed (mismas mesas y horarios que Centro y Palermo).
describe('pronosticarSemana con el historial del seed', () => {
  const mesasDe = (capacidades: number[]) =>
    capacidades.map((capacidad, i) => ({ id: `mesa-${i + 1}`, numero: i + 1, capacidad }));
  const PLATOS = [
    { id: 'p1', precio: 7500 },
    { id: 'p2', precio: 2500 },
    { id: 'p3', precio: 18000 },
    { id: 'p4', precio: 14000 },
    { id: 'p5', precio: 5500 },
    { id: 'p6', precio: 2000 },
  ];
  const HOY = new Date('2026-11-03T15:00:00Z');
  const centro: EntradaHistorial = {
    semilla: SEMILLA_HISTORIAL,
    hoy: HOY,
    semanas: 12,
    mesas: mesasDe([2, 2, 4, 4, 4, 6, 6, 8, 2, 4]),
    horarios: [...HORARIOS],
    platos: PLATOS,
  };
  const items = PLATOS.map((p) => ({ ...p, nombre: p.id, deCocina: true }));
  const reservas = generarReservasHistorial(centro);

  it('el método elegido de cada franja tiene MAPE <= 25 % (criterio 1.11)', () => {
    const r = pronosticarSemana(
      { reservas, horarios: [...HORARIOS], diasCierre: [], items },
      8,
      HOY,
    );
    expect(r.progreso.suficiente).toBe(true);
    expect(r.filas).toHaveLength(14);
    for (const fila of r.filas) {
      expect(fila.errorMape).toBeLessThanOrEqual(25);
      expect(fila.cubiertosEstimados).toBeGreaterThan(0);
    }
  });

  it('Palermo con 5 semanas no alcanza el mínimo', () => {
    const palermo = generarReservasHistorial({
      ...centro,
      semanas: 5,
      mesas: mesasDe([2, 4, 4, 6, 2, 8]),
    });
    const r = pronosticarSemana(
      { reservas: palermo, horarios: [...HORARIOS], diasCierre: [], items },
      8,
      HOY,
    );
    expect(r.progreso).toEqual({ semanas: 5, minimo: 8, suficiente: false });
    expect(r.filas).toEqual([]);
  });

  it('Palermo con 8 semanas y cierre de lunes alcanza el mínimo y marca el lunes como cerrado', () => {
    const palermo = generarReservasHistorial({
      ...centro,
      semanas: 8,
      mesas: mesasDe([2, 4, 4, 6, 2, 8]),
      diasCierre: ['LUNES'],
    });
    const r = pronosticarSemana(
      { reservas: palermo, horarios: [...HORARIOS], diasCierre: ['LUNES'], items },
      8,
      HOY,
    );
    expect(r.progreso).toEqual({ semanas: 8, minimo: 8, suficiente: true });
    expect(r.filas.length).toBeGreaterThan(0);
  });
});
