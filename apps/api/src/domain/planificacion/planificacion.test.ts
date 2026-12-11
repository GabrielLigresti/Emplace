import { estadoDePlanificacion } from './planificacion';

describe('estadoDePlanificacion', () => {
  it('BORRADOR se puede regenerar y confirmar', () => {
    const estado = estadoDePlanificacion('BORRADOR');
    expect(() => estado.regenerar()).not.toThrow();
    expect(estado.confirmar()).toBe('CONFIRMADA');
  });

  it('CONFIRMADA rechaza regenerar y confirmar con 409', () => {
    const estado = estadoDePlanificacion('CONFIRMADA');
    expect(() => estado.regenerar()).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => estado.confirmar()).toThrow(expect.objectContaining({ status: 409 }));
  });

  it('BORRADOR admite asignar un turno y no publica; CONFIRMADA lo admite y publica', () => {
    expect(estadoDePlanificacion('BORRADOR').asignarTurno()).toEqual({ publica: false });
    expect(estadoDePlanificacion('CONFIRMADA').asignarTurno()).toEqual({ publica: true });
  });

  it('CONFIRMADA sigue rechazando regenerar tras admitir turnos', () => {
    const estado = estadoDePlanificacion('CONFIRMADA');
    estado.asignarTurno();
    expect(() => estado.regenerar()).toThrow(expect.objectContaining({ status: 409 }));
  });
});
