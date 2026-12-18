import { createHash, randomBytes } from 'node:crypto';
import { PATHS } from '../core/config.ts';
import { readJson, writeJson } from '../core/jsonStore.ts';

// Sesiones opacas de 256 bits. En disco solo se guarda el SHA-256 del identificador,
// así que una copia del fichero no permite suplantar una sesión.
export const COOKIE_NAME = 'dc_sid';
const MAX_SESSIONS = 20;

type Store = Record<string, { exp: number; created: number }>;

const sha = (id: string) => createHash('sha256').update(id).digest('hex');

export class SessionStore {
  private store: Store;
  private ttlMs: number;

  constructor(days: number) {
    this.ttlMs = days * 86_400_000;
    this.store = readJson<Store>(PATHS.sessions, {});
    this.prune();
  }

  create(): { id: string; exp: number } {
    this.prune();
    const id = randomBytes(32).toString('base64url');
    const exp = Date.now() + this.ttlMs;
    this.store[sha(id)] = { exp, created: Date.now() };
    // Limita sesiones vivas: descarta las más antiguas.
    const keys = Object.keys(this.store).sort((a, b) => this.store[a]!.created - this.store[b]!.created);
    while (keys.length > MAX_SESSIONS) delete this.store[keys.shift()!];
    this.persist();
    return { id, exp };
  }

  validate(id: string | undefined): { exp: number } | null {
    if (!id || id.length > 100) return null;
    const rec = this.store[sha(id)];
    if (!rec) return null;
    if (rec.exp < Date.now()) {
      delete this.store[sha(id)];
      this.persist();
      return null;
    }
    return { exp: rec.exp };
  }

  destroy(id: string | undefined): void {
    if (!id) return;
    if (this.store[sha(id)]) {
      delete this.store[sha(id)];
      this.persist();
    }
  }

  private prune(): void {
    const now = Date.now();
    for (const [k, v] of Object.entries(this.store)) if (v.exp < now) delete this.store[k];
  }

  private persist(): void {
    writeJson(PATHS.sessions, this.store);
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        /* cookie malformada: se ignora */
      }
    }
  }
  return out;
}

export function sessionCookie(id: string, maxAgeS: number): string {
  return `${COOKIE_NAME}=${id}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeS}`;
}
export const clearCookie = `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
