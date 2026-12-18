// Contratos de la API v1 y de los eventos WebSocket. Solo tipos: se borran en tiempo de ejecución.

export const API_PREFIX = '/api/v1';

export interface ApiError {
  error: { code: string; message: string };
}

// ---------- Sistema ----------
export interface CpuMetrics {
  loadPct: number;
  coresPct: number[];
  tempC: number | null;
}
export interface MemMetrics {
  totalB: number;
  usedB: number; // memoria activa (excluye caché)
  swapTotalB: number;
  swapUsedB: number;
}
export interface DiskMetrics {
  mount: string;
  sizeB: number;
  usedB: number;
}
export interface NetMetrics {
  iface: string;
  ipv4: string | null;
  rxBps: number;
  txBps: number;
}
export interface SystemMetrics {
  cpu: CpuMetrics;
  mem: MemMetrics;
  disks: DiskMetrics[];
  net: NetMetrics | null;
  uptimeS: number;
  hostname: string;
  ts: number;
}

export interface ServiceStatus {
  unit: string;
  scope: 'system' | 'user';
  active: string; // active | inactive | failed | activating | unknown
  sub: string;
  since: string | null; // ISO
  description: string;
}

// POST /api/v1/system/shutdown -> 202
export interface ShutdownResult {
  ok: boolean;
  message: string;
}

// ---------- Workspace ----------
export interface GitCommit {
  hash: string;
  subject: string;
  author: string;
  date: string; // ISO
}
export interface ProjectStatus {
  id: string;
  name: string;
  path: string; // relativo a $HOME, p. ej. ~/Repos/backend
  branch: string | null; // null = HEAD separado
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: { staged: number; unstaged: number; untracked: number; conflicts: number };
  lastCommit: GitCommit | null;
  error: string | null;
  checkedAt: number;
}
export interface ChangedFile {
  path: string;
  index: string; // estado X de porcelain
  worktree: string; // estado Y de porcelain
}
export interface ProjectDetail extends ProjectStatus {
  files: ChangedFile[];
  filesTruncated: boolean;
}

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
}
export interface DockerStatus {
  available: boolean;
  reason: string | null;
  containers: ContainerInfo[];
}

// ---------- Productividad ----------
export interface Task {
  id: string;
  title: string;
  done: boolean;
  deleted: boolean; // tombstone para fusionar cambios offline
  updatedAt: number;
}
export interface WorkSession {
  id: string;
  kind: 'pomodoro' | 'focus' | 'break';
  start: number;
  end: number;
  label: string | null;
}

// ---------- Display ----------
export interface BridgeStatus {
  installed: boolean;
  running: boolean;
  listening: boolean;
  url: string | null;
}
export interface DisplayStatus {
  sessionType: 'wayland' | 'x11' | 'quartz' | 'unknown'; // quartz = macOS
  desktop: string | null;
  weylus: BridgeStatus;
  deskreen: BridgeStatus;
  hostIp: string;
}

// ---------- Snapshot / tiempo real ----------
export interface Snapshot {
  metrics: SystemMetrics | null;
  services: ServiceStatus[] | null;
  projects: ProjectStatus[] | null;
  docker: DockerStatus | null;
  display: DisplayStatus | null;
  serverTime: number;
  version: string;
}

export type Topic = 'metrics' | 'services' | 'projects' | 'docker' | 'display';
export const TOPICS: readonly Topic[] = ['metrics', 'services', 'projects', 'docker', 'display'];

export interface TopicPayloads {
  metrics: SystemMetrics;
  services: ServiceStatus[];
  projects: ProjectStatus[];
  docker: DockerStatus;
  display: DisplayStatus;
}

export interface Envelope<T> {
  seq: number;
  ts: number;
  data: T;
}

export interface ServerToClientEvents {
  'server:hello': (p: { version: string; serverTime: number }) => void;
  'metrics:update': (p: Envelope<SystemMetrics>) => void;
  'services:update': (p: Envelope<ServiceStatus[]>) => void;
  'projects:update': (p: Envelope<ProjectStatus[]>) => void;
  'docker:update': (p: Envelope<DockerStatus>) => void;
  'display:update': (p: Envelope<DisplayStatus>) => void;
}
export interface ClientToServerEvents {
  subscribe: (topics: Topic[]) => void;
}

// POST /api/v1/display/report  {text} -> 201
export interface DisplayReportResult {
  file: string;
  path: string;
  bytes: number;
}
