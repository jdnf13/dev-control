import type { Task, WorkSession } from '@devcontrol/shared';
import { PATHS } from '../../core/config.ts';
import { HttpError } from '../../core/http.ts';
import { readJson, writeJson } from '../../core/jsonStore.ts';

// Tareas y sesiones en un JSON local. Las tareas se fusionan por id con
// "gana la última escritura" (updatedAt), con marcas de borrado, para que los
// cambios hechos sin conexión en la tablet se puedan reenviar sin perder nada.
const MAX_TASKS = 300;
const MAX_SESSIONS = 5000;
const TOMBSTONE_TTL = 30 * 86_400_000;
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const KINDS = new Set(['pomodoro', 'focus', 'break']);

interface Data {
  tasks: Task[];
  sessions: WorkSession[];
}

export class ProductivityStore {
  private data: Data;

  constructor() {
    this.data = readJson<Data>(PATHS.productivity, { tasks: [], sessions: [] });
  }

  tasks(): Task[] {
    return this.data.tasks;
  }

  mergeTasks(input: unknown): Task[] {
    if (!Array.isArray(input) || input.length > MAX_TASKS) throw new HttpError(400, 'bad_request', 'Lista de tareas inválida');
    const byId = new Map(this.data.tasks.map((t) => [t.id, t]));
    const now = Date.now();
    for (const raw of input) {
      const t = validateTask(raw, now);
      const cur = byId.get(t.id);
      if (!cur || t.updatedAt > cur.updatedAt) byId.set(t.id, t);
    }
    const merged = [...byId.values()]
      .filter((t) => !(t.deleted && now - t.updatedAt > TOMBSTONE_TTL))
      .slice(-MAX_TASKS);
    this.data.tasks = merged;
    writeJson(PATHS.productivity, this.data);
    return merged;
  }

  addSession(raw: unknown): WorkSession {
    const s = validateSession(raw);
    if (!this.data.sessions.some((x) => x.id === s.id)) {
      this.data.sessions.push(s);
      this.data.sessions.sort((a, b) => a.start - b.start);
      if (this.data.sessions.length > MAX_SESSIONS) this.data.sessions = this.data.sessions.slice(-MAX_SESSIONS);
      writeJson(PATHS.productivity, this.data);
    }
    return s;
  }

  sessions(from: number, to: number): WorkSession[] {
    return this.data.sessions.filter((s) => s.end >= from && s.start <= to);
  }
}

function validateTask(raw: any, now: number): Task {
  const bad = () => new HttpError(400, 'bad_request', 'Tarea inválida');
  if (!raw || typeof raw !== 'object') throw bad();
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) throw bad();
  if (typeof raw.title !== 'string' || raw.title.trim().length === 0 || raw.title.length > 200) throw bad();
  if (typeof raw.done !== 'boolean' || typeof raw.deleted !== 'boolean') throw bad();
  if (!Number.isFinite(raw.updatedAt) || raw.updatedAt > now + 86_400_000) throw bad();
  return { id: raw.id, title: raw.title.trim(), done: raw.done, deleted: raw.deleted, updatedAt: raw.updatedAt };
}

function validateSession(raw: any): WorkSession {
  const bad = () => new HttpError(400, 'bad_request', 'Sesión inválida');
  if (!raw || typeof raw !== 'object') throw bad();
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) throw bad();
  if (!KINDS.has(raw.kind)) throw bad();
  if (!Number.isFinite(raw.start) || !Number.isFinite(raw.end) || raw.end < raw.start) throw bad();
  if (raw.end - raw.start > 12 * 3_600_000) throw bad();
  const label = typeof raw.label === 'string' ? raw.label.slice(0, 120) : null;
  return { id: raw.id, kind: raw.kind, start: raw.start, end: raw.end, label };
}
