import { mkdirSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PATHS } from '../../core/config.ts';
import type { DisplayReportResult } from '@devcontrol/shared';
import { HttpError } from '../../core/http.ts';

// Informes de la pestaña Display enviados desde la tablet. Se guardan como .txt
// para poder revisarlos en el host. El nombre lo genera el servidor (nunca el cliente),
// el contenido se limita en tamaño y se limpian caracteres de control.
const MAX_CHARS = 16_000;
const KEEP = 20;

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function saveDisplayReport(raw: unknown, clientIp: string): DisplayReportResult {
  const text = (raw as { text?: unknown } | undefined)?.text;
  if (typeof text !== 'string' || text.trim().length === 0) throw new HttpError(400, 'bad_request', 'Informe vacío');
  if (text.length > MAX_CHARS) throw new HttpError(413, 'too_large', 'Informe demasiado grande');
  // Solo texto imprimible, saltos de línea y tabuladores.
  const clean = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');

  const now = new Date();
  const body = [
    'DEV CONTROL · Informe de la pestaña Display',
    `Generado: ${now.toISOString()}`,
    `Cliente: ${clientIp}`,
    '',
    clean,
    '',
  ].join('\n');

  mkdirSync(PATHS.reports, { recursive: true, mode: 0o700 });
  const file = `display-${stamp(now)}.txt`;
  const path = join(PATHS.reports, file);
  writeFileSync(path, body, { mode: 0o600 });
  // Copia estable "display-latest.txt" (escritura atómica).
  const latestTmp = join(PATHS.reports, `.display-latest.${process.pid}.tmp`);
  writeFileSync(latestTmp, body, { mode: 0o600 });
  renameSync(latestTmp, join(PATHS.reports, 'display-latest.txt'));

  // Conserva solo los últimos KEEP informes con fecha.
  const old = readdirSync(PATHS.reports)
    .filter((f) => /^display-\d{8}-\d{6}\.txt$/.test(f))
    .sort()
    .slice(0, -KEEP);
  for (const f of old) unlinkSync(join(PATHS.reports, f));

  return { file, path, bytes: Buffer.byteLength(body) };
}
