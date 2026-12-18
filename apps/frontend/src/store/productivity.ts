import { useSyncExternalStore } from 'react';
import type { Task, WorkSession } from '@devcontrol/shared';
import { api } from '../api/client';

// Productividad local-first: todo se guarda primero en localStorage y se sincroniza
// con el host cuando hay conexión (tareas: fusión por updatedAt; sesiones: POST idempotente).

export function uid(): string {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown): void {
  localStorage.setItem(key, JSON.stringify(v));
}

// ---------- Pomodoro ----------
export type PomodoroMode = 'focus' | 'break';
export interface PomodoroState {
  mode: PomodoroMode;
  durationMs: number;
  startedAt: number | null; // inicio del bloque actual (para registrar la sesión)
  endsAt: number | null; // en marcha
  remainingMs: number | null; // en pausa
  label: string;
  finishedAt: number | null; // aviso visual del último fin
}

export interface PState {
  tasks: Task[]; // incluye marcas de borrado
  tasksDirty: boolean;
  pendingSessions: WorkSession[];
  sessionsToday: WorkSession[]; // confirmadas por el host
  pomodoro: PomodoroState;
}

const DEFAULT_POMO: PomodoroState = {
  mode: 'focus',
  durationMs: 25 * 60_000,
  startedAt: null,
  endsAt: null,
  remainingMs: null,
  label: '',
  finishedAt: null,
};

let ps: PState = {
  tasks: load<Task[]>('dc.tasks', []),
  tasksDirty: load<boolean>('dc.tasksDirty', false),
  pendingSessions: load<WorkSession[]>('dc.pendingSessions', []),
  sessionsToday: load<WorkSession[]>('dc.sessionsToday', []),
  pomodoro: { ...DEFAULT_POMO, ...load<Partial<PomodoroState>>('dc.pomodoro', {}) },
};

const listeners = new Set<() => void>();
function set(patch: Partial<PState>): void {
  ps = { ...ps, ...patch };
  if ('tasks' in patch) save('dc.tasks', ps.tasks);
  if ('tasksDirty' in patch) save('dc.tasksDirty', ps.tasksDirty);
  if ('pendingSessions' in patch) save('dc.pendingSessions', ps.pendingSessions);
  if ('sessionsToday' in patch) save('dc.sessionsToday', ps.sessionsToday);
  if ('pomodoro' in patch) save('dc.pomodoro', ps.pomodoro);
  listeners.forEach((l) => l());
}
export function useProductivity<T>(sel: (s: PState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sel(ps),
  );
}

// ---------- Tareas ----------
function mergeTasks(a: Task[], b: Task[]): Task[] {
  const m = new Map(a.map((t) => [t.id, t]));
  for (const t of b) {
    const cur = m.get(t.id);
    if (!cur || t.updatedAt > cur.updatedAt) m.set(t.id, t);
  }
  return [...m.values()];
}

function touch(tasks: Task[]): void {
  set({ tasks, tasksDirty: true });
  void syncProductivity();
}

export function addTask(title: string): void {
  const t = title.trim().slice(0, 200);
  if (!t) return;
  touch([...ps.tasks, { id: uid(), title: t, done: false, deleted: false, updatedAt: Date.now() }]);
}
export function toggleTask(id: string): void {
  touch(ps.tasks.map((t) => (t.id === id ? { ...t, done: !t.done, updatedAt: Date.now() } : t)));
}
export function deleteTask(id: string): void {
  touch(ps.tasks.map((t) => (t.id === id ? { ...t, deleted: true, updatedAt: Date.now() } : t)));
}
export function clearDone(): void {
  const now = Date.now();
  touch(ps.tasks.map((t) => (t.done && !t.deleted ? { ...t, deleted: true, updatedAt: now } : t)));
}

// ---------- Sincronización ----------
let syncing = false;
function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export async function syncProductivity(): Promise<void> {
  if (syncing) return;
  syncing = true;
  let ok = false;
  try {
    // 1) Sesiones pendientes (idempotente por id).
    for (const s of ps.pendingSessions) {
      await api('/productivity/sessions', { method: 'POST', body: s });
      set({ pendingSessions: ps.pendingSessions.filter((x) => x.id !== s.id) });
    }
    // 2) Tareas: se envía la lista local y se adopta la fusión del servidor.
    const sent = ps.tasks;
    const merged = await api<Task[]>('/productivity/tasks', { method: 'PUT', body: sent });
    // Cambios hechos mientras viajaba la petición se conservan (gana updatedAt mayor).
    const changedMeanwhile = ps.tasks !== sent;
    set({ tasks: mergeTasks(merged, ps.tasks), tasksDirty: changedMeanwhile });
    // 3) Sesiones de hoy.
    set({ sessionsToday: await api<WorkSession[]>(`/productivity/sessions?from=${startOfToday()}&to=${Date.now()}`) });
    ok = true;
  } catch {
    /* sin conexión: se reintentará al reconectar */
  } finally {
    syncing = false;
  }
  if (ok && ps.tasksDirty) {
    // Hubo cambios durante la sincronización: un único reintento diferido.
    setTimeout(() => void syncProductivity(), 1000);
  }
}

// ---------- Pomodoro: acciones ----------
export function pomoStart(): void {
  const p = ps.pomodoro;
  const now = Date.now();
  const remaining = p.remainingMs ?? p.durationMs;
  set({ pomodoro: { ...p, endsAt: now + remaining, remainingMs: null, startedAt: p.startedAt ?? now, finishedAt: null } });
  unlockAudio();
}
export function pomoPause(): void {
  const p = ps.pomodoro;
  if (!p.endsAt) return;
  set({ pomodoro: { ...p, remainingMs: Math.max(0, p.endsAt - Date.now()), endsAt: null } });
}
export function pomoReset(mode: PomodoroMode = ps.pomodoro.mode, minutes?: number): void {
  const durationMs = (minutes ?? (mode === 'focus' ? 25 : 5)) * 60_000;
  set({ pomodoro: { ...ps.pomodoro, mode, durationMs, startedAt: null, endsAt: null, remainingMs: null, finishedAt: null } });
}
export function pomoLabel(label: string): void {
  set({ pomodoro: { ...ps.pomodoro, label: label.slice(0, 120) } });
}

function completePomodoro(now: number): void {
  const p = ps.pomodoro;
  const session: WorkSession = {
    id: uid(),
    kind: p.mode === 'focus' ? 'pomodoro' : 'break',
    start: p.startedAt ?? now - p.durationMs,
    end: now,
    label: p.label || null,
  };
  const nextMode: PomodoroMode = p.mode === 'focus' ? 'break' : 'focus';
  set({
    pendingSessions: [...ps.pendingSessions, session],
    sessionsToday: [...ps.sessionsToday, session],
    pomodoro: {
      ...p,
      mode: nextMode,
      durationMs: (nextMode === 'focus' ? 25 : 5) * 60_000,
      startedAt: null,
      endsAt: null,
      remainingMs: null,
      finishedAt: now,
    },
  });
  beep();
  void syncProductivity();
}

// Comprobación global (independiente de la pestaña visible). 1 Hz es suficiente.
setInterval(() => {
  const p = ps.pomodoro;
  if (p.endsAt && Date.now() >= p.endsAt) completePomodoro(Date.now());
}, 1000);

// ---------- Aviso sonoro (Web Audio, sin ficheros) ----------
let audio: AudioContext | null = null;
function unlockAudio(): void {
  // Silk exige un gesto del usuario para habilitar audio: se crea al pulsar "Iniciar".
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}
function beep(): void {
  if (!audio) return;
  const t = audio.currentTime;
  for (let i = 0; i < 3; i++) {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.15;
    o.connect(g).connect(audio.destination);
    o.start(t + i * 0.35);
    o.stop(t + i * 0.35 + 0.2);
  }
}
