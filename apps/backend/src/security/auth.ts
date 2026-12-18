import { Router, type NextFunction, type Request, type Response } from 'express';
import { PATHS } from '../core/config.ts';
import { sendError } from '../core/http.ts';
import { readJson } from '../core/jsonStore.ts';
import { log } from '../core/log.ts';
import { normalizeIp } from './lanGuard.ts';
import { verifyPassword, type PasswordRecord } from './password.ts';
import { clearFailures, recordFailure, retryAfter } from './rateLimit.ts';
import { COOKIE_NAME, SessionStore, clearCookie, parseCookies, sessionCookie } from './sessions.ts';

export function loadPasswordRecord(): PasswordRecord {
  const rec = readJson<PasswordRecord | null>(PATHS.auth, null);
  if (!rec || rec.algo !== 'scrypt') {
    throw new Error(`No hay contraseña configurada (${PATHS.auth}). Ejecuta "npm run setup:password".`);
  }
  return rec;
}

export function sessionIdFrom(cookieHeader: string | undefined): string | undefined {
  return parseCookies(cookieHeader)[COOKIE_NAME];
}

/** Rechaza peticiones que cambian estado si el Origin no coincide con el Host (defensa CSRF adicional). */
export function sameOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true; // Navegadores siempre envían Origin en POST/PUT/fetch; clientes como curl no.
  return !!host && origin === `https://${host}`;
}

export function requireAuth(sessions: SessionStore) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!sessions.validate(sessionIdFrom(req.headers.cookie))) {
      return sendError(res, 401, 'unauthorized', 'Sesión no válida o caducada');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req.headers.origin, req.headers.host)) {
      return sendError(res, 403, 'bad_origin', 'Origen no permitido');
    }
    next();
  };
}

export function authRouter(sessions: SessionStore, sessionDays: number): Router {
  const r = Router();
  const record = loadPasswordRecord();

  r.post('/login', async (req, res) => {
    const ip = normalizeIp(req.socket.remoteAddress);
    if (!sameOrigin(req.headers.origin, req.headers.host)) return sendError(res, 403, 'bad_origin', 'Origen no permitido');
    const wait = retryAfter(ip);
    if (wait > 0) {
      res.setHeader('Retry-After', String(wait));
      return sendError(res, 429, 'too_many_attempts', `Demasiados intentos. Espera ${Math.ceil(wait / 60)} min.`);
    }
    const password = (req.body as { password?: unknown } | undefined)?.password;
    if (typeof password !== 'string' || password.length === 0 || password.length > 256) {
      return sendError(res, 400, 'bad_request', 'Contraseña requerida');
    }
    if (!(await verifyPassword(password, record))) {
      recordFailure(ip);
      log.warn('login fallido', { ip });
      return sendError(res, 401, 'invalid_credentials', 'Contraseña incorrecta');
    }
    clearFailures(ip);
    const { id } = sessions.create();
    res.setHeader('Set-Cookie', sessionCookie(id, sessionDays * 86400));
    log.info('login correcto', { ip });
    res.status(204).end();
  });

  r.post('/logout', (req, res) => {
    sessions.destroy(sessionIdFrom(req.headers.cookie));
    res.setHeader('Set-Cookie', clearCookie);
    res.status(204).end();
  });

  r.get('/me', (req, res) => {
    const s = sessions.validate(sessionIdFrom(req.headers.cookie));
    res.json({ authenticated: !!s, expiresAt: s?.exp ?? null });
  });

  return r;
}
