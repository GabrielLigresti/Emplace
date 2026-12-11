-- Servicios configurables y días de cierre (DER 1 v4, DER 3 v3 menor).
-- La franja de servicio pasa de enum a tabla por sucursal y absorbe a
-- horario_servicio. Turnos, pronósticos y alertas conservan su franja: se
-- completa franja_id a partir del valor del enum antes de borrarlo.

-- 1. El enum se renombra: la tabla nueva crea un tipo fila con el mismo nombre.
ALTER TYPE "franja_servicio" RENAME TO "franja_servicio_old";

-- 2. Tabla nueva.
CREATE TABLE "franja_servicio" (
    "id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "hora_inicio" TIME(0) NOT NULL,
    "hora_fin" TIME(0) NOT NULL,
    "orden" INTEGER NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "franja_servicio_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "franja_servicio_sucursal_id_nombre_key" ON "franja_servicio"("sucursal_id", "nombre");

ALTER TABLE "franja_servicio" ADD CONSTRAINT "franja_servicio_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. Una franja activa por cada horario configurado.
INSERT INTO "franja_servicio" ("id", "sucursal_id", "nombre", "hora_inicio", "hora_fin", "orden", "activa")
SELECT gen_random_uuid(), h."sucursal_id",
       CASE h."franja" WHEN 'ALMUERZO' THEN 'Almuerzo' ELSE 'Cena' END,
       h."hora_inicio", h."hora_fin",
       CASE h."franja" WHEN 'ALMUERZO' THEN 0 ELSE 1 END,
       true
FROM "horario_servicio" h;

-- 3b. Una sucursal sin horarios de servicio igual recibía reservas con su
-- horario de apertura y cierre: ese horario pasa a ser su único servicio.
INSERT INTO "franja_servicio" ("id", "sucursal_id", "nombre", "hora_inicio", "hora_fin", "orden", "activa")
SELECT gen_random_uuid(), s."id", 'Horario', s."horario_apertura", s."horario_cierre", 0, true
FROM "sucursal" s
WHERE NOT EXISTS (SELECT 1 FROM "horario_servicio" h WHERE h."sucursal_id" = s."id");

-- 4. Franjas del historial sin horario configurado: inactivas, para no perderlo.
INSERT INTO "franja_servicio" ("id", "sucursal_id", "nombre", "hora_inicio", "hora_fin", "orden", "activa")
SELECT gen_random_uuid(), u."sucursal_id",
       CASE u."franja" WHEN 'ALMUERZO' THEN 'Almuerzo' ELSE 'Cena' END,
       CASE u."franja" WHEN 'ALMUERZO' THEN TIME '12:00' ELSE TIME '20:00' END,
       CASE u."franja" WHEN 'ALMUERZO' THEN TIME '16:00' ELSE TIME '00:00' END,
       CASE u."franja" WHEN 'ALMUERZO' THEN 0 ELSE 1 END,
       false
FROM (
    SELECT "sucursal_id", "franja" FROM "turno"
    UNION SELECT "sucursal_id", "franja" FROM "pronostico"
    UNION SELECT "sucursal_id", "franja" FROM "alerta" WHERE "franja" IS NOT NULL
) u
WHERE NOT EXISTS (
    SELECT 1 FROM "horario_servicio" h
    WHERE h."sucursal_id" = u."sucursal_id" AND h."franja" = u."franja"
);

-- 5. franja_id en turno, pronostico y alerta, completado desde el enum.
ALTER TABLE "turno" ADD COLUMN "franja_id" UUID;
ALTER TABLE "pronostico" ADD COLUMN "franja_id" UUID;
ALTER TABLE "alerta" ADD COLUMN "franja_id" UUID;

UPDATE "turno" t SET "franja_id" = f."id"
FROM "franja_servicio" f
WHERE f."sucursal_id" = t."sucursal_id"
  AND f."nombre" = CASE t."franja" WHEN 'ALMUERZO' THEN 'Almuerzo' ELSE 'Cena' END;

UPDATE "pronostico" p SET "franja_id" = f."id"
FROM "franja_servicio" f
WHERE f."sucursal_id" = p."sucursal_id"
  AND f."nombre" = CASE p."franja" WHEN 'ALMUERZO' THEN 'Almuerzo' ELSE 'Cena' END;

UPDATE "alerta" a SET "franja_id" = f."id"
FROM "franja_servicio" f
WHERE a."franja" IS NOT NULL
  AND f."sucursal_id" = a."sucursal_id"
  AND f."nombre" = CASE a."franja" WHEN 'ALMUERZO' THEN 'Almuerzo' ELSE 'Cena' END;

ALTER TABLE "turno" ALTER COLUMN "franja_id" SET NOT NULL;
ALTER TABLE "pronostico" ALTER COLUMN "franja_id" SET NOT NULL;

DROP INDEX "turno_empleado_id_fecha_franja_key";
DROP INDEX "pronostico_sucursal_id_fecha_servicio_franja_idx";
CREATE UNIQUE INDEX "turno_empleado_id_fecha_franja_id_key" ON "turno"("empleado_id", "fecha", "franja_id");
CREATE INDEX "pronostico_sucursal_id_fecha_servicio_franja_id_idx" ON "pronostico"("sucursal_id", "fecha_servicio", "franja_id");

ALTER TABLE "turno" ADD CONSTRAINT "turno_franja_id_fkey" FOREIGN KEY ("franja_id") REFERENCES "franja_servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pronostico" ADD CONSTRAINT "pronostico_franja_id_fkey" FOREIGN KEY ("franja_id") REFERENCES "franja_servicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "alerta" ADD CONSTRAINT "alerta_franja_id_fkey" FOREIGN KEY ("franja_id") REFERENCES "franja_servicio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 6. Se borra lo anterior.
ALTER TABLE "turno" DROP COLUMN "franja";
ALTER TABLE "pronostico" DROP COLUMN "franja";
ALTER TABLE "alerta" DROP COLUMN "franja";
DROP TABLE "horario_servicio";
DROP TYPE "franja_servicio_old";
ALTER TABLE "sucursal" DROP COLUMN "horario_apertura",
DROP COLUMN "horario_cierre";

-- 7. Días de cierre y motivo de cancelación de la reserva.
CREATE TYPE "dia_semana" AS ENUM ('LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO');
ALTER TABLE "sucursal" ADD COLUMN "dias_cierre" "dia_semana"[] DEFAULT ARRAY[]::"dia_semana"[];
ALTER TABLE "reserva" ADD COLUMN "motivo_cancelacion" TEXT;
