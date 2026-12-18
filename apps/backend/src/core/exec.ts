import { execFile } from 'node:child_process';

// Única vía de ejecución de procesos del backend: binario fijo, argumentos como lista,
// sin shell, con timeout y límite de salida. Nunca recibe texto del cliente sin validar.
// En macOS, la pestaña Display usa ps y sw_vers (rutas absolutas del sistema).
const ALLOWED_BINARIES = new Set(['git', '/bin/ps', '/usr/bin/sw_vers']);

export interface ExecResult {
  stdout: string;
  stderr: string;
}

export function run(
  bin: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {},
): Promise<ExecResult> {
  if (!ALLOWED_BINARIES.has(bin)) return Promise.reject(new Error(`binario no permitido: ${bin}`));
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        cwd: opts.cwd,
        timeout: opts.timeoutMs ?? 5000,
        maxBuffer: 1024 * 1024,
        shell: false,
        windowsHide: true,
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '', LANG: 'C', ...opts.env },
      },
      (err, stdout, stderr) => {
        if (err) reject(Object.assign(err, { stderr: String(stderr) }));
        else resolve({ stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}
