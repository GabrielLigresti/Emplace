-- El pronóstico por reservas no mide el error por servicio ni pide un mínimo de historial.
ALTER TABLE "pronostico" DROP COLUMN "error_mape";

ALTER TABLE "configuracion_apertura" DROP COLUMN "semanas_historico_minimo";
