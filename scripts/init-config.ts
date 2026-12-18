// Crea ~/.config/devcontrol/config.json (solo si no existe) a partir del ejemplo del SO:
//   Linux → config/devcontrol.example.json, macOS → config/devcontrol.example.macos.json
// y ajusta lo que se puede detectar: IP de la LAN, interfaz, red permitida y carpeta de proyectos.
// No toca nada fuera de ~/.config/devcontrol y ~/.local/share/devcontrol.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.env.DEVCONTROL_CONFIG_DIR ?? join(homedir(), '.config', 'devcontrol');
const target = join(dir, 'config.json');
const isMac = process.platform === 'darwin';
const example = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'config',
  isMac ? 'devcontrol.example.macos.json' : 'devcontrol.example.json',
);

/** Primera IPv4 privada que no sea de loopback ni de Docker/VPN. Prefiere en0 en macOS. */
function lanAddress(): { iface: string; ip: string } | null {
  const ifs = networkInterfaces();
  const names = Object.keys(ifs).sort((a, b) => (a === 'en0' ? -1 : b === 'en0' ? 1 : 0));
  for (const name of names) {
    if (/^(lo|docker|br-|veth|virbr|utun|tun|tap|wg|bridge|awdl|llw|vmnet)/.test(name)) continue;
    const a = ifs[name]?.find((x) => x.family === 'IPv4' && !x.internal);
    if (a && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) return { iface: name, ip: a.address };
  }
  return null;
}

mkdirSync(dir, { recursive: true, mode: 0o700 });
// El directorio de datos debe existir antes de arrancar (ReadWritePaths en la unidad systemd).
mkdirSync(process.env.DEVCONTROL_DATA_DIR ?? join(homedir(), '.local', 'share', 'devcontrol'), {
  recursive: true,
  mode: 0o700,
});
if (existsSync(target)) {
  console.log(`Ya existe ${target}; no se modifica.`);
} else {
  const cfg = JSON.parse(readFileSync(example, 'utf8'));
  cfg.projects.roots = [homedir()];
  const lan = lanAddress();
  if (lan) {
    cfg.server.host = lan.ip;
    cfg.server.allowedCidrs = [lan.ip.split('.').slice(0, 3).join('.') + '.0/24'];
    cfg.network.iface = lan.iface;
    console.log(`Detectado: ${lan.iface} con IP ${lan.ip}.`);
  } else {
    console.log('No se detectó una IP de la LAN: edita server.host, allowedCidrs y network.iface a mano.');
  }
  writeFileSync(target, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  chmodSync(target, 0o600);
  console.log(`Creado ${target} (${isMac ? 'macOS' : 'Linux'}). Revisa server.host, allowedCidrs, projects.roots y services.`);
}
