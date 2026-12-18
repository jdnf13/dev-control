import { access, readdir, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import type { BridgeStatus, DisplayStatus } from '@devcontrol/shared';
import { run } from '../../core/exec.ts';

// Estado del Display Bridge, solo detección: no arranca ni configura nada.
// Linux: lee /proc y prueba un connect TCP; no necesita ejecutar procesos ni sockets Unix.
// macOS: no hay /proc, así que usa `ps` y busca las apps en /Applications.
const IS_MAC = process.platform === 'darwin';

async function inPath(names: string[]): Promise<boolean> {
  const dirs = [
    ...(process.env.PATH ?? '').split(':'),
    join(process.env.HOME ?? '', '.local', 'bin'),
    '/var/lib/flatpak/exports/bin',
    join(process.env.HOME ?? '', '.local', 'share', 'flatpak', 'exports', 'bin'),
    '/snap/bin',
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ].filter(Boolean);
  for (const d of dirs) {
    for (const n of names) {
      try {
        await access(join(d, n), constants.X_OK);
        return true;
      } catch {
        /* siguiente */
      }
    }
  }
  if (IS_MAC) {
    for (const d of ['/Applications', join(process.env.HOME ?? '', 'Applications')]) {
      try {
        const entries = await readdir(d);
        if (entries.some((e) => e.endsWith('.app') && names.some((n) => e.toLowerCase().startsWith(n.toLowerCase())))) return true;
      } catch {
        /* no existe */
      }
    }
    return false;
  }
  // Flatpak: los ids exportados contienen el nombre de la app.
  for (const d of ['/var/lib/flatpak/exports/bin', join(process.env.HOME ?? '', '.local', 'share', 'flatpak', 'exports', 'bin')]) {
    try {
      const entries = await readdir(d);
      if (entries.some((e) => names.some((n) => e.toLowerCase().includes(n.toLowerCase())))) return true;
    } catch {
      /* no existe */
    }
  }
  return false;
}

async function runningProcesses(pattern: RegExp): Promise<boolean> {
  if (IS_MAC) {
    try {
      // comm = ruta del ejecutable, p. ej. /Applications/Weylus.app/Contents/MacOS/weylus
      const { stdout } = await run('/bin/ps', ['-axo', 'comm='], { timeoutMs: 3000 });
      return stdout.split('\n').some((l) => pattern.test(l.trim()));
    } catch {
      return false;
    }
  }
  let pids: string[];
  try {
    pids = (await readdir('/proc')).filter((p) => /^\d+$/.test(p));
  } catch {
    return false;
  }
  for (const pid of pids) {
    try {
      const cmd = (await readFile(`/proc/${pid}/cmdline`, 'utf8')).split('\0')[0] ?? '';
      if (pattern.test(cmd)) return true;
    } catch {
      /* proceso terminado */
    }
  }
  return false;
}

function tcpOpen(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host, port, timeout: 800 });
    const done = (v: boolean) => {
      s.destroy();
      resolve(v);
    };
    s.once('connect', () => done(true));
    s.once('timeout', () => done(false));
    s.once('error', () => done(false));
  });
}

let macVersion: string | null | undefined;
async function macDesktop(): Promise<string> {
  if (macVersion === undefined) {
    try {
      macVersion = (await run('/usr/bin/sw_vers', ['-productVersion'], { timeoutMs: 3000 })).stdout.trim() || null;
    } catch {
      macVersion = null;
    }
  }
  return macVersion ? `macOS ${macVersion}` : 'macOS';
}

async function sessionType(): Promise<DisplayStatus['sessionType']> {
  if (IS_MAC) return 'quartz';
  const t = process.env.XDG_SESSION_TYPE;
  if (t === 'wayland' || t === 'x11') return t;
  const rt = process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.() ?? 1000}`;
  try {
    const files = await readdir(rt);
    if (files.some((f) => /^wayland-\d+$/.test(f))) return 'wayland';
  } catch {
    /* sin runtime dir */
  }
  return 'unknown';
}

async function bridge(names: string[], proc: RegExp, host: string, port: number, scheme: string): Promise<BridgeStatus> {
  const [installed, running, listening] = await Promise.all([inPath(names), runningProcesses(proc), tcpOpen(host, port)]);
  return { installed: installed || running, running, listening, url: listening ? `${scheme}://${host}:${port}` : null };
}

export async function displayStatus(host: string, weylusPort: number, deskreenPort: number): Promise<DisplayStatus> {
  const [st, desktop, weylus, deskreen] = await Promise.all([
    sessionType(),
    IS_MAC ? macDesktop() : Promise.resolve(process.env.XDG_CURRENT_DESKTOP ?? null),
    bridge(['weylus'], /(^|\/)weylus$/i, host, weylusPort, 'http'),
    bridge(['deskreen', 'deskreen-ce', 'Deskreen'], /deskreen/i, host, deskreenPort, 'http'),
  ]);
  return {
    sessionType: st,
    desktop,
    weylus,
    deskreen,
    hostIp: host,
  };
}
