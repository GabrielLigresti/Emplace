import { franjaServicioInputSchema, primerHuecoLibre, sucursalInputSchema } from '@pgim/shared';

const base = {
  nombre: 'Centro',
  direccion: 'Calle 1',
  barrio: 'PALERMO' as const,
  toleranciaNoShowMin: 15,
  diasCierre: [],
};

function mensajes(franjas: unknown[]) {
  const r = sucursalInputSchema.safeParse({ ...base, franjas });
  return r.success ? [] : r.error.issues.map((i) => [i.path.join('.'), i.message]);
}

describe('franjaServicioInputSchema', () => {
  const franja = (horaInicio: string, horaFin: string) =>
    franjaServicioInputSchema.safeParse({ nombre: 'Cena', horaInicio, horaFin });

  it('acepta un servicio con al menos una hora en punto completa', () => {
    expect(franja('12:00', '13:00').success).toBe(true);
    expect(franja('12:30', '14:00').success).toBe(true);
    expect(franja('20:00', '00:00').success).toBe(true);
  });

  it('rechaza 12:30-13:30: dura una hora pero no tiene una hora en punto completa', () => {
    const r = franja('12:30', '13:30');
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe(
      'Cada servicio tiene que cubrir al menos una hora completa, por ejemplo de 12:00 a 13:00',
    );
  });

  it('rechaza un servicio de menos de una hora', () => {
    expect(franja('12:00', '12:45').success).toBe(false);
  });

  it('con la hora vacía da un solo mensaje, el de la hora', () => {
    const r = franja('', '13:00');
    expect(r.error?.issues.map((i) => i.message)).toEqual(['Ingresá la hora']);
  });

  it('con una hora mal escrita pide una hora válida, con un solo mensaje', () => {
    const r = franja('25:00', '13:00');
    expect(r.error?.issues.map((i) => i.message)).toEqual([
      'Ingresá una hora válida, por ejemplo 21:30',
    ]);
  });

  it('con el fin igual o anterior al inicio avisa que el fin tiene que ser posterior', () => {
    for (const [i, f] of [
      ['14:00', '12:00'],
      ['12:00', '12:00'],
    ] as const) {
      expect(franja(i, f).error?.issues.map((x) => x.message)).toEqual([
        'La hora de fin tiene que ser posterior a la de inicio',
      ]);
    }
  });

  it('rechaza 00:00-00:00 por durar 24 horas', () => {
    const r = franja('00:00', '00:00');
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.message)).toContain('Un servicio no puede durar 24 horas');
  });
});

describe('sucursalInputSchema: servicios repetidos', () => {
  const id = '0190a000-0000-7000-8000-000000000001';

  it('marca el id repetido entre servicios', () => {
    expect(
      mensajes([
        { id, nombre: 'Almuerzo', horaInicio: '12:00', horaFin: '15:00' },
        { id, nombre: 'Cena', horaInicio: '20:00', horaFin: '23:00' },
      ]),
    ).toContainEqual(['franjas.1.id', 'Hay un servicio repetido']);
  });
});

describe('primerHuecoLibre', () => {
  it('propone el primer hueco de al menos una hora completa', () => {
    expect(primerHuecoLibre([{ horaInicio: '00:00', horaFin: '16:00' }])).toEqual({
      horaInicio: '16:00',
      horaFin: '20:00',
    });
    expect(
      primerHuecoLibre([
        { horaInicio: '00:00', horaFin: '12:30' },
        { horaInicio: '14:00', horaFin: '00:00' },
      ]),
    ).toEqual({ horaInicio: '13:00', horaFin: '14:00' });
  });

  it('sin hueco devuelve horas vacías', () => {
    expect(
      primerHuecoLibre([
        { horaInicio: '00:00', horaFin: '12:00' },
        { horaInicio: '12:30', horaFin: '00:00' },
      ]),
    ).toEqual({ horaInicio: '', horaFin: '' });
  });

  it('con el hueco hasta medianoche termina en 00:00 y sin servicios propone desde las 6:00', () => {
    expect(primerHuecoLibre([{ horaInicio: '00:00', horaFin: '22:00' }])).toEqual({
      horaInicio: '22:00',
      horaFin: '00:00',
    });
    expect(primerHuecoLibre([])).toEqual({ horaInicio: '06:00', horaFin: '10:00' });
  });

  it('con Almuerzo y Cena por defecto propone la mañana, y la madrugada solo si no queda otro hueco', () => {
    expect(
      primerHuecoLibre([
        { horaInicio: '12:00', horaFin: '16:00' },
        { horaInicio: '20:00', horaFin: '00:00' },
      ]),
    ).toEqual({ horaInicio: '06:00', horaFin: '10:00' });
    expect(primerHuecoLibre([{ horaInicio: '06:00', horaFin: '00:00' }])).toEqual({
      horaInicio: '00:00',
      horaFin: '04:00',
    });
  });
});
