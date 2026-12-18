// Logger mínimo: una línea por evento, systemd/journald añade la marca de tiempo.
type Level = 'info' | 'warn' | 'error';

function write(level: Level, msg: string, extra?: Record<string, unknown>): void {
  const line = extra ? `${level.toUpperCase()} ${msg} ${JSON.stringify(extra)}` : `${level.toUpperCase()} ${msg}`;
  (level === 'error' ? process.stderr : process.stdout).write(line + '\n');
}

export const log = {
  info: (m: string, e?: Record<string, unknown>) => write('info', m, e),
  warn: (m: string, e?: Record<string, unknown>) => write('warn', m, e),
  error: (m: string, e?: Record<string, unknown>) => write('error', m, e),
};
