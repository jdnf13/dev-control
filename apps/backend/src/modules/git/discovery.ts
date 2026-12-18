import { createHash } from 'node:crypto';
import { readdir, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { HOME } from '../../core/config.ts';

// Descubre repositorios bajo las raíces configuradas. El resultado es la allowlist:
// la API solo acepta un id de esta lista, nunca una ruta enviada por el cliente.
export interface ProjectRef {
  id: string;
  name: string;
  path: string; // absoluta
  display: string; // relativa a $HOME
}

const MAX_REPOS = 100;

export function projectId(absPath: string): string {
  return createHash('sha1').update(absPath).digest('hex').slice(0, 12);
}

function toRef(absPath: string): ProjectRef {
  return {
    id: projectId(absPath),
    name: basename(absPath),
    path: absPath,
    display: absPath.startsWith(HOME) ? '~' + absPath.slice(HOME.length) : absPath,
  };
}

async function isRepo(dir: string): Promise<boolean> {
  try {
    await stat(join(dir, '.git'));
    return true;
  } catch {
    return false;
  }
}

export async function discoverProjects(opts: {
  roots: string[];
  maxDepth: number;
  include: string[];
  excludeDirs: string[];
}): Promise<ProjectRef[]> {
  const exclude = new Set(opts.excludeDirs);
  const found = new Map<string, ProjectRef>();

  async function walk(dir: string, depth: number): Promise<void> {
    if (found.size >= MAX_REPOS) return;
    if (await isRepo(dir)) {
      found.set(dir, toRef(dir));
      return; // no se desciende dentro de un repo (submódulos, node_modules...)
    }
    if (depth >= opts.maxDepth) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // sin permiso o desaparecido
    }
    for (const e of entries) {
      // Se ignoran ocultos (.cache, .nvm, .config...), enlaces simbólicos y exclusiones.
      if (!e.isDirectory() || e.name.startsWith('.') || exclude.has(e.name)) continue;
      await walk(join(dir, e.name), depth + 1);
    }
  }

  for (const root of opts.roots) await walk(resolve(root), 0);
  for (const p of opts.include) {
    const abs = resolve(p);
    if (await isRepo(abs)) found.set(abs, toRef(abs));
  }
  return [...found.values()].sort((a, b) => a.display.localeCompare(b.display));
}
