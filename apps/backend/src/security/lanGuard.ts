import type { NextFunction, Request, Response } from 'express';

// Solo se aceptan clientes IPv4 dentro de los CIDR configurados.
// El servidor además escucha únicamente en una IPv4 concreta (nunca en :: ni 0.0.0.0).
interface Cidr {
  base: number;
  mask: number;
}

function ipToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return null;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

export function parseCidr(c: string): Cidr {
  const [ip, bitsStr] = c.split('/');
  const bits = bitsStr === undefined ? 32 : Number(bitsStr);
  const base = ipToInt(ip ?? '');
  if (base === null || !Number.isInteger(bits) || bits < 8 || bits > 32) {
    throw new Error(`CIDR inválido o demasiado amplio: ${c}`);
  }
  const mask = bits === 32 ? 0xffffffff : (~(0xffffffff >>> bits)) >>> 0;
  return { base: (base & mask) >>> 0, mask };
}

export function normalizeIp(addr: string | undefined): string {
  if (!addr) return '';
  return addr.startsWith('::ffff:') ? addr.slice(7) : addr;
}

export function makeLanCheck(cidrs: string[]): (addr: string | undefined) => boolean {
  const parsed = cidrs.map(parseCidr);
  return (addr) => {
    const n = ipToInt(normalizeIp(addr));
    if (n === null) return false;
    return parsed.some((c) => ((n & c.mask) >>> 0) === c.base);
  };
}

export function lanGuard(isAllowed: (addr: string | undefined) => boolean) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (isAllowed(req.socket.remoteAddress)) return next();
    res.socket?.destroy();
  };
}
