import type { ChangedFile, GitCommit, ProjectDetail, ProjectStatus } from '@devcontrol/shared';
import { run } from '../../core/exec.ts';
import type { ProjectRef } from './discovery.ts';

// Consultas Git de solo lectura con argumentos fijos.
// GIT_OPTIONAL_LOCKS=0 evita que "status" reescriba el índice (no toca los repos).
const GIT_ENV = { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
const MAX_FILES = 50;
const SEP = '\x1f';

interface Parsed {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  files: ChangedFile[];
  dirty: ProjectStatus['dirty'];
}

export function parsePorcelainV2(out: string): Parsed {
  const r: Parsed = {
    branch: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    files: [],
    dirty: { staged: 0, unstaged: 0, untracked: 0, conflicts: 0 },
  };
  for (const line of out.split('\n')) {
    if (!line) continue;
    if (line.startsWith('# branch.head ')) {
      const h = line.slice(14);
      r.branch = h === '(detached)' ? null : h;
    } else if (line.startsWith('# branch.upstream ')) {
      r.upstream = line.slice(18);
    } else if (line.startsWith('# branch.ab ')) {
      const m = /^\+(\d+) -(\d+)$/.exec(line.slice(12));
      if (m) {
        r.ahead = Number(m[1]);
        r.behind = Number(m[2]);
      }
    } else if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const xy = line.slice(2, 4);
      const x = xy[0] ?? '.';
      const y = xy[1] ?? '.';
      if (x !== '.') r.dirty.staged++;
      if (y !== '.') r.dirty.unstaged++;
      // Ruta: último campo (en tipo 2 va "ruta\torigen").
      const fields = line.split(' ');
      const nFixed = line.startsWith('1 ') ? 8 : 9;
      const path = fields.slice(nFixed).join(' ').split('\t')[0] ?? '';
      r.files.push({ path, index: x, worktree: y });
    } else if (line.startsWith('u ')) {
      r.dirty.conflicts++;
      const path = line.split(' ').slice(10).join(' ');
      r.files.push({ path, index: 'U', worktree: 'U' });
    } else if (line.startsWith('? ')) {
      r.dirty.untracked++;
      r.files.push({ path: line.slice(2), index: '?', worktree: '?' });
    }
  }
  return r;
}

async function lastCommit(cwd: string): Promise<GitCommit | null> {
  try {
    const { stdout } = await run('git', ['log', '-1', `--format=%h${SEP}%s${SEP}%an${SEP}%cI`], { cwd, env: GIT_ENV });
    const [hash, subject, author, date] = stdout.trim().split(SEP);
    if (!hash) return null;
    return { hash, subject: (subject ?? '').slice(0, 200), author: author ?? '', date: date ?? '' };
  } catch {
    return null; // repo sin commits
  }
}

async function inspect(ref: ProjectRef): Promise<{ status: ProjectStatus; files: ChangedFile[] }> {
  const base = {
    id: ref.id,
    name: ref.name,
    path: ref.display,
    checkedAt: Date.now(),
  };
  try {
    const [st, commit] = await Promise.all([
      run('git', ['status', '--porcelain=v2', '--branch', '--untracked-files=normal', '--no-renames'], {
        cwd: ref.path,
        env: GIT_ENV,
        timeoutMs: 8000,
      }),
      lastCommit(ref.path),
    ]);
    const p = parsePorcelainV2(st.stdout);
    return {
      status: {
        ...base,
        branch: p.branch,
        upstream: p.upstream,
        ahead: p.ahead,
        behind: p.behind,
        dirty: p.dirty,
        lastCommit: commit,
        error: null,
      },
      files: p.files,
    };
  } catch (e) {
    const msg = ((e as { stderr?: string }).stderr || (e as Error).message || 'error').split('\n')[0]!.slice(0, 200);
    return {
      status: {
        ...base,
        branch: null,
        upstream: null,
        ahead: 0,
        behind: 0,
        dirty: { staged: 0, unstaged: 0, untracked: 0, conflicts: 0 },
        lastCommit: null,
        error: msg,
      },
      files: [],
    };
  }
}

/** Inspecciona en serie de 2 en 2 para no saturar un portátil de 2 núcleos. */
export async function inspectAll(refs: ProjectRef[]): Promise<ProjectStatus[]> {
  const out: ProjectStatus[] = new Array(refs.length);
  let i = 0;
  const worker = async () => {
    while (i < refs.length) {
      const idx = i++;
      out[idx] = (await inspect(refs[idx]!)).status;
    }
  };
  await Promise.all([worker(), worker()]);
  return out;
}

export async function inspectDetail(ref: ProjectRef): Promise<ProjectDetail> {
  const { status, files } = await inspect(ref);
  return { ...status, files: files.slice(0, MAX_FILES), filesTruncated: files.length > MAX_FILES };
}
