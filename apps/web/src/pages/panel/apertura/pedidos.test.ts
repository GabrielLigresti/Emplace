import { describe, expect, it } from 'vitest';
import { crearPedidos } from './pedidos';

describe('crearPedidos', () => {
  it('solo el último pedido sigue vigente', () => {
    const p = crearPedidos();
    const viejo = p.nuevo();
    const reciente = p.nuevo();
    expect(p.vigente(viejo)).toBe(false);
    expect(p.vigente(reciente)).toBe(true);
  });

  it('invalidar descarta lo que estaba en vuelo', () => {
    const p = crearPedidos();
    const t = p.nuevo();
    p.invalidar();
    expect(p.vigente(t)).toBe(false);
  });
});
