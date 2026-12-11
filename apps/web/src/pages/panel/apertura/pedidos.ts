// Numera los pedidos de una vista para descartar las respuestas viejas: solo el último pedido
// (o ninguno, tras invalidar) puede escribir su resultado.
export function crearPedidos() {
  let actual = 0;
  return {
    nuevo: () => ++actual,
    vigente: (token: number) => token === actual,
    invalidar: () => {
      actual++;
    },
  };
}
