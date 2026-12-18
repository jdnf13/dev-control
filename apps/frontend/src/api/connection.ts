import { io, type Socket } from 'socket.io-client';
import { TOPICS, type ClientToServerEvents, type ServerToClientEvents, type Snapshot } from '@devcontrol/shared';
import { applySnapshot, applyTopic, getState, persistNow, setState, subscribe, TAB_TOPICS } from '../store/store';
import { syncProductivity } from '../store/productivity';
import { api, ApiFailure } from './client';

// Gestor de conexión: WebSocket con reconexión automática (backoff hasta 10 s),
// resincronización por snapshot REST al reconectar y comprobación de sesión.
let socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;

function setConn(status: 'connecting' | 'online' | 'offline'): void {
  const cur = getState().conn;
  if (cur.status === status) return;
  // "offline" conserva la hora de la primera caída hasta que se recupera.
  if (status === 'connecting' && cur.status === 'offline') return;
  setState({ conn: { status, since: Date.now() } });
  if (status === 'offline') persistNow();
}

async function resync(): Promise<void> {
  try {
    applySnapshot(await api<Snapshot>('/snapshot', { timeoutMs: 15_000 }));
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 401) setState({ auth: 'out' });
  }
  void syncProductivity();
}

function subscribeTopics(): void {
  socket?.emit('subscribe', TAB_TOPICS[getState().tab]);
}

export async function checkAuth(): Promise<void> {
  try {
    const me = await api<{ authenticated: boolean }>('/auth/me', { timeoutMs: 6000 });
    setState({ auth: me.authenticated ? 'in' : 'out' });
  } catch {
    // Host inalcanzable: si había sesión antes, se muestran los datos guardados.
    setState({ auth: localStorage.getItem('dc.hadSession') ? 'in' : 'out' });
    setConn('offline');
  }
}

export function startConnection(): void {
  if (socket) return;
  localStorage.setItem('dc.hadSession', '1');
  socket = io({
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10_000,
    randomizationFactor: 0.3,
    timeout: 8000,
    withCredentials: true,
  });

  socket.on('connect', () => {
    setConn('online');
    subscribeTopics();
    void resync();
  });
  socket.on('disconnect', () => setConn('offline'));
  socket.on('connect_error', async () => {
    setConn('offline');
    // El rechazo del handshake no distingue causa: si el host responde y la sesión no es válida, al login.
    try {
      const me = await api<{ authenticated: boolean }>('/auth/me', { timeoutMs: 5000 });
      if (!me.authenticated) {
        stopConnection();
        setState({ auth: 'out' });
      }
    } catch {
      /* host caído: Socket.IO seguirá reintentando */
    }
  });

  for (const t of TOPICS) {
    socket.on(`${t}:update` as 'metrics:update', (env) => applyTopic(t, env.data, env.ts));
  }
}

export function stopConnection(): void {
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
}

// Cambio de pestaña => cambio de suscripción (el backend deja de sondear lo que no se ve).
let lastTab = getState().tab;
subscribe(() => {
  const tab = getState().tab;
  if (tab !== lastTab) {
    lastTab = tab;
    if (socket?.connected) subscribeTopics();
  }
});

// Silk congela pestañas en segundo plano: al volver, reconecta de inmediato.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && socket && !socket.connected) socket.connect();
  if (document.visibilityState === 'hidden') persistNow();
});
