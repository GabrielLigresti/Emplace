import { expect, test } from '@playwright/test';
import { ejecutarSql, ingresarComensal, ingresarEmpleado } from '../lib/base';

// CU-13: el administrador (el gerente de la demo no edita sucursales) agrega un día de cierre a Centro. La pantalla avisa de la
// reserva pendiente de ese día de la semana; al confirmar se cancela y el
// comensal la ve en "Mis reservas" con el motivo. Al final se quita el día de
// cierre (por SQL, aunque la prueba falle) para no afectar a las demás pruebas.

const EMAIL_COMENSAL = 'comensal2@demo.pgim.test';

test('el gerente cierra un día con una reserva tomada y el comensal la ve cancelada con el motivo', async ({
  browser,
}) => {
  // Una reserva pendiente dentro de unos días, a las 21:00 (hora de Argentina, UTC−3).
  // Nunca un sábado: la seed deja todas las mesas de Centro reservadas el sábado de la
  // semana próxima y no habría mesa libre. Las reservas sembradas son solo de ese día.
  const diaDeSemana = (f: Date) =>
    f.toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'America/Argentina/Buenos_Aires' });
  let fecha = new Date(Date.now() + 2 * 24 * 3_600_000);
  while (diaDeSemana(fecha) === 'sábado') fecha = new Date(fecha.getTime() + 24 * 3_600_000);
  const [anio, mes, dia] = fecha
    .toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
    .split('-')
    .map(Number) as [number, number, number];
  const inicio = new Date(Date.UTC(anio, mes - 1, dia, 21 + 3));
  const diaSemana = diaDeSemana(inicio).replace(/^./, (c) => c.toUpperCase());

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
    const plural = diaSemana.toLowerCase().replace(/(?<!s)$/, 's');
    await expect(gerente.getByRole('row', { name: /Centro/ })).toContainText(
      `Cierra los ${plural}`,
    );
    await expect(gerente.getByText('Se guardó la sucursal y se canceló 1 reserva.')).toBeVisible();

    // El comensal, conectado, recibe el aviso; lo sigue viendo al pasar a "Mis reservas".
    await expect(comensal.getByText('Se canceló tu reserva')).toBeVisible();
    await comensal.getByRole('navigation', { name: 'Secciones' }).getByText('Reservas').click();
    await expect(comensal).toHaveURL(/\/reservas/);
    await expect(comensal.getByText('Se canceló tu reserva')).toBeVisible();
    await expect(comensal.getByText('Cancelada: El local cierra ese día').first()).toBeVisible();
  } finally {
    ejecutarSql(`UPDATE sucursal SET dias_cierre = '{}' WHERE nombre = 'Centro';`);
    // La reserva de la prueba (cancelada o no) se borra: otra corrida sobre la misma base
    // chocaría con ella.
    ejecutarSql(
      `DELETE FROM reserva WHERE inicio = '${inicio.toISOString()}' AND comensal_id = (SELECT id FROM usuario WHERE email = '${EMAIL_COMENSAL}');`,
    );
  }
});
