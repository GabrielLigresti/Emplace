import { describe, expect, it } from 'vitest';
import type {
  AlertaSimulador,
  AsistenteApertura,
  PersonalServicio,
  PronosticoFranja,
  SemanaEnCurso,
  ServicioEnCurso,
} from '@pgim/shared';
import {
  avisoDeAsignacion,
  avisoDePublicacion,
  lineaPersonalCompleto,
  pendientesDeSiguiente,
  pendientesEnCurso,
  resumenDeConfirmacion,
  resumenPorPersona,
  serviciosCubiertos,
  serviciosDeSiguiente,
  serviciosEnCurso,
  servicioInicial,
  textoConfiguracion,
  textoFaltante,
  textoHay,
  textoReservados,
  textoReservasNuevas,
  textoSinLibres,
  tituloDePendientes,
  type Pendiente,
  type ServicioVista,
} from './servicios';

const ALMUERZO = { id: 'f1', nombre: 'Almuerzo', orden: 1 };
const CENA = { id: 'f2', nombre: 'Cena', orden: 2 };
const VIERNES = '2026-12-11';

const pronostico = (fecha: string, franja = CENA): PronosticoFranja => ({
  fecha,
  franja,
  cubiertosReservados: 10,
  cubiertosEstimados: 40,
  limiteInferior: 30,
  limiteSuperior: 50,
  ingresoEstimado: 100000,
  metodo: 'RESERVAS_Y_PATRON',
  errorSemanal: null,
  demanda: [],
});

const personal = (p: Partial<PersonalServicio>): PersonalServicio => ({
  fecha: VIERNES,
  franja: CENA,
  arquetipo: 'MOZO',
  necesarios: 3,
  asignados: 2,
  ...p,
});

function siguiente(over: Partial<AsistenteApertura> = {}): AsistenteApertura {
  return {
    semanaDesde: '2026-12-07',
    semanasHistorial: 8,
    reservasNuevas: 0,
    pronosticos: [pronostico(VIERNES)],
    franjas: [ALMUERZO, CENA],
    diasCierre: [],
    planificacion: {
      id: 'p',
      estado: 'BORRADOR',
      semanaDesde: '2026-12-07',
      generadaEn: '2026-12-06T10:00:00Z',
      confirmadaEn: null,
      turnos: [
        { fecha: VIERNES, franja: CENA, empleadoId: 'e1', nombre: 'Ana', arquetipo: 'MOZO' },
      ],
      alertas: [],
      dotacion: [],
    },
    personal: [personal({})],
    ...over,
  };
}

const servicio = (over: Partial<ServicioEnCurso>): ServicioEnCurso => ({
  fecha: VIERNES,
  franja: CENA,
  estado: 'POR_VENIR',
  atendidos: 0,
  reservados: 0,
  estimado: 40,
  limiteInferior: 30,
  limiteSuperior: 50,
  previsto: 35,
  ingresoEstimado: 90000,
  demanda: [],
  turnos: [],
  personal: [],
  ...over,
});

function enCurso(servicios: ServicioEnCurso[], over: Partial<SemanaEnCurso> = {}): SemanaEnCurso {
  return {
    semanaDesde: '2026-12-07',
    franjas: [ALMUERZO, CENA],
    diasCierre: [],
    servicios,
    planificacion: { id: 'p', estado: 'CONFIRMADA' },
    faltantesStock: [],
    ...over,
  };
}

const alerta = (tipo: AlertaSimulador['tipo'], descripcion: string): AlertaSimulador => ({
  id: descripcion,
  tipo,
  severidad: 'CRITICA',
  descripcion,
  fecha: VIERNES,
  franja: CENA,
  arquetipo: null,
  cantidad: null,
});

describe('semana que viene', () => {
  it('mozos 3 necesarios y 2 asignados: falta 1 y pendiente con asignar', () => {
    const a = siguiente();
    const [s] = serviciosDeSiguiente(a);
    expect(s!.estado).toBe('POR_VENIR');
    expect(s!.cubiertos).toBe(40);
    expect(s!.reservados).toBe(10);
    expect(s!.personal).toEqual([{ arquetipo: 'MOZO', nombres: ['Ana'], necesarios: 3, falta: 1 }]);
    expect(pendientesDeSiguiente(a)).toEqual([
      {
        tipo: 'PERSONAL',
        titulo: 'Falta 1 mozo en la cena del viernes 11',
        detalle: 'Hay 2 de 3',
        grave: true,
        asignar: { fecha: VIERNES, franja: CENA, arquetipo: 'MOZO' },
      },
    ]);
  });

  it('sin nadie asignado, el pendiente dice lo que hace falta', () => {
    const a = siguiente({ personal: [personal({ necesarios: 2, asignados: 0 })] });
    expect(pendientesDeSiguiente(a)[0]!.detalle).toBe('Hacen falta 2 y no hay ninguno');
  });

  it('faltan 2 cocineros, con el artículo del almuerzo', () => {
    const a = siguiente({
      pronosticos: [pronostico(VIERNES, ALMUERZO)],
      personal: [
        personal({ franja: ALMUERZO, arquetipo: 'COCINERO', necesarios: 3, asignados: 1 }),
      ],
    });
    expect(pendientesDeSiguiente(a)[0]!.titulo).toBe(
      'Faltan 2 cocineros en el almuerzo del viernes 11',
    );
  });

  it('confirmada, sin alertas y con personal incompleto: pendiente con asignar', () => {
    const a = siguiente();
    a.planificacion.estado = 'CONFIRMADA';
    const p = pendientesDeSiguiente(a);
    expect(p).toHaveLength(1);
    expect(p[0]!.asignar).toBeDefined();
  });

  it('con más asignados que necesarios la falta es 0 y no hay pendiente', () => {
    const a = siguiente({ personal: [personal({ necesarios: 1, asignados: 3 })] });
    expect(serviciosDeSiguiente(a)[0]!.personal[0]!.falta).toBe(0);
    expect(pendientesDeSiguiente(a)).toEqual([]);
  });

  it('marca stock y mesas desde las alertas guardadas', () => {
    const a = siguiente({ personal: [] });
    a.planificacion.alertas = [
      alerta('FALTANTE_STOCK_PREVISTO', 'Falta harina'),
      alerta('CAPACIDAD_MESAS', 'No alcanzan las mesas'),
    ];
    const [s] = serviciosDeSiguiente(a);
    expect(s!.faltaStock).toBe(true);
    expect(s!.faltanMesas).toBe(true);
    expect(pendientesDeSiguiente(a).map((p) => p.tipo)).toEqual(['STOCK', 'MESAS']);
  });

  it('las alertas guardadas de personal no cuentan', () => {
    const a = siguiente({ personal: [] });
    a.planificacion.alertas = [alerta('FALTANTE_PERSONAL', 'Falta personal')];
    expect(pendientesDeSiguiente(a)).toEqual([]);
  });

  it('día de cierre: no genera servicio', () => {
    const a = siguiente({ diasCierre: ['VIERNES'] });
    expect(serviciosDeSiguiente(a)).toEqual([]);
    expect(pendientesDeSiguiente(a)).toEqual([]);
  });

  it('ordena el personal primero, después fecha y orden del servicio', () => {
    const a = siguiente({
      pronosticos: [pronostico(VIERNES, CENA), pronostico('2026-12-10', CENA)],
      personal: [personal({}), personal({ fecha: '2026-12-10' })],
    });
    a.planificacion.alertas = [
      { ...alerta('FALTANTE_STOCK_PREVISTO', 'Falta harina'), fecha: '2026-12-10' },
    ];
    expect(pendientesDeSiguiente(a).map((p) => p.tipo)).toEqual(['PERSONAL', 'PERSONAL', 'STOCK']);
    expect(pendientesDeSiguiente(a)[0]!.titulo).toContain('jueves 10');
  });
});

describe('semana en curso', () => {
  it('en curso: atendidos más reservados y sin faltantes de personal', () => {
    const [s] = serviciosEnCurso(
      enCurso([
        servicio({
          estado: 'EN_CURSO',
          atendidos: 2,
          reservados: 4,
          estimado: null,
          limiteInferior: null,
          limiteSuperior: null,
          ingresoEstimado: null,
          turnos: [{ empleadoId: 'e1', nombre: 'Ana', arquetipo: 'MOZO' }],
        }),
      ]),
    );
    expect(s!.cubiertos).toBe(6);
    expect(s!.personal).toEqual([
      { arquetipo: 'MOZO', nombres: ['Ana'], necesarios: null, falta: 0 },
    ]);
  });

  it('terminado: nombres, necesarios null y falta 0', () => {
    const [s] = serviciosEnCurso(
      enCurso([
        servicio({
          estado: 'TERMINADO',
          atendidos: 30,
          estimado: null,
          turnos: [{ empleadoId: 'e2', nombre: 'Beto', arquetipo: 'COCINERO' }],
        }),
      ]),
    );
    expect(s!.cubiertos).toBe(30);
    expect(s!.previsto).toBe(35);
    expect(s!.personal).toEqual([
      { arquetipo: 'COCINERO', nombres: ['Beto'], necesarios: null, falta: 0 },
    ]);
  });

  it('por venir confirmada con personal incompleto: pendiente con asignar', () => {
    const s = enCurso([
      servicio({
        turnos: [{ empleadoId: 'e1', nombre: 'Ana', arquetipo: 'MOZO' }],
        personal: [{ arquetipo: 'MOZO', necesarios: 3, asignados: 2 }],
      }),
    ]);
    const p = pendientesEnCurso(s);
    expect(p).toHaveLength(1);
    expect(p[0]!.asignar).toEqual({ fecha: VIERNES, franja: CENA, arquetipo: 'MOZO' });
    expect(serviciosEnCurso(s)[0]!.cubiertos).toBe(40);
  });

  it('en borrador o sin planificación no hay faltantes de personal ni para asignar', () => {
    const servicios = [
      servicio({ personal: [{ arquetipo: 'MOZO', necesarios: 3, asignados: 0 }] }),
    ];
    for (const planificacion of [{ id: 'p', estado: 'BORRADOR' as const }, null]) {
      const s = enCurso(servicios, { planificacion });
      expect(pendientesEnCurso(s)).toEqual([]);
      expect(serviciosEnCurso(s)[0]!.personal).toEqual([]);
    }
  });

  it('stock sale de faltantesStock', () => {
    const s = enCurso([servicio({})], {
      faltantesStock: [
        { descripcion: 'Falta aceite', severidad: 'ADVERTENCIA', fecha: VIERNES, franja: CENA },
      ],
    });
    expect(serviciosEnCurso(s)[0]!.faltaStock).toBe(true);
    const p = pendientesEnCurso(s);
    expect(p).toEqual([{ tipo: 'STOCK', titulo: 'Falta aceite', detalle: null, grave: false }]);
  });

  it('domingo con la cena en curso y nada por venir', () => {
    const s = enCurso([
      servicio({ fecha: '2026-12-13', estado: 'EN_CURSO', atendidos: 5, estimado: null }),
    ]);
    expect(pendientesEnCurso(s)).toEqual([]);
    expect(serviciosCubiertos(serviciosEnCurso(s))).toEqual({ cubiertos: 0, total: 0 });
  });

  it('día de cierre: no genera servicio', () => {
    expect(serviciosEnCurso(enCurso([servicio({})], { diasCierre: ['VIERNES'] }))).toEqual([]);
  });
});

describe('serviciosCubiertos', () => {
  it('cuenta solo los por venir', () => {
    const a = siguiente({
      pronosticos: [pronostico(VIERNES, ALMUERZO), pronostico(VIERNES, CENA)],
    });
    a.personal = [personal({ franja: ALMUERZO, necesarios: 2, asignados: 2 }), personal({})];
    expect(serviciosCubiertos(serviciosDeSiguiente(a))).toEqual({ cubiertos: 1, total: 2 });
  });
});

describe('servicioInicial', () => {
  const servicio = (k: string, over: Partial<ServicioVista> = {}): ServicioVista => ({
    clave: k,
    fecha: VIERNES,
    franja: CENA,
    estado: 'POR_VENIR',
    cubiertos: 10,
    limiteInferior: null,
    limiteSuperior: null,
    reservados: 0,
    previsto: null,
    ingreso: null,
    demanda: [],
    personal: [],
    faltaStock: false,
    personalConocido: true,
    faltanMesas: false,
    ...over,
  });
  const conFalta = { arquetipo: 'MOZO' as const, nombres: [], necesarios: 2, falta: 1 };

  it('elige primero el servicio con faltante de personal', () => {
    const lista = [servicio('a', { cubiertos: 50 }), servicio('b', { personal: [conFalta] })];
    expect(servicioInicial(lista, 'siguiente')).toBe('b');
    expect(servicioInicial(lista, 'actual')).toBe('b');
  });

  it('sin faltantes, la semana que viene elige el de más cubiertos', () => {
    const lista = [servicio('a', { cubiertos: 20 }), servicio('b', { cubiertos: 35 })];
    expect(servicioInicial(lista, 'siguiente')).toBe('b');
  });

  it('esta semana elige el primero por venir, si no el en curso, si no el último', () => {
    const t = (k: string) => servicio(k, { estado: 'TERMINADO' });
    expect(
      servicioInicial([t('a'), servicio('b', { estado: 'EN_CURSO' }), servicio('c')], 'actual'),
    ).toBe('c');
    expect(servicioInicial([t('a'), servicio('b', { estado: 'EN_CURSO' })], 'actual')).toBe('b');
    expect(servicioInicial([t('a'), t('b')], 'actual')).toBe('b');
    expect(servicioInicial([], 'actual')).toBeNull();
  });
});

// Servicios por venir de relleno: `faltan` de ellos con un mozo de menos.
function porVenir(total: number, faltan: number): ServicioVista[] {
  return Array.from({ length: total }, (_, i) => ({
    clave: `k${i}`,
    fecha: VIERNES,
    franja: CENA,
    estado: 'POR_VENIR' as const,
    cubiertos: 10,
    limiteInferior: null,
    limiteSuperior: null,
    reservados: 0,
    previsto: null,
    ingreso: null,
    demanda: [],
    personal: [
      { arquetipo: 'MOZO' as const, nombres: [], necesarios: 2, falta: i < faltan ? 1 : 0 },
    ],
    faltaStock: false,
    personalConocido: true,
    faltanMesas: false,
  }));
}

describe('lineaPersonalCompleto', () => {
  const linea = (
    servicios: ServicioVista[],
    vista: 'siguiente' | 'actual',
    hayPendientes = true,
    personalConocido = true,
  ) => lineaPersonalCompleto({ servicios, vista, hayPendientes, personalConocido });

  it('con faltantes de personal, habla de los otros servicios', () => {
    expect(linea(porVenir(14, 1), 'siguiente')).toBe(
      'Los otros 13 servicios tienen el personal completo',
    );
    expect(linea(porVenir(7, 1), 'actual')).toBe(
      'Los otros 6 servicios por venir tienen el personal completo',
    );
  });

  it('singulares', () => {
    expect(linea(porVenir(2, 1), 'siguiente')).toBe('El otro servicio tiene el personal completo');
    expect(linea(porVenir(2, 1), 'actual')).toBe(
      'El otro servicio por venir tiene el personal completo',
    );
    expect(linea(porVenir(1, 0), 'siguiente')).toBe('El servicio tiene el personal completo');
    expect(linea(porVenir(1, 0), 'actual')).toBe(
      'El servicio por venir tiene el personal completo',
    );
  });

  it('con pendientes que no son de personal, cuenta todos los servicios', () => {
    expect(linea(porVenir(14, 0), 'siguiente')).toBe(
      'Los 14 servicios tienen el personal completo',
    );
  });

  it('sin ningún pendiente, esta semana suma que el stock alcanza', () => {
    expect(linea(porVenir(7, 0), 'actual', false)).toBe(
      'Los 7 servicios por venir tienen el personal completo y el stock alcanza',
    );
    expect(linea(porVenir(14, 0), 'siguiente', false)).toBe(
      'Los 14 servicios tienen el personal completo',
    );
  });

  it('sin nada por venir, con el personal desconocido o sin ningún servicio completo: nada', () => {
    expect(linea([], 'actual', false)).toBeNull();
    expect(linea(porVenir(7, 0), 'actual', false, false)).toBeNull();
    expect(linea(porVenir(3, 3), 'siguiente')).toBeNull();
  });
});

describe('resumenDeConfirmacion', () => {
  const pendiente = (tipo: Pendiente['tipo'], titulo: string): Pendiente => ({
    tipo,
    titulo,
    detalle: null,
    grave: false,
  });

  it('cuenta los servicios completos y lista los faltantes con su tono', () => {
    const r = resumenDeConfirmacion(porVenir(14, 1), [
      pendiente('PERSONAL', 'Falta 1 mozo en la cena del viernes 11'),
      pendiente('STOCK', 'No alcanza el kale'),
      pendiente('MESAS', 'Faltan mesas'),
    ]);
    expect(r.personal).toBe('13 de 14 servicios con el personal completo');
    expect(r.personalCompleto).toBe(false);
    expect(r.faltantes).toEqual([
      { tono: 'bad', texto: 'Falta 1 mozo en la cena del viernes 11' },
      { tono: 'warn', texto: 'No alcanza el kale' },
      { tono: 'warn', texto: 'Faltan mesas' },
    ]);
  });

  it('con un solo servicio, en singular; sin servicios, sin línea de personal', () => {
    expect(resumenDeConfirmacion(porVenir(1, 0), []).personal).toBe(
      '1 de 1 servicio con el personal completo',
    );
    expect(resumenDeConfirmacion([], []).personal).toBeNull();
  });

  it('el personal está completo solo si todos los servicios lo están', () => {
    expect(resumenDeConfirmacion(porVenir(3, 0), []).personalCompleto).toBe(true);
    expect(resumenDeConfirmacion(porVenir(3, 1), []).personalCompleto).toBe(false);
  });
});

describe('resumenPorPersona', () => {
  const turno = (
    empleadoId: string,
    nombre: string,
    arquetipo: 'MOZO' | 'COCINERO',
    dia = VIERNES,
  ) => ({
    fecha: dia,
    franja: CENA,
    empleadoId,
    nombre,
    arquetipo,
  });

  it('separa mozos y cocineros, de más a menos turnos y después por nombre', () => {
    const r = resumenPorPersona([
      turno('e2', 'Bianca Córdoba', 'MOZO'),
      turno('e2', 'Bianca Córdoba', 'MOZO', '2026-12-12'),
      turno('e3', 'Álvaro Paz', 'MOZO'),
      turno('e1', 'Ana Gil', 'MOZO'),
      turno('e1', 'Ana Gil', 'MOZO', '2026-12-12'),
      turno('e4', 'Carla Sosa', 'COCINERO'),
    ]);
    expect(r.mozos.map((p) => [p.nombre, p.texto])).toEqual([
      ['Ana Gil', '2 turnos'],
      ['Bianca Córdoba', '2 turnos'],
      ['Álvaro Paz', '1 turno'],
    ]);
    expect(r.cocineros.map((p) => [p.nombre, p.texto])).toEqual([['Carla Sosa', '1 turno']]);
  });

  it('sin turnos, las dos listas vacías', () => {
    expect(resumenPorPersona([])).toEqual({ mozos: [], cocineros: [] });
  });
});

describe('textoReservasNuevas', () => {
  it('singular, plural y ninguna', () => {
    expect(textoReservasNuevas(1)).toBe('Entró 1 reserva desde que se generó.');
    expect(textoReservasNuevas(4)).toBe('Entraron 4 reservas desde que se generó.');
    expect(textoReservasNuevas(0)).toBeNull();
  });
});

describe('textos cortos de la celda', () => {
  it('faltante: sin cantidad con uno, con cantidad con más', () => {
    expect(textoFaltante('MOZO', 1)).toBe('Falta mozo');
    expect(textoFaltante('COCINERO', 1)).toBe('Falta cocinero');
    expect(textoFaltante('MOZO', 2)).toBe('Faltan 2 mozos');
  });

  it('reservados', () => {
    expect(textoReservados(0)).toBe('Sin reservas');
    expect(textoReservados(1)).toBe('1 reservado');
    expect(textoReservados(5)).toBe('5 reservados');
  });
});

describe('textoHay', () => {
  it('con alguien, «Hay n de m»; sin nadie, lo que hace falta', () => {
    expect(textoHay(2, 1)).toBe('Hay 1 de 2');
    expect(textoHay(1, 0)).toBe('Hace falta 1 y no hay ninguno');
    expect(textoHay(2, 0)).toBe('Hacen falta 2 y no hay ninguno');
  });
});

describe('puestos sin personal necesario', () => {
  it('semana que viene: un puesto con 0 necesarios y 0 asignados no aparece', () => {
    const a = siguiente();
    a.personal = [personal({ necesarios: 0, asignados: 0 }), personal({ arquetipo: 'COCINERO' })];
    const [s] = serviciosDeSiguiente(a);
    expect(s!.personal.map((p) => p.arquetipo)).toEqual(['COCINERO']);
    expect(s!.personalConocido).toBe(true);
  });

  it('semana en curso: el personal es conocido solo con la semana confirmada', () => {
    const s = (estado: 'CONFIRMADA' | 'BORRADOR') =>
      serviciosEnCurso(
        enCurso([servicio({ personal: [personal({ necesarios: 0, asignados: 0 })] })], {
          planificacion: { id: 'p', estado },
        }),
      )[0]!;
    expect(s('CONFIRMADA').personal).toEqual([]);
    expect(s('CONFIRMADA').personalConocido).toBe(true);
    expect(s('BORRADOR').personalConocido).toBe(false);
  });
});

describe('textoSinLibres', () => {
  it('los dos motivos, con sus singulares y plurales', () => {
    expect(textoSinLibres('MOZO', 2, 5)).toEqual({
      titulo: 'No hay mozos libres',
      detalle: '2 ya trabajan a esa hora y 5 llegaron a su tope de horas de la semana.',
    });
    expect(textoSinLibres('COCINERO', 1, 1)).toEqual({
      titulo: 'No hay cocineros libres',
      detalle: '1 ya trabaja a esa hora y 1 llegó a su tope de horas de la semana.',
    });
  });

  it('un solo motivo', () => {
    expect(textoSinLibres('MOZO', 3, 0).detalle).toBe('3 ya trabajan a esa hora.');
    expect(textoSinLibres('MOZO', 0, 1).detalle).toBe('1 llegó a su tope de horas de la semana.');
  });

  it('sin empleados de ese puesto, no inventa números', () => {
    expect(textoSinLibres('MOZO', 0, 0).detalle).toBe(
      'Todavía no hay mozos cargados en la sucursal.',
    );
    expect(textoSinLibres('COCINERO', 0, 0).detalle).toBe(
      'Todavía no hay cocineros cargados en la sucursal.',
    );
  });
});

describe('textos de los pendientes y de asignar', () => {
  it('título de los pendientes', () => {
    expect(tituloDePendientes('actual', false)).toBe('Falta resolver');
    expect(tituloDePendientes('siguiente', false)).toBe('Para revisar antes de confirmar');
    expect(tituloDePendientes('siguiente', true)).toBe('Alertas de la semana');
  });

  it('aviso de publicación del turno', () => {
    expect(avisoDePublicacion(false)).toBe('El turno se publica cuando confirmes la semana.');
    expect(avisoDePublicacion(true)).toBe(
      'El turno le aparece enseguida en «Mis turnos». Después no se puede quitar.',
    );
  });

  it('aviso al asignar', () => {
    expect(avisoDeAsignacion('Ana Pérez', VIERNES, CENA)).toBe(
      'Ana Pérez quedó en la cena del viernes 11',
    );
  });
});

describe('textoConfiguracion', () => {
  it('en la semana que viene sin confirmar, pide regenerar', () => {
    expect(textoConfiguracion('siguiente', false)).toBe(
      'Para aplicar los cambios a la semana que viene, regenerala.',
    );
  });

  it('confirmada o en la semana en curso, avisa que se recalcula el personal', () => {
    const t =
      'El personal necesario se vuelve a calcular con estos valores. Los turnos ya asignados no cambian.';
    expect(textoConfiguracion('siguiente', true)).toBe(t);
    expect(textoConfiguracion('actual', false)).toBe(t);
  });
});
