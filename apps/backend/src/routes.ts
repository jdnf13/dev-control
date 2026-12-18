import { Router } from 'express';
import type { ShutdownResult, Snapshot } from '@devcontrol/shared';
import type { BrokerClient } from './core/brokerClient.ts';
import { HttpError } from './core/http.ts';
import { log } from './core/log.ts';
import type { ProjectsService } from './modules/git/projects.ts';
import type { ProductivityStore } from './modules/productivity/service.ts';
import type { Hub } from './realtime/hub.ts';
import { saveDisplayReport } from './modules/display/report.ts';
import { normalizeIp } from './security/lanGuard.ts';

// Rutas autenticadas de /api/v1. Todas son de lectura salvo productividad, "rescan" y el apagado.
export function apiRouter(deps: {
  hub: Hub;
  broker: BrokerClient;
  projects: ProjectsService;
  productivity: ProductivityStore;
  version: string;
}): Router {
  const { hub, projects, productivity } = deps;
  const r = Router();

  r.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  r.get('/snapshot', async (_req, res) => {
    const [metrics, services, projectsList, docker, display] = await Promise.all([
      hub.get('metrics'),
      hub.get('services'),
      hub.get('projects'),
      hub.get('docker'),
      hub.get('display'),
    ]);
    const body: Snapshot = {
      metrics,
      services,
      projects: projectsList,
      docker,
      display,
      serverTime: Date.now(),
      version: deps.version,
    };
    res.json(body);
  });

  r.get('/system/metrics', async (_req, res) => res.json(await hub.get('metrics')));
  r.get('/system/services', async (_req, res) => res.json(await hub.get('services')));
  // Apagar el equipo. Exige {confirm: "shutdown"} para que ninguna petición accidental lo dispare.
  r.post('/system/shutdown', async (req, res) => {
    const ip = normalizeIp(req.socket.remoteAddress);
    if ((req.body as { confirm?: unknown } | undefined)?.confirm !== 'shutdown') {
      throw new HttpError(400, 'bad_request', 'Falta la confirmación de apagado');
    }
    log.warn('apagado solicitado', { ip });
    let result: ShutdownResult;
    try {
      result = await deps.broker.shutdown();
    } catch (e) {
      const status = (e as { status?: number }).status;
      log.error('apagado rechazado', { ip, reason: (e as Error).message });
      throw new HttpError(status === 403 || status === 409 ? status : 502, 'shutdown_failed', (e as Error).message);
    }
    res.status(202).json(result);
  });

  r.get('/docker/containers', async (_req, res) => res.json(await hub.get('docker')));
  r.get('/display/status', async (_req, res) => res.json(await hub.get('display', 3000)));
  r.post('/display/report', (req, res) =>
    res.status(201).json(saveDisplayReport(req.body, normalizeIp(req.socket.remoteAddress))),
  );

  r.get('/projects', async (_req, res) => res.json(await hub.get('projects')));
  r.post('/projects/rescan', async (_req, res) => {
    await projects.list(true);
    res.json(await hub.refresh('projects'));
  });
  r.get('/projects/:id', async (req, res) => {
    if (!/^[a-f0-9]{12}$/.test(req.params.id)) throw new HttpError(400, 'bad_request', 'Id inválido');
    const d = await projects.detail(req.params.id);
    if (!d) throw new HttpError(404, 'not_found', 'Proyecto no encontrado');
    res.json(d);
  });

  r.get('/productivity/tasks', (_req, res) => res.json(productivity.tasks()));
  r.put('/productivity/tasks', (req, res) => res.json(productivity.mergeTasks(req.body)));
  r.post('/productivity/sessions', (req, res) => res.status(201).json(productivity.addSession(req.body)));
  r.get('/productivity/sessions', (req, res) => {
    const now = Date.now();
    const from = Number(req.query.from ?? now - 7 * 86_400_000);
    const to = Number(req.query.to ?? now);
    if (!Number.isFinite(from) || !Number.isFinite(to)) throw new HttpError(400, 'bad_request', 'Rango inválido');
    res.json(productivity.sessions(from, to));
  });

  r.use(() => {
    throw new HttpError(404, 'not_found', 'Ruta no encontrada');
  });
  return r;
}
