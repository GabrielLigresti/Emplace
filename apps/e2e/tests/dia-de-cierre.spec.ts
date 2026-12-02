import { expect, test } from '@playwright/test';
import { ejecutarSql, ingresarComensal, ingresarEmpleado } from '../lib/base';

// CU-13: el gerente agrega un día de cierre a Centro. La pantalla avisa de la
// reserva pendiente de ese día de la semana; al confirmar se cancela y el
// comensal la ve en "Mis reservas" con el motivo. Al final se quita el día de
// cierre (por SQL, aunque la prueba falle) para no afectar a las demás pruebas.

const EMAIL_COMENSAL = 'comensal2@demo.pgim.test';

test('el gerente cierra un día con una reserva tomada y el comensal la ve cancelada con el motivo', async ({
  browser,
}) => {
  // Una reserva pendiente dentro de unos días, a las 21:00 (hora de Argentina, UTC−3).
  const fecha = new Date(Date.now() + 5 * 24 * 3_600_000);
  const [anio, mes, dia] = fecha
    .toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
    .split('-')
    .map(Number) as [number, number, number];
  const inicio = new Date(Date.UTC(anio, mes - 1, dia, 21 + 3));
  const diaSemana = inicio
    .toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'America/Argentina/Buenos_Aires' })
    .replace(/^./, (c) => c.toUpperCase());

  const comensal = await (await browser.newContext()).newPage();
  await ingresarComensal(comensal, EMAIL_COMENSAL);
  const busqueda = await comensal.request.get('/api/publico/buscar?q=milanesa');
  const resultados = (await busqueda.json()) as {
    restaurante: { nombre: string };
    sucursal: { id: string; nombre: string };
  }[];
  const centro = resultados.find((r) => r.sucursal.nombre === 'Centro');
  expect(centro).toBeDefined();
  const reserva = await comensal.request.post('/api/comensal/reservas', {
    data: {
      sucursalId: centro!.sucursal.id,
      inicio: inicio.toISOString(),
      personas: 2,
      mesaId: null,
    },
  });
  expect(reserva.status()).toBe(201);

  try {
    const gerente = await (await browser.newContext()).newPage();
    await ingresarEmpleado(gerente, 'admin@demo.pgim.test');
    await gerente.goto('/panel/sucursales');
    await gerente
      .getByRole('row', { name: /Centro/ })
      .getByRole('button', { name: 'Editar' })
      .click();
    await gerente.getByLabel(diaSemana, { exact: true }).check();
    await gerente.getByRole('button', { name: 'Guardar', exact: true }).click();

    // 409 con la lista: aparece la confirmación con la reserva de ese día.
    const confirmacion = gerente.getByRole('alertdialog');
    await expect(confirmacion).toContainText('queda fuera');
    await expect(confirmacion).toContainText(/Lucía Comensal|comensal2/);
    await confirmacion.getByRole('button', { name: 'Guardar y cancelar la reserva' }).click();
    await expect(gerente.getByRole('row', { name: /Centro/ })).toContainText(
      `Cierra los ${diaSemana.toLowerCase()}`,
    );

    // El comensal ve la reserva cancelada con el motivo.
    await comensal.goto('/reservas');
    await expect(comensal.getByText('Cancelada: El local cierra ese día').first()).toBeVisible();
  } finally {
    ejecutarSql(`UPDATE sucursal SET dias_cierre = '{}' WHERE nombre = 'Centro';`);
  }
});
