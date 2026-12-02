import { motivoDeCancelacion } from './cierre';
import { MOTIVO_CAMBIO_DE_HORARIO, MOTIVO_DIA_DE_CIERRE } from './reserva';

const almuerzoYCena = [
  { horaInicio: '12:00', horaFin: '16:00' },
  { horaInicio: '20:00', horaFin: '00:00' },
];
const abierta = { franjas: almuerzoYCena, diasCierre: [] as never[] };

// 2026-11-03 es martes. 21:00 y 13:00 en Argentina.
const cena = new Date('2026-11-04T00:00:00.000Z');
const almuerzo = new Date('2026-11-03T16:00:00.000Z');

describe('motivoDeCancelacion', () => {
  it('un día que se agrega a los de cierre cancela con el motivo del cierre', () => {
    const nuevo = { ...abierta, diasCierre: ['MARTES' as const] };
    expect(motivoDeCancelacion(cena, abierta, nuevo)).toBe(MOTIVO_DIA_DE_CIERRE);
  });

  it('otro día de la semana no se toca', () => {
    const nuevo = { ...abierta, diasCierre: ['LUNES' as const] };
    expect(motivoDeCancelacion(cena, abierta, nuevo)).toBeNull();
  });

  it('un día que ya estaba cerrado no cancela de nuevo', () => {
    const cerrada = { ...abierta, diasCierre: ['MARTES' as const] };
    expect(motivoDeCancelacion(cena, cerrada, cerrada)).toBeNull();
  });

  it('un horario acortado deja afuera la reserva que ya no cae en un servicio', () => {
    const nuevo = { ...abierta, franjas: [{ horaInicio: '12:00', horaFin: '16:00' }] };
    expect(motivoDeCancelacion(cena, abierta, nuevo)).toBe(MOTIVO_CAMBIO_DE_HORARIO);
    expect(motivoDeCancelacion(almuerzo, abierta, nuevo)).toBeNull();
  });

  it('un inicio que sigue en algún servicio no se cancela aunque cambie el reparto', () => {
    const nuevo = { ...abierta, franjas: [{ horaInicio: '12:00', horaFin: '00:00' }] };
    expect(motivoDeCancelacion(cena, abierta, nuevo)).toBeNull();
  });

  it('una reserva que ya estaba fuera del horario vigente no se cancela', () => {
    const afuera = new Date('2026-11-03T19:00:00.000Z'); // 16:00, entre servicios
    const nuevo = { ...abierta, franjas: [{ horaInicio: '12:00', horaFin: '13:00' }] };
    expect(motivoDeCancelacion(afuera, abierta, nuevo)).toBeNull();
  });
});
