import type { NextFunction, Request, Response } from 'express';

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function sendError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message } });
}

// Express 5 ya propaga las promesas rechazadas; este manejador da forma a la respuesta.
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) return sendError(res, err.status, err.code, err.message);
  if ((err as { type?: string }).type === 'entity.too.large') return sendError(res, 413, 'too_large', 'Cuerpo demasiado grande');
  if ((err as { type?: string }).type === 'entity.parse.failed') return sendError(res, 400, 'bad_json', 'JSON inválido');
  process.stderr.write(`ERROR ${(err as Error)?.stack ?? String(err)}\n`);
  sendError(res, 500, 'internal', 'Error interno');
}

export function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout: ${label}`)), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}
