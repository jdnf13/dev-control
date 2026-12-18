import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const HOME = homedir();
export const CONFIG_DIR = process.env.DEVCONTROL_CONFIG_DIR ?? join(HOME, '.config', 'devcontrol');
export const DATA_DIR = process.env.DEVCONTROL_DATA_DIR ?? join(HOME, '.local', 'share', 'devcontrol');

export const PATHS = {
  config: join(CONFIG_DIR, 'config.json'),
  auth: join(CONFIG_DIR, 'auth.json'),
  brokerToken: join(CONFIG_DIR, 'broker.token'),
  tlsCert: join(CONFIG_DIR, 'tls', 'server.crt'),
  tlsKey: join(CONFIG_DIR, 'tls', 'server.key'),
  tlsCa: join(CONFIG_DIR, 'tls', 'ca.crt'),
  sessions: join(DATA_DIR, 'sessions.json'),
  productivity: join(DATA_DIR, 'productivity.json'),
  reports: join(DATA_DIR, 'reports'),
};

export interface AppConfig {
  server: { host: string; port: number; allowedCidrs: string[]; sessionDays: number };
  broker: { port: number };
  projects: { roots: string[]; maxDepth: number; include: string[]; excludeDirs: string[] };
  services: { system: string[]; user: string[] };
  network: { iface: string | null };
  display: { weylusPort: number; deskreenPort: number };
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function fail(msg: string): never {
  throw new Error(`Configuración inválida (${PATHS.config}): ${msg}`);
}
function strArr(v: unknown, name: string): string[] {
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) fail(`${name} debe ser una lista de textos`);
  return v as string[];
}
function port(v: unknown, name: string): number {
  if (!Number.isInteger(v) || (v as number) < 1024 || (v as number) > 65535) fail(`${name} debe ser un puerto 1024-65535`);
  return v as number;
}

export function loadConfig(): AppConfig {
  let raw: any;
  try {
    raw = JSON.parse(readFileSync(PATHS.config, 'utf8'));
  } catch (e) {
    fail(`no se pudo leer: ${(e as Error).message}. Ejecuta "npm run setup:config".`);
  }
  const s = raw.server ?? {};
  if (typeof s.host !== 'string' || !IPV4.test(s.host)) {
    fail('server.host debe ser una IPv4 concreta de la LAN (nunca 0.0.0.0 ni ::)');
  }
  if (s.host === '0.0.0.0') fail('server.host no puede ser 0.0.0.0');
  const cidrs = strArr(s.allowedCidrs, 'server.allowedCidrs');
  if (cidrs.length === 0) fail('server.allowedCidrs no puede estar vacío');
  const p = raw.projects ?? {};
  const sv = raw.services ?? {};
  return {
    server: {
      host: s.host,
      port: port(s.port, 'server.port'),
      allowedCidrs: cidrs,
      sessionDays: Number.isInteger(s.sessionDays) && s.sessionDays > 0 && s.sessionDays <= 30 ? s.sessionDays : 7,
    },
    broker: { port: port(raw.broker?.port, 'broker.port') },
    projects: {
      roots: strArr(p.roots ?? [], 'projects.roots'),
      maxDepth: Number.isInteger(p.maxDepth) ? Math.min(Math.max(p.maxDepth, 1), 8) : 4,
      include: strArr(p.include ?? [], 'projects.include'),
      excludeDirs: strArr(p.excludeDirs ?? [], 'projects.excludeDirs'),
    },
    services: { system: strArr(sv.system ?? [], 'services.system'), user: strArr(sv.user ?? [], 'services.user') },
    network: { iface: typeof raw.network?.iface === 'string' ? raw.network.iface : null },
    display: {
      weylusPort: port(raw.display?.weylusPort ?? 1701, 'display.weylusPort'),
      deskreenPort: port(raw.display?.deskreenPort ?? 3131, 'display.deskreenPort'),
    },
  };
}
