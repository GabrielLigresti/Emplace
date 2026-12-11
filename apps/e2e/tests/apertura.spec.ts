import { expect, test } from '@playwright/test';
import { ejecutarSql, ingresarEmpleado } from '../lib/base';

// CU-09: el gerente entra al asistente de apertura, ve la semana que viene con su botón
// de confirmar, pasa a «Esta semana» (que se recuerda al recargar y no se confirma) y cubre
// con un mozo un faltante de personal.
//
// El faltante se prepara por SQL sobre la planificación de la semana que viene (la que la
// pantalla genera al abrirse): se borra un turno de mozo. Los necesarios salen del
// pronóstico guardado, así que el puesto queda sin cubrir; además se guarda la alerta
// FALTANTE_PERSONAL, como la dejaría la planificación.
// Antes de tocar nada se guarda una copia de los turnos y de las alertas de esa
// planificación, y al final (aunque la prueba falle) se restauran. La prueba no confirma la
// semana. No depende del día ni de la hora: la semana es la última planificación en borrador de Centro.

const PLAN = `(SELECT p.id FROM planificacion_turnos p JOIN sucursal s ON s.id = p.sucursal_id
  WHERE s.nombre = 'Centro' AND p.estado = 'BORRADOR' ORDER BY p.semana_desde DESC LIMIT 1)`;

// Idempotente: sin copia no hace nada, así que también limpia lo que dejó una corrida
// cortada a la mitad. Si la seed del global-setup ya borró la planificación (o sus empleados o
// franjas), solo reinserta lo que todavía tiene a qué colgarse; el DROP va siempre.
function restaurar() {
  ejecutarSql(`
    DO $$ BEGIN
      IF to_regclass('e2e_apertura_plan') IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM planificacion_turnos WHERE id IN (SELECT id FROM e2e_apertura_plan)) THEN
          DELETE FROM turno WHERE planificacion_id IN (SELECT id FROM e2e_apertura_plan);
          INSERT INTO turno SELECT * FROM e2e_apertura_turno t
            WHERE EXISTS (SELECT 1 FROM empleado e WHERE e.usuario_id = t.empleado_id)
              AND EXISTS (SELECT 1 FROM franja_servicio f WHERE f.id = t.franja_id);
          DELETE FROM alerta
            WHERE tipo = 'FALTANTE_PERSONAL' AND planificacion_id IN (SELECT id FROM e2e_apertura_plan);
          INSERT INTO alerta SELECT * FROM e2e_apertura_alerta a
            WHERE a.franja_id IS NULL OR EXISTS (SELECT 1 FROM franja_servicio f WHERE f.id = a.franja_id);
        END IF;
        DROP TABLE e2e_apertura_turno, e2e_apertura_alerta, e2e_apertura_plan;
      END IF;
    END $$;
  `);
}

function guardarCopiaYPrepararFaltante() {
  ejecutarSql(`
    CREATE TABLE e2e_apertura_plan AS SELECT ${PLAN} AS id;
    CREATE TABLE e2e_apertura_turno AS SELECT * FROM turno WHERE planificacion_id = ${PLAN};
    CREATE TABLE e2e_apertura_alerta AS
      SELECT * FROM alerta WHERE tipo = 'FALTANTE_PERSONAL' AND planificacion_id = ${PLAN};
    DO $$
    DECLARE t record;
    BEGIN
      SELECT x.id, x.planificacion_id, x.sucursal_id, x.fecha, x.franja_id INTO t
        FROM turno x
        JOIN empleado e ON e.usuario_id = x.empleado_id
        JOIN rol r ON r.id = e.rol_id
        WHERE x.planificacion_id = ${PLAN} AND r.arquetipo = 'MOZO'
          AND NOT EXISTS (
            SELECT 1 FROM alerta a
            WHERE a.planificacion_id = x.planificacion_id AND a.tipo = 'FALTANTE_PERSONAL'
              AND a.fecha_servicio = x.fecha AND a.franja_id = x.franja_id AND a.arquetipo = 'MOZO')
        ORDER BY x.fecha, x.franja_id LIMIT 1;
      IF NOT FOUND THEN RAISE EXCEPTION 'No hay un turno de mozo en un servicio sin faltante'; END IF;
      DELETE FROM turno WHERE id = t.id;
      UPDATE alerta SET cantidad = coalesce(cantidad, 0) + 1
        WHERE planificacion_id = t.planificacion_id AND tipo = 'FALTANTE_PERSONAL'
          AND fecha_servicio = t.fecha AND franja_id = t.franja_id AND arquetipo = 'MOZO';
      IF NOT FOUND THEN
        INSERT INTO alerta (id, sucursal_id, planificacion_id, tipo, severidad, descripcion,
            fecha_servicio, franja_id, arquetipo, cantidad)
          VALUES (gen_random_uuid(), t.sucursal_id, t.planificacion_id, 'FALTANTE_PERSONAL',
            'CRITICA', 'Falta un mozo', t.fecha, t.franja_id, 'MOZO', 1);
      END IF;
    END $$;
  `);
}

test('el gerente ve la semana que viene, pasa a la semana en curso y cubre un faltante de mozo', async ({
  browser,
}) => {
  restaurar();
  const gerente = await (await browser.newContext()).newPage();
  await ingresarEmpleado(gerente, 'gerente@demo.pgim.test');

  try {
    // La semana que viene es la vista inicial y se puede confirmar.
    await gerente.goto('/panel/apertura');
    const selector = gerente.getByRole('radiogroup', { name: 'Semana' });
    await expect(selector.getByRole('radio', { name: 'Semana que viene' })).toBeChecked();
    await expect(gerente.getByRole('button', { name: 'Confirmar turnos' }).first()).toBeVisible();
    // Los faltantes de mozo que ya tiene la semana: la pantalla de la seed puede traer varios.
    const filas = gerente.getByRole('listitem').filter({ hasText: /Falta(n)? \d+ mozos? en/ });
    const titulos = async () =>
      (await filas.allTextContents()).map((t) => t.split('Hay ')[0]!.trim());
    const previos = await titulos();

    // Esta semana: se recuerda al recargar y no tiene nada para confirmar.
    await selector.getByRole('radio', { name: 'Esta semana' }).click();
    await expect(selector.getByRole('radio', { name: 'Esta semana' })).toBeChecked();
    await expect(gerente).toHaveURL(/semana=actual/);
    await gerente.reload();
    await expect(
      gerente
        .getByRole('radiogroup', { name: 'Semana' })
        .getByRole('radio', { name: 'Esta semana' }),
    ).toBeChecked();
    await expect(gerente.getByRole('button', { name: 'Confirmar turnos' })).toHaveCount(0);

    // Un faltante de mozo en la semana que viene.
    guardarCopiaYPrepararFaltante();
    await gerente.goto('/panel/apertura');
    // El faltante nuevo es el único título que antes no estaba.
    await expect
      .poll(async () => (await titulos()).filter((t) => !previos.includes(t)).length)
      .toBe(1);
    const titulo = (await titulos()).find((t) => !previos.includes(t))!;
    const fila = filas.filter({ hasText: titulo });

    await fila.getByRole('button', { name: 'Asignar mozo' }).click();
    const modal = gerente.getByRole('dialog');
    await expect(modal.getByRole('radio').first()).toBeVisible();
    // Nadie viene preseleccionado: el botón espera a que se elija.
    await expect(modal.getByRole('button', { name: 'Asignar mozo' })).toBeDisabled();
    await modal.getByRole('radio').first().check();
    await modal.getByRole('button', { name: 'Asignar mozo' }).click();

    await expect(gerente.getByText(/quedó en /).first()).toBeVisible();
    await expect(modal).toBeHidden();
    await expect(fila).toHaveCount(0);
  } finally {
    restaurar();
  }
});
