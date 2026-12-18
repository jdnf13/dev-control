// Estado de servicios de launchd (macOS), equivalente de `systemctl show` en Linux.
// Solo lectura: `launchctl print <dominio>/<label>` y `ps` para la hora de inicio.
import { execFile } from 'node:child_process';

export type Scope = 'system' | 'user';

export interface ServiceRow {
  unit: string;
  scope: Scope;
  active: string;
  sub: string;
  since: string | null;
  description: string;
}

// Labels de launchd (p. ej. com.devcontrol.backend). No puede empezar por '-'.
export const LABEL_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

const LAUNCHCTL = '/bin/launchctl';
const PS = '/bin/ps';

function exec(bin: string, args: string[]): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: 5000, maxBuffer: 512 * 1024, shell: false }, (err, stdout) => {
      // Si el proceso termina con error, err.code es el código de salida (número).
      const c = (err as { code?: unknown } | null)?.code;
      const code = err ? (typeof c === 'number' ? c : 1) : 0;
      resolve({ code, stdout: String(stdout ?? '') });
    });
  });
}

/** Claves de primer nivel del bloque que imprime `launchctl print` (ignora los bloques anidados). */
export function parseLaunchctlPrint(text: string): Record<string, string> {
  const kv: Record<string, string> = {};
  let depth = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    const opens = line.endsWith('{');
    if (depth === 1 && !opens) {
      const i = line.indexOf(' = ');
      if (i > 0 && !(line.slice(0, i) in kv)) kv[line.slice(0, i)] = line.slice(i + 3);
    }
    if (opens) depth++;
  }
  return kv;
}

/** Traduce el estado de launchd al vocabulario de systemd que usa el frontend. */
export function launchdStatus(kv: Record<string, string>): { active: string; sub: string } {
  const state = kv.state ?? '';
  const exit = /^-?\d+$/.test(kv['last exit code'] ?? '') ? Number(kv['last exit code']) : null;
  if (state === 'running') return { active: 'active', sub: 'running' };
  if (state.startsWith('spawn')) return { active: 'activating', sub: state };
  if (exit !== null && exit !== 0) return { active: 'failed', sub: `exit ${exit}` };
  if (state === 'not running' || state === 'waiting') return { active: 'inactive', sub: state === 'waiting' ? 'waiting' : 'stopped' };
  return { active: 'unknown', sub: state };
}

/** `ps -o etime`: [[dd-]hh:]mm:ss → segundos. */
export function parseEtime(s: string): number | null {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(s.trim());
  if (!m) return null;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

async function startTimes(pids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (pids.length === 0) return out;
  const { stdout } = await exec(PS, ['-o', 'pid=,etime=', '-p', pids.join(',')]);
  const now = Date.now();
  for (const line of stdout.split('\n')) {
    const [pid, etime] = line.trim().split(/\s+/);
    const secs = etime ? parseEtime(etime) : null;
    if (pid && secs !== null) out.set(Number(pid), new Date(now - secs * 1000).toISOString());
  }
  return out;
}

export async function launchdShow(scope: Scope, labels: string[]): Promise<ServiceRow[]> {
  if (labels.length === 0) return [];
  const domain = scope === 'system' ? 'system' : `gui/${process.getuid?.() ?? 501}`;
  const results = await Promise.all(labels.map((l) => exec(LAUNCHCTL, ['print', `${domain}/${l}`])));
  const parsed = results.map((r) => (r.code === 0 ? parseLaunchctlPrint(r.stdout) : null));
  const pids = parsed.map((kv) => (kv && /^\d+$/.test(kv.pid ?? '') ? Number(kv.pid) : null));
  const since = await startTimes(pids.filter((p): p is number => p !== null));
  return labels.map((unit, i) => {
    const kv = parsed[i];
    if (!kv) {
      // 113 = "Could not find service" en launchctl.
      const notFound = results[i]!.code === 113;
      return { unit, scope, active: notFound ? 'not-found' : 'unknown', sub: notFound ? '' : 'error', since: null, description: '' };
    }
    const pid = pids[i];
    return {
      unit,
      scope,
      ...launchdStatus(kv),
      since: pid !== null && pid !== undefined ? (since.get(pid) ?? null) : null,
      description: (kv.program ?? kv.path ?? '').slice(0, 120),
    };
  });
}
