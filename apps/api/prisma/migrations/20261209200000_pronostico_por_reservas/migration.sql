-- Pronóstico por reservas: solo agrega. Las columnas que reemplaza se borran en
-- una migración posterior, cuando el código ya no las usa.

ALTER TYPE "metodo_pronostico" ADD VALUE 'RESERVAS_Y_PATRON';

-- Primero sin default: las reservas que ya existen quedan en NULL, porque no se
-- sabe cuándo se hicieron.
ALTER TABLE "reserva" ADD COLUMN "creada_en" TIMESTAMPTZ(6),
                      ADD COLUMN "cancelada_en" TIMESTAMPTZ(6);
ALTER TABLE "reserva" ALTER COLUMN "creada_en" SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "pronostico" ADD COLUMN "cubiertos_reservados" INTEGER NOT NULL DEFAULT 0,
                         ADD COLUMN "cubiertos_personal" INTEGER NOT NULL DEFAULT 0,
                         ADD COLUMN "desvio" DECIMAL(10,4) NOT NULL DEFAULT 0,
                         ADD COLUMN "error_semanal" DECIMAL(5,2),
                         ALTER COLUMN "error_mape" DROP NOT NULL;

-- Los pronósticos ya guardados conservan su dotación.
UPDATE "pronostico" SET "cubiertos_personal" = "cubiertos_estimados";
