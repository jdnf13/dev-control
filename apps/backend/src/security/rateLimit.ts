// Límite de intentos fallidos de login por IP (en memoria; se reinicia con el servicio).
const WINDOW_MS = 15 * 60_000;
const MAX_FAILS = 5;

const fails = new Map<string, number[]>();

function recent(ip: string): number[] {
  const now = Date.now();
  const list = (fails.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length) fails.set(ip, list);
  else fails.delete(ip);
  return list;
}

/** Segundos a esperar si la IP está bloqueada; 0 si puede intentarlo. */
export function retryAfter(ip: string): number {
  const list = recent(ip);
  if (list.length < MAX_FAILS) return 0;
  return Math.ceil((list[0]! + WINDOW_MS - Date.now()) / 1000);
}

export function recordFailure(ip: string): void {
  const list = recent(ip);
  list.push(Date.now());
  fails.set(ip, list);
}

export function clearFailures(ip: string): void {
  fails.delete(ip);
}
