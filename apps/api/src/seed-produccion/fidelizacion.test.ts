import { calcularDescuento, calcularPuntos } from '../domain/beneficio/beneficio';
import { crearAzar, uuidDesde, type Azar } from './azar';
import {
  aplicarMontoPago,
  generarFidelizacion,
  PUNTOS_POR_UNIDAD,
  type SalidaFidelizacion,
} from './fidelizacion';
import { diasDelHistorial, instanteBA, sumarDias } from './reloj';
import type { CuentaCerrada } from './tipos';

const HOY = '2026-11-27';
const DIAS = diasDelHistorial(HOY);
const INICIO = DIAS[0]!;
const RESTAURANTE = 'restaurante-1';
const MENU = 'menu-1';

function cuenta(
  azar: Azar,
  comensalId: string,
  dia: string,
  total: number,
  restaurante = 'Restaurante de prueba',
): CuentaCerrada {
  const pagoEn = new Date(instanteBA(dia, '21:00').getTime() + azar.entero(0, 3000) * 1000);
  return {
    cuentaMesaId: uuidDesde(azar),
    reservaId: uuidDesde(azar),
    comensalId,
    restaurante,
    sucursalId: 'sucursal-1',
    cerradaEn: new Date(pagoEn.getTime() + 5 * 60_000),
    pagoEn,
    total,
    pagoAprobadoId: uuidDesde(azar),
    lineasEntregadas: [],
  };
}

// n cuentas por comensal, en días crecientes y repartidas por todo el semestre.
function doceCuentas(azar: Azar, totales: () => number): CuentaCerrada[] {
  const reparto: [string, number][] = [
    ['A', 6],
    ['B', 4],
    ['C', 2],
  ];
  return reparto.flatMap(([id, n]) =>
    Array.from({ length: n }, (_, i) =>
      cuenta(
        azar,
        id,
        DIAS[Math.floor(((i + 1) * DIAS.length) / (n + 2)) + (id === 'B' ? 1 : 0)]!,
        totales(),
      ),
    ),
  );
}

function generar(semilla: number, cuentas: CuentaCerrada[]): SalidaFidelizacion {
  return generarFidelizacion(crearAzar(semilla), {
    restauranteId: RESTAURANTE,
    hoy: HOY,
    inicio: INICIO,
    cuentas,
    menuId: MENU,
  });
}

const porNombre = (s: SalidaFidelizacion, nombre: string) =>
  s.beneficios.find((b) => b.nombre === nombre)!;

describe('generarFidelizacion', () => {
  const semillas = Array.from({ length: 60 }, (_, i) => i + 1);

  // 12 cuentas con totales altos, que acumulan puntos rápido; corre muchas semillas para que cada
  // regla se ejercite de verdad.
  const corridas = semillas.map((semilla) => {
    const azar = crearAzar(1000 + semilla);
    const cuentas = doceCuentas(azar, () => azar.entero(90_000, 200_000));
    return { cuentas, salida: generar(semilla, cuentas) };
  });

  it('arma el programa y los cuatro beneficios con los valores pedidos', () => {
    const { salida } = corridas[0]!;
    expect(salida.programa.puntosPorUnidad).toBe(0.01);
    expect(salida.beneficios).toHaveLength(4);
    const bienvenida = porNombre(salida, 'Bienvenida');
    expect(bienvenida).toMatchObject({
      clase: 'RECOMPENSA',
      criterioTipo: 'NUEVO_CLIENTE',
      tipoDescuento: 'PORCENTAJE',
      valor: 10,
    });
    expect(porNombre(salida, 'Cada 5 visitas')).toMatchObject({
      criterioTipo: 'VISITAS',
      criterioValor: 5,
      tipoDescuento: 'MONTO_FIJO',
      valor: 8000,
    });
    expect(porNombre(salida, 'Canje de puntos')).toMatchObject({
      criterioTipo: 'PUNTOS',
      criterioValor: 1500,
      valor: 15,
    });
    const promo = porNombre(salida, 'Promoción de aniversario');
    expect(promo).toMatchObject({
      clase: 'PROMOCION',
      menuId: MENU,
      criterioTipo: null,
      valor: 20,
      stockInicial: 150,
      activo: true,
    });
    const dias =
      ((promo.vigenciaHasta as Date).getTime() - (promo.vigenciaDesde as Date).getTime()) /
      86_400_000;
    expect(dias).toBe(21);
    expect((promo.vigenciaDesde as Date).getTime()).toBeGreaterThanOrEqual(
      instanteBA(INICIO, '00:00').getTime(),
    );
    // Termina antes de hoy: TERMINADO por la fecha.
    expect((promo.vigenciaHasta as Date).getTime()).toBeLessThan(
      instanteBA(HOY, '00:00').getTime(),
    );
    for (const nombre of ['Bienvenida', 'Cada 5 visitas', 'Canje de puntos']) {
      const b = porNombre(salida, nombre);
      expect(b.vigenciaDesde).toEqual(instanteBA(INICIO, '00:00'));
      expect(b.vigenciaHasta).toEqual(instanteBA(sumarDias(HOY, 90), '00:00'));
    }
  });

  it('aplica la bienvenida una vez por comensal y solo en su primer pago', () => {
    let vistas = 0;
    for (const { cuentas, salida } of corridas) {
      const id = porNombre(salida, 'Bienvenida').id;
      const aplicadas = salida.aplicados.filter((a) => a.beneficioId === id);
      const comensales = aplicadas.map((a) => cuentas.find((c) => c.pagoAprobadoId === a.pagoId)!);
      expect(new Set(comensales.map((c) => c.comensalId)).size).toBe(comensales.length);
      for (const c of comensales) {
        const primero = cuentas
          .filter((x) => x.comensalId === c.comensalId)
          .sort((a, b) => a.cerradaEn.getTime() - b.cerradaEn.getTime())[0]!;
        expect(c.pagoAprobadoId).toBe(primero.pagoAprobadoId);
      }
      vistas += aplicadas.length;
    }
    expect(vistas).toBeGreaterThan(0);
  });

  it('aplica la recompensa por visitas solo con 5 visitas desde el ciclo', () => {
    let vistas = 0;
    for (const { cuentas, salida } of corridas) {
      const beneficio = porNombre(salida, 'Cada 5 visitas');
      const canjes = salida.aplicados
        .filter((a) => a.beneficioId === beneficio.id)
        .map((a) => cuentas.find((c) => c.pagoAprobadoId === a.pagoId)!)
        .sort((a, b) => a.pagoEn.getTime() - b.pagoEn.getTime());
      // El ciclo es de cada comensal: el canje anterior es el suyo, no el de otro.
      const ultimoCanje = new Map<string, number>();
      for (const c of canjes) {
        const anterior = ultimoCanje.get(c.comensalId) ?? null;
        ultimoCanje.set(c.comensalId, c.pagoEn.getTime());
        const visitas = cuentas.filter(
          (x) =>
            x.comensalId === c.comensalId &&
            x.cerradaEn < c.pagoEn &&
            (anterior === null || x.cerradaEn.getTime() > anterior),
        ).length;
        expect(visitas).toBeGreaterThanOrEqual(5);
      }
      vistas += canjes.length;
    }
    expect(vistas).toBeGreaterThan(0);
  });

  it('canjea 1500 puntos sin dejar nunca el saldo negativo', () => {
    let canjes = 0;
    for (const { salida } of corridas) {
      const saldos = new Map<string, number>();
      const ordenados = [...salida.movimientosPuntos].sort(
        (a, b) => (a.fecha as Date).getTime() - (b.fecha as Date).getTime(),
      );
      for (const m of ordenados) {
        const saldo = (saldos.get(m.cuentaFidelidadId) ?? 0) + m.puntos;
        expect(saldo).toBeGreaterThanOrEqual(0);
        saldos.set(m.cuentaFidelidadId, saldo);
        if (m.tipo === 'CANJE') {
          expect(m.puntos).toBe(-1500);
          canjes++;
        }
      }
    }
    expect(canjes).toBeGreaterThan(0);
  });

  it('acredita calcularPuntos(montoPago, 0,01) y calcula el monto como total menos el descuento', () => {
    for (const { cuentas, salida } of corridas) {
      for (const c of cuentas) {
        const monto = salida.montoPago.get(c.pagoAprobadoId)!;
        const aplicado = salida.aplicados.find((a) => a.pagoId === c.pagoAprobadoId);
        const beneficio = aplicado && salida.beneficios.find((b) => b.id === aplicado.beneficioId);
        const descuento = beneficio
          ? calcularDescuento(
              { tipoDescuento: beneficio.tipoDescuento, valor: Number(beneficio.valor) },
              c.total,
            )
          : 0;
        expect(Number(aplicado?.montoDescontado ?? 0)).toBe(descuento);
        expect(monto).toBe(Math.round((c.total - descuento) * 100) / 100);
        const acreditaciones = salida.movimientosPuntos.filter(
          (m) => m.pagoId === c.pagoAprobadoId && m.tipo === 'ACREDITACION',
        );
        const puntos = calcularPuntos(monto, PUNTOS_POR_UNIDAD);
        if (puntos === 0) expect(acreditaciones).toHaveLength(0);
        else expect(acreditaciones.map((m) => m.puntos)).toEqual([puntos]);
      }
    }
  });

  it('no crea la acreditación cuando el pago queda en $0 ni cuando da 0 puntos', () => {
    // Totales de $50 dan 0 puntos; con $5.000 el monto fijo de $8.000 cubre todo.
    let ceros = 0;
    for (const semilla of semillas) {
      const azar = crearAzar(5000 + semilla);
      const cuentas = doceCuentas(azar, () => (azar() < 0.5 ? 50 : 5000));
      const salida = generar(semilla, cuentas);
      for (const c of cuentas) {
        const monto = salida.montoPago.get(c.pagoAprobadoId)!;
        if (monto === 0) ceros++;
        const hay = salida.movimientosPuntos.some(
          (m) => m.pagoId === c.pagoAprobadoId && m.tipo === 'ACREDITACION',
        );
        expect(hay).toBe(calcularPuntos(monto, PUNTOS_POR_UNIDAD) > 0);
      }
    }
    expect(ceros).toBeGreaterThan(0);
  });

  it('cuadra la cuenta de fidelidad con sus movimientos, visitas y pagos', () => {
    for (const { cuentas, salida } of corridas) {
      expect(salida.cuentasFidelidad).toHaveLength(3);
      for (const cf of salida.cuentasFidelidad) {
        expect(cf.restauranteId).toBe(RESTAURANTE);
        const suyas = cuentas.filter((c) => c.comensalId === cf.comensalId);
        const movimientos = salida.movimientosPuntos.filter((m) => m.cuentaFidelidadId === cf.id);
        expect(cf.puntos).toBe(movimientos.reduce((t, m) => t + m.puntos, 0));
        expect(cf.cantidadVisitas).toBe(suyas.length);
        expect(salida.visitas.filter((v) => v.cuentaFidelidadId === cf.id)).toHaveLength(
          suyas.length,
        );
        const suma = suyas.reduce((t, c) => t + salida.montoPago.get(c.pagoAprobadoId)!, 0);
        expect(Number(cf.montoAcumulado)).toBeCloseTo(suma, 2);
      }
    }
  });

  it('aplica como máximo un beneficio por pago', () => {
    for (const { salida } of corridas) {
      const pagos = salida.aplicados.map((a) => a.pagoId);
      expect(new Set(pagos).size).toBe(pagos.length);
    }
  });

  it('con la misma semilla la salida es idéntica', () => {
    const { cuentas } = corridas[3]!;
    expect(generar(4, cuentas)).toEqual(generar(4, cuentas));
  });

  describe('a escala', () => {
    // 2.000 cuentas de 300 comensales, repartidas por todo el semestre.
    const escala = [1, 2, 3].map((semilla) => {
      const azar = crearAzar(77 + semilla);
      const cuentas = Array.from({ length: 2000 }, () =>
        cuenta(
          azar,
          `c${Math.floor(azar() ** 1.5 * 300)}`,
          DIAS[azar.entero(0, DIAS.length - 1)]!,
          azar.entero(30_000, 150_000),
        ),
      );
      return { cuentas, salida: generar(semilla, cuentas) };
    });

    it('la proporción de pagos con beneficio está entre 8 % y 16 %', () => {
      for (const { cuentas, salida } of escala) {
        const proporcion = salida.aplicados.length / cuentas.length;
        expect(proporcion).toBeGreaterThanOrEqual(0.08);
        expect(proporcion).toBeLessThanOrEqual(0.16);
      }
    });

    it('la promoción solo se aplica en su vigencia y su stock es 150 menos los usos', () => {
      for (const { cuentas, salida } of escala) {
        const promo = porNombre(salida, 'Promoción de aniversario');
        const usos = salida.aplicados.filter((a) => a.beneficioId === promo.id);
        for (const a of usos) {
          const c = cuentas.find((x) => x.pagoAprobadoId === a.pagoId)!;
          expect(c.pagoEn.getTime()).toBeGreaterThanOrEqual(
            (promo.vigenciaDesde as Date).getTime(),
          );
          expect(c.pagoEn.getTime()).toBeLessThan((promo.vigenciaHasta as Date).getTime());
        }
        expect(promo.stockDisponible).toBe(150 - usos.length);
        expect(promo.stockDisponible as number).toBeGreaterThanOrEqual(0);
      }
      expect(
        escala.some(({ salida }) => {
          const promo = porNombre(salida, 'Promoción de aniversario');
          return salida.aplicados.some((a) => a.beneficioId === promo.id);
        }),
      ).toBe(true);
    });

    it('el canje de puntos aparece y los cuatro beneficios se usan', () => {
      for (const { salida } of escala) {
        for (const b of salida.beneficios) {
          expect(salida.aplicados.some((a) => a.beneficioId === b.id)).toBe(true);
        }
      }
    });
  });
});

describe('aplicarMontoPago', () => {
  it('actualiza el monto del pago y el total del comprobante, y quita el método si queda en $0', () => {
    const pagos = [
      { id: 'p1', monto: 100, metodo: 'TARJETA' as const, referenciaExterna: '12345678901' },
      { id: 'p2', monto: 50, metodo: 'TARJETA' as const, referenciaExterna: '12345678902' },
      { id: 'rechazado', monto: 70, metodo: 'TARJETA' as const, referenciaExterna: null },
    ];
    const comprobantes = [
      { pagoId: 'p1', total: 100 },
      { pagoId: 'p2', total: 50 },
    ];
    aplicarMontoPago(
      pagos,
      comprobantes,
      new Map([
        ['p1', 90],
        ['p2', 0],
      ]),
    );
    // Un pago de $0 queda sin método y con la referencia `SIN-COBRO-<id>`, como en el servicio de pagos.
    expect(pagos).toEqual([
      { id: 'p1', monto: 90, metodo: 'TARJETA', referenciaExterna: '12345678901' },
      { id: 'p2', monto: 0, metodo: null, referenciaExterna: 'SIN-COBRO-p2' },
      { id: 'rechazado', monto: 70, metodo: 'TARJETA', referenciaExterna: null },
    ]);
    expect(comprobantes).toEqual([
      { pagoId: 'p1', total: 90 },
      { pagoId: 'p2', total: 0 },
    ]);
  });
});
