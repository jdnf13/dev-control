import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { BrokerClient } from './core/brokerClient.ts';
import { loadConfig, PATHS } from './core/config.ts';
import { errorHandler, sendError } from './core/http.ts';
import { log } from './core/log.ts';
import { displayStatus } from './modules/display/service.ts';
import { ProjectsService } from './modules/git/projects.ts';
import { MetricsCollector } from './modules/metrics/service.ts';
import { ProductivityStore } from './modules/productivity/service.ts';
import { Hub } from './realtime/hub.ts';
import { createRealtime } from './realtime/socket.ts';
import { apiRouter } from './routes.ts';
import { authRouter, requireAuth, sessionIdFrom } from './security/auth.ts';
import { securityHeaders } from './security/headers.ts';
import { lanGuard, makeLanCheck } from './security/lanGuard.ts';
import { SessionStore } from './security/sessions.ts';

const VERSION = '0.1.0';
const here = dirname(fileURLToPath(import.meta.url));
const STATIC_DIR = process.env.DEVCONTROL_STATIC_DIR ?? join(here, '..', '..', 'frontend', 'dist');

function main(): void {
  const cfg = loadConfig();
  const sessions = new SessionStore(cfg.server.sessionDays);
  const isAllowed = makeLanCheck(cfg.server.allowedCidrs);
  const broker = new BrokerClient(cfg.broker.port);
  const metrics = new MetricsCollector(cfg.network.iface);
  const projects = new ProjectsService(cfg.projects);
  const productivity = new ProductivityStore();

  const hub = new Hub({
    metrics: { intervalMs: 2_000, collect: () => metrics.collect() },
    services: { intervalMs: 30_000, collect: () => broker.services() },
    projects: { intervalMs: 30_000, collect: () => projects.statusAll() },
    docker: { intervalMs: 15_000, collect: () => broker.docker() },
    display: {
      intervalMs: 10_000,
      collect: () => displayStatus(cfg.server.host, cfg.display.weylusPort, cfg.display.deskreenPort),
    },
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(lanGuard(isAllowed));
  app.use(securityHeaders);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/v1/health', (_req, res) => res.json({ ok: true, version: VERSION }));
  app.use('/api/v1/auth', authRouter(sessions, cfg.server.sessionDays));
  app.use('/api/v1', requireAuth(sessions), apiRouter({ hub, broker, projects, productivity, version: VERSION }));

  // Certificado de la CA local (público) para instalarlo en la tablet.
  app.get('/ca.crt', (_req, res) => {
    if (!existsSync(PATHS.tlsCa)) return sendError(res, 404, 'not_found', 'CA no generada');
    res.setHeader('Content-Type', 'application/x-x509-ca-cert');
    res.setHeader('Content-Disposition', 'attachment; filename="devcontrol-ca.crt"');
    res.send(readFileSync(PATHS.tlsCa));
  });

  // SPA estática: assets con hash = caché larga; index.html y sw.js siempre revalidados.
  if (existsSync(STATIC_DIR)) {
    app.use(
      express.static(STATIC_DIR, {
        index: false,
        setHeaders: (res, path) => {
          res.setHeader(
            'Cache-Control',
            path.includes(`${STATIC_DIR}/assets/`) ? 'public, max-age=31536000, immutable' : 'no-cache',
          );
        },
      }),
    );
    app.get('/', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(join(STATIC_DIR, 'index.html'));
    });
  } else {
    log.warn(`frontend no compilado (${STATIC_DIR}); ejecuta "npm run build"`);
  }
  app.use((_req, res) => sendError(res, 404, 'not_found', 'No encontrado'));
  app.use(errorHandler);

  const server = createServer(
    { key: readFileSync(PATHS.tlsKey), cert: readFileSync(PATHS.tlsCert), minVersion: 'TLSv1.2' },
    app,
  );
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;

  const io = createRealtime(server, { hub, sessions, isAllowed, version: VERSION });
  hub.attach(io);

  // Expulsa sockets cuya sesión haya caducado o cerrado.
  const sweep = setInterval(() => {
    for (const s of io.sockets.sockets.values()) {
      if (!sessions.validate(sessionIdFrom(s.handshake.headers.cookie))) s.disconnect(true);
    }
  }, 60_000);

  server.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code === 'EADDRNOTAVAIL') {
      log.error(`la IP ${cfg.server.host} no está asignada a este equipo (¿cambió el DHCP?). Revisa server.host.`);
    } else {
      log.error(`no se pudo escuchar: ${e.message}`);
    }
    process.exit(1);
  });
  server.listen(cfg.server.port, cfg.server.host, () => {
    log.info(`DEV CONTROL ${VERSION} en https://${cfg.server.host}:${cfg.server.port}`, {
      allowed: cfg.server.allowedCidrs,
    });
  });

  const shutdown = () => {
    log.info('deteniendo');
    clearInterval(sweep);
    hub.stop();
    io.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

try {
  main();
} catch (e) {
  log.error((e as Error).message);
  process.exit(1);
}
