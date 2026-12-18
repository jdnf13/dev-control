import { useSyncExternalStore } from 'react';
import type { DisplayStatus, DockerStatus, ProjectStatus, ServiceStatus, Snapshot, SystemMetrics, Topic } from '@devcontrol/shared';

// Store mínimo (sin librerías): estado inmutable + suscriptores + useSyncExternalStore.
export type Tab = 'dashboard' | 'workspace' | 'productivity' | 'display';
export type ConnStatus = 'connecting' | 'online' | 'offline';

export interface State {
  auth: 'unknown' | 'out' | 'in';
  conn: { status: ConnStatus; since: number };
  tab: Tab;
  metrics: SystemMetrics | null;
  cpuHistory: number[];
  services: ServiceStatus[] | null;
  projects: ProjectStatus[] | null;
  docker: DockerStatus | null;
  display: DisplayStatus | null;
  updatedAt: Partial<Record<Topic, number>>;
}

const HISTORY = 60; // 2 min a 2 s
const LS_KEY = 'dc.snapshot.v1';

function restore(): Partial<State> {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return {};
    const s = JSON.parse(raw) as Partial<State>;
    return {
      metrics: s.metrics ?? null,
      services: s.services ?? null,
      projects: s.projects ?? null,
      docker: s.docker ?? null,
      display: s.display ?? null,
      updatedAt: s.updatedAt ?? {},
    };
  } catch {
    return {};
  }
}

const savedTab = (localStorage.getItem('dc.tab') as Tab | null) ?? 'dashboard';

let state: State = {
  auth: 'unknown',
  conn: { status: 'connecting', since: Date.now() },
  tab: ['dashboard', 'workspace', 'productivity', 'display'].includes(savedTab) ? savedTab : 'dashboard',
  metrics: null,
  cpuHistory: [],
  services: null,
  projects: null,
  docker: null,
  display: null,
  updatedAt: {},
  ...restore(),
};

const listeners = new Set<() => void>();

export function getState(): State {
  return state;
}

export function setState(patch: Partial<State>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  schedulePersist();
}

export function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

// Persistencia del último estado conocido (máx. cada 15 s) para mostrar algo tras recargar sin conexión.
let persistTimer: number | null = null;
function schedulePersist(): void {
  if (persistTimer !== null) return;
  persistTimer = window.setTimeout(persistNow, 15_000);
}
export function persistNow(): void {
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = null;
  const { metrics, services, projects, docker, display, updatedAt } = state;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ metrics, services, projects, docker, display, updatedAt }));
  } catch {
    /* cuota llena: se ignora */
  }
}

// ---------- Actualizaciones por tema ----------
export function applyTopic(topic: Topic, data: unknown, ts = Date.now()): void {
  const updatedAt = { ...state.updatedAt, [topic]: ts };
  switch (topic) {
    case 'metrics': {
      const m = data as SystemMetrics;
      const cpuHistory = state.cpuHistory.concat(m.cpu.loadPct);
      if (cpuHistory.length > HISTORY) cpuHistory.splice(0, cpuHistory.length - HISTORY);
      setState({ metrics: m, cpuHistory, updatedAt });
      break;
    }
    case 'services':
      setState({ services: data as ServiceStatus[], updatedAt });
      break;
    case 'projects':
      setState({ projects: data as ProjectStatus[], updatedAt });
      break;
    case 'docker':
      setState({ docker: data as DockerStatus, updatedAt });
      break;
    case 'display':
      setState({ display: data as DisplayStatus, updatedAt });
      break;
  }
}

export function applySnapshot(s: Snapshot): void {
  const ts = s.serverTime;
  if (s.metrics) applyTopic('metrics', s.metrics, ts);
  if (s.services) applyTopic('services', s.services, ts);
  if (s.projects) applyTopic('projects', s.projects, ts);
  if (s.docker) applyTopic('docker', s.docker, ts);
  if (s.display) applyTopic('display', s.display, ts);
}

export function setTab(tab: Tab): void {
  localStorage.setItem('dc.tab', tab);
  setState({ tab });
}

export const TAB_TOPICS: Record<Tab, Topic[]> = {
  dashboard: ['metrics', 'services'],
  workspace: ['metrics', 'projects', 'docker'],
  productivity: ['metrics'],
  display: ['metrics', 'display'],
};
