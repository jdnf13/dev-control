import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// Hash de contraseña con scrypt (node:crypto). Sin dependencias externas.
export interface PasswordRecord {
  algo: 'scrypt';
  N: number;
  r: number;
  p: number;
  salt: string; // base64
  hash: string; // base64
}

const KEYLEN = 64;
const PARAMS = { N: 1 << 15, r: 8, p: 1 };

function derive(password: string, salt: Buffer, N: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, KEYLEN, { N, r, p, maxmem: 128 * N * r * 2 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<PasswordRecord> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, PARAMS.N, PARAMS.r, PARAMS.p);
  return { algo: 'scrypt', ...PARAMS, salt: salt.toString('base64'), hash: key.toString('base64') };
}

export async function verifyPassword(password: string, rec: PasswordRecord): Promise<boolean> {
  const expected = Buffer.from(rec.hash, 'base64');
  const key = await derive(password, Buffer.from(rec.salt, 'base64'), rec.N, rec.r, rec.p);
  return key.length === expected.length && timingSafeEqual(key, expected);
}
