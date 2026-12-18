// devcontrol-broker: proxy local hacia Docker y el gestor de servicios (systemd en Linux,
// launchd en macOS). Es de SOLO LECTURA salvo una acción fija: apagar el equipo.
//
// Es el único proceso de DEV CONTROL con acceso al socket de Docker y al gestor de servicios.
// En Linux el backend expuesto a la LAN se ejecuta con los sockets Unix bloqueados (seccomp) y
// solo puede pedir aquí un conjunto cerrado de consultas:
//   GET /v1/docker    -> lista de contenedores (Docker: GET /containers/json)
//   GET /v1/services  -> estado de las unidades de la allowlist de config.json
//   POST /v1/power/shutdown -> apaga el equipo (desactivable con power.shutdown: false)
// No acepta otros métodos, rutas ni parámetros. Escucha solo en 127.0.0.1 y exige token.
import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { LABEL_RE, launchdShow } from './launchd.ts';

const CONFIG_DIR = process.env.DEVCONTROL_CONFIG_DIR ?? join(homedir(), '.config', 'devcontrol');
const CONFIG_PATH = join(CONFIG_DIR, 'config.json');
const TOKEN_PATH = join(CONFIG_DIR, 'broker.token');
const IS_MAC = process.platform === 'darwin';
const UNIT_RE = IS_MAC ? LABEL_RE : /^[A-Za-z0-9@._:\\-]{1,128}\.(service|socket|timer|target|mount|path)$/;

// Docker Desktop, OrbStack y Colima dejan el socket en sitios distintos; se usa el primero que exista.
function dockerSocket(): string {
  if (process.env.DOCKER_SOCK) return process.env.DOCKER_SOCK;
  const home = homedir();
  const candidates = IS_MAC
    ? [join(home, '.docker', 'run', 'docker.sock'), join(home, '.orbstack', 'run', 'docker.sock'), join(home, '.colima', 'default', 'docker.sock'), '/var/run/docker.sock']
    : ['/run/docker.sock', '/var/run/docker.sock', ...(process.env.XDG_RUNTIME_DIR ? [join(process.env.XDG_RUNTIME_DIR, 'docker.sock')] : [])];
  return candidates.find((p) => existsSync(p)) ?? candidates[0]!;
}
const MAX_DOCKER_BYTES = 2 * 1024 * 1024;

interface Cfg {
  port: number;
  system: string[];
  user: string[];
  shutdown: boolean;
}

function loadCfg(): Cfg {
  const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  const port = raw?.broker?.port;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('broker.port inválido');
  const units = (v: unknown, scope: string): string[] => {
    const list = Array.isArray(v) ? v : [];
    for (const u of list) {
      if (typeof u !== 'string' || !UNIT_RE.test(u)) throw new Error(`unidad inválida en services.${scope}: ${String(u)}`);
    }
    return list as string[];
  };
  return {
    port,
    system: units(raw?.services?.system, 'system'),
    user: units(raw?.services?.user, 'user'),
    shutdown: raw?.power?.shutdown !== false,
  };
}

function loadOrCreateToken(): Buffer {
  try {
    const t = readFileSync(TOKEN_PATH, 'utf8').trim();
    if (t.length >= 32) return Buffer.from(t);
  } catch {
    /* se crea abajo */
  }
  const t = randomBytes(32).toString('base64url');
  mkdirSync(dirname(TOKEN_PATH), { recursive: true, mode: 0o700 });
  writeFileSync(TOKEN_PATH, t + '\n', { mode: 0o600 });
  return Buffer.from(t);
}

// ---------- systemd ----------
const PROPS = ['Id', 'LoadState', 'ActiveState', 'SubState', 'ActiveEnterTimestamp', 'Description'];

function systemctlShow(scope: 'system' | 'user', units: string[]): Promise<unknown[]> {
  if (units.length === 0) return Promise.resolve([]);
  const args = [...(scope === 'user' ? ['--user'] : []), 'show', '--timestamp=unix', `--property=${PROPS.join(',')}`, '--', ...units];
  return new Promise((resolve) => {
    execFile('systemctl', args, { timeout: 5000, maxBuffer: 256 * 1024, shell: false }, (err, stdout) => {
      if (err && !stdout) {
        resolve(units.map((u) => ({ unit: u, scope, active: 'unknown', sub: 'error', since: null, description: '' })));
        return;
      }
      const blocks = String(stdout).trim().split(/\n\s*\n/);
      resolve(
        units.map((u, i) => {
          const kv: Record<string, string> = {};
          for (const line of (blocks[i] ?? '').split('\n')) {
            const j = line.indexOf('=');
            if (j > 0) kv[line.slice(0, j)] = line.slice(j + 1);
          }
          const ts = /^@(\d+)$/.exec(kv.ActiveEnterTimestamp ?? '');
          const notFound = kv.LoadState === 'not-found';
          return {
            unit: u,
            scope,
            active: notFound ? 'not-found' : (kv.ActiveState ?? 'unknown'),
            sub: kv.SubState ?? '',
            since: ts && ts[1] !== '0' ? new Date(Number(ts[1]) * 1000).toISOString() : null,
            description: (kv.Description ?? '').slice(0, 120),
          };
        }),
      );
    });
  });
}

// ---------- Apagado ----------
function execOut(bin: string, args: string[], timeout = 5000): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, maxBuffer: 64 * 1024, shell: false }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: String(stdout || stderr || err?.message || '').trim() }),
    );
  });
}

/**
 * Linux: pregunta a logind si este usuario puede apagar sin contraseña ("yes" solo con una
 * sesión activa y sin otros usuarios conectados) y, tras responder, ejecuta systemctl poweroff.
 * macOS: pide el apagado a System Events (la primera vez macOS pide permiso de Automatización).
 */
async function shutdown(): Promise<{ status: number; body: { ok: boolean; message: string } }> {
  if (IS_MAC) {
    const r = await execOut('/usr/bin/osascript', ['-e', 'tell application "System Events" to shut down'], 15_000);
    if (!r.ok) {
      const denied = /-1743|not allowed|no autorizado/i.test(r.out);
      return {
        status: denied ? 403 : 500,
        body: {
          ok: false,
          message: denied
            ? 'macOS no dio permiso: en el Mac, Ajustes del Sistema → Privacidad y seguridad → Automatización → node → System Events'
            : `No se pudo apagar: ${r.out.slice(0, 200)}`,
        },
      };
    }
    return { status: 202, body: { ok: true, message: 'Apagando el Mac (las apps con cambios sin guardar pueden detenerlo)' } };
  }
  const can = await execOut('busctl', ['call', 'org.freedesktop.login1', '/org/freedesktop/login1', 'org.freedesktop.login1.Manager', 'CanPowerOff']);
  const answer = /"(\w+)"/.exec(can.out)?.[1] ?? 'unknown';
  if (answer !== 'yes') {
    return {
      status: 409,
      body: {
        ok: false,
        message:
          answer === 'challenge'
            ? 'El sistema pide contraseña de administrador para apagar (¿no hay sesión gráfica activa o hay otros usuarios conectados?)'
            : `El sistema no permite apagar ahora (CanPowerOff: ${answer})`,
      },
    };
  }
  // Se responde primero y se apaga después, para que la respuesta llegue a la tablet.
  setTimeout(() => {
    execOut('systemctl', ['poweroff'], 10_000).then((r) => {
      if (!r.ok) process.stderr.write(`ERROR apagado: ${r.out}\n`);
    });
  }, 1500);
  return { status: 202, body: { ok: true, message: 'Apagando el equipo' } };
}

// ---------- Docker ----------
function dockerContainers(): Promise<unknown> {
  return new Promise((resolve) => {
    const req = request(
      { socketPath: dockerSocket(), method: 'GET', path: '/containers/json?all=true', timeout: 4000, headers: { Host: 'docker' } },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_DOCKER_BYTES) {
            req.destroy();
            resolve({ available: false, reason: 'respuesta de Docker demasiado grande', containers: [] });
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          if (res.statusCode !== 200) {
            resolve({ available: false, reason: `Docker respondió ${res.statusCode}`, containers: [] });
            return;
          }
          try {
            const list = JSON.parse(Buffer.concat(chunks).toString('utf8')) as any[];
            resolve({
              available: true,
              reason: null,
              containers: list.slice(0, 200).map((c) => ({
                id: String(c.Id ?? '').slice(0, 12),
                name: String((c.Names?.[0] ?? '').replace(/^\//, '')),
                image: String(c.Image ?? ''),
                state: String(c.State ?? ''),
                status: String(c.Status ?? ''),
              })),
            });
          } catch {
            resolve({ available: false, reason: 'respuesta de Docker ilegible', containers: [] });
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e: NodeJS.ErrnoException) =>
      resolve({ available: false, reason: e.code === 'ENOENT' ? 'Docker no está instalado o parado' : e.code === 'EACCES' ? 'sin permiso sobre el socket de Docker' : `Docker no disponible (${e.code ?? e.message})`, containers: [] }),
    );
    req.end();
  });
}

// ---------- Servidor ----------
function main(): void {
  const cfg = loadCfg();
  const token = loadOrCreateToken();
  const expectedHost = `127.0.0.1:${cfg.port}`;

  const send = (res: ServerResponse, status: number, body: unknown) => {
    const data = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), 'Cache-Control': 'no-store' });
    res.end(data);
  };

  const authorized = (req: IncomingMessage): boolean => {
    const h = req.headers.authorization ?? '';
    if (!h.startsWith('Bearer ')) return false;
    const got = Buffer.from(h.slice(7));
    return got.length === token.length && timingSafeEqual(got, token);
  };

  const server = createServer(async (req, res) => {
    // Host fijo: bloquea ataques de DNS rebinding desde un navegador local.
    if (req.headers.host !== expectedHost) return send(res, 421, { error: 'host' });
    const isShutdown = req.method === 'POST' && req.url === '/v1/power/shutdown';
    if (req.method !== 'GET' && !isShutdown) return send(res, 405, { error: 'method' });
    if (!authorized(req)) return send(res, 401, { error: 'unauthorized' });
    try {
      if (isShutdown) {
        if (!cfg.shutdown) return send(res, 403, { ok: false, message: 'El apagado está desactivado en config.json (power.shutdown)' });
        process.stdout.write('WARN apagado solicitado\n');
        const r = await shutdown();
        return send(res, r.status, r.body);
      }
      if (req.url === '/v1/docker') return send(res, 200, await dockerContainers());
      if (req.url === '/v1/services') {
        const show = IS_MAC ? launchdShow : systemctlShow;
        const [s, u] = await Promise.all([show('system', cfg.system), show('user', cfg.user)]);
        return send(res, 200, [...s, ...u]);
      }
      if (req.url === '/v1/health') return send(res, 200, { ok: true });
      send(res, 404, { error: 'not_found' });
    } catch (e) {
      process.stderr.write(`ERROR ${(e as Error).message}\n`);
      send(res, 500, { error: 'internal' });
    }
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  server.listen(cfg.port, '127.0.0.1', () => process.stdout.write(`INFO broker escuchando en ${expectedHost}\n`));

  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main();
