import { Router } from 'express';
import {
  asignarTurnoSchema,
  configuracionAperturaSchema,
  consultaLibresSchema,
  idParamSchema,
} from '@pgim/shared';
import {
  autenticar,
  requierePermiso,
  tenant,
  validar,
  validarConsulta,
  validarParams,
} from '../middleware/auth';
import { aperturaService } from '../services/apertura/apertura.service';
import { sucursalDeTrabajo } from './reservas';

// Asistente de apertura (CU-09): pronóstico semanal y su configuración.
export const aperturaRouter = Router();

aperturaRouter.use(autenticar, tenant);

const deTrabajo = (req: Parameters<typeof sucursalDeTrabajo>[0]) => ({
  restauranteId: req.tenant!.restauranteId,
  sucursalId: sucursalDeTrabajo(req),
});

aperturaRouter.get('/pronostico', requierePermiso('apertura.consultar'), async (req, res) => {
  res.json(await aperturaService.obtenerAsistente(deTrabajo(req), new Date()));
});

aperturaRouter.get('/semana-en-curso', requierePermiso('apertura.consultar'), async (req, res) => {
  res.json(await aperturaService.semanaEnCurso(deTrabajo(req), new Date()));
});

aperturaRouter.get(
  '/turnos/libres',
  requierePermiso('turno.planificar'),
  validarConsulta(consultaLibresSchema),
  async (req, res) => {
    const consulta = consultaLibresSchema.parse(req.query);
    res.json(await aperturaService.empleadosLibres(deTrabajo(req), consulta, new Date()));
  },
);

aperturaRouter.post(
  '/turnos',
  requierePermiso('turno.planificar'),
  validar(asignarTurnoSchema),
  async (req, res) => {
    await aperturaService.asignarTurno(deTrabajo(req), req.body, new Date());
    res.status(204).end();
  },
);

aperturaRouter.post(
  '/pronostico/regenerar',
  requierePermiso('turno.planificar'),
  async (req, res) => {
    res.json(await aperturaService.regenerar(deTrabajo(req), new Date()));
  },
);

aperturaRouter.post(
  '/planificacion/:id/confirmar',
  requierePermiso('turno.planificar'),
  validarParams(idParamSchema),
  async (req, res) => {
    res.json(await aperturaService.confirmar(deTrabajo(req), req.params.id as string, new Date()));
  },
);

aperturaRouter.get('/configuracion', requierePermiso('apertura.consultar'), async (req, res) => {
  res.json(await aperturaService.obtenerConfiguracion(deTrabajo(req)));
});

aperturaRouter.put(
  '/configuracion',
  requierePermiso('apertura.consultar'),
  validar(configuracionAperturaSchema),
  async (req, res) => {
    res.json(await aperturaService.actualizarConfiguracion(deTrabajo(req), req.body));
  },
);
