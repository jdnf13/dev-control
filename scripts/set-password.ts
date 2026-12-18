// Define la contraseña de acceso (hash scrypt en ~/.config/devcontrol/auth.json, permisos 0600).
// Uso interactivo:  npm run setup:password
// La contraseña nunca se pasa por argumentos (quedaría en el historial y en /proc).
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { hashPassword } from '../apps/backend/src/security/password.ts';
import { writeJson } from '../apps/backend/src/core/jsonStore.ts';

const dir = process.env.DEVCONTROL_CONFIG_DIR ?? join(homedir(), '.config', 'devcontrol');

function ask(q: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // Oculta lo tecleado.
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.startsWith(q)) process.stdout.write(q);
    };
    rl.question(q, (a) => {
      rl.close();
      process.stdout.write('\n');
      resolve(a);
    });
  });
}

async function readStdin(): Promise<string> {
  let s = '';
  for await (const c of process.stdin) s += c;
  return s.split('\n')[0] ?? '';
}

let pw: string;
if (process.stdin.isTTY) {
  pw = await ask('Nueva contraseña (mín. 12 caracteres): ');
  const again = await ask('Repite la contraseña: ');
  if (pw !== again) {
    console.error('No coinciden.');
    process.exit(1);
  }
} else {
  pw = await readStdin(); // para automatizar: printf '%s\n' "$PW" | npm run setup:password
}
if (pw.length < 12) {
  console.error('Mínimo 12 caracteres.');
  process.exit(1);
}
writeJson(join(dir, 'auth.json'), await hashPassword(pw));
console.log(`Contraseña guardada en ${join(dir, 'auth.json')}. Reinicia el backend para aplicarla.`);
