import { api } from './api/client';
import { stopConnection } from './api/connection';
import { Dashboard } from './features/dashboard/Dashboard';
import { Display } from './features/display/Display';
import { Login } from './features/auth/Login';
import { Productivity } from './features/productivity/Productivity';
import { Workspace } from './features/workspace/Workspace';
import { setState, setTab, useStore, type Tab } from './store/store';
import { useNow } from './ui/components';
import { hhmm } from './ui/format';

const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: 'Sistema' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'productivity', label: 'Productividad' },
  { id: 'display', label: 'Display' },
];

function HeaderStatus() {
  const conn = useStore((s) => s.conn);
  const m = useStore((s) => s.metrics);
  const now = useNow(1000);
  return (
    <div className="flex items-center gap-4">
      {m && (
        <span className="hidden text-sm tabular-nums text-muted md:inline">
          CPU {m.cpu.loadPct}% · RAM {Math.round((m.mem.usedB / m.mem.totalB) * 100)}%
          {m.cpu.tempC !== null && ` · ${m.cpu.tempC}°C`}
        </span>
      )}
      <span className="flex items-center gap-2 text-sm" title={conn.status}>
        <span
          className={`inline-block h-3 w-3 rounded-full ${
            conn.status === 'online' ? 'bg-ok' : conn.status === 'connecting' ? 'bg-warn' : 'bg-bad'
          }`}
        />
        <span className="hidden sm:inline">
          {conn.status === 'online' ? 'en línea' : conn.status === 'connecting' ? 'conectando' : 'sin conexión'}
        </span>
      </span>
      <span className="text-xl font-semibold tabular-nums">{hhmm(now)}</span>
    </div>
  );
}

function OfflineBanner() {
  const conn = useStore((s) => s.conn);
  const last = useStore((s) => s.updatedAt.metrics);
  if (conn.status !== 'offline') return null;
  return (
    <div className="bg-bad/15 px-4 py-1.5 text-sm text-bad">
      Sin conexión con el host desde las {hhmm(conn.since)}
      {last ? ` · datos de las ${hhmm(last)}` : ''} · reintentando automáticamente…
    </div>
  );
}

async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch {
    /* aunque falle, se cierra localmente */
  }
  stopConnection();
  localStorage.removeItem('dc.hadSession');
  setState({ auth: 'out' });
}

export function App() {
  const auth = useStore((s) => s.auth);
  const tab = useStore((s) => s.tab);
  const conn = useStore((s) => s.conn.status);

  if (auth === 'unknown') return null;
  if (auth === 'out') return <Login />;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 short:px-2 short:py-1">
        <nav className="order-2 grid w-full grid-cols-4 gap-1.5 sm:order-none sm:flex sm:w-auto sm:flex-wrap sm:gap-2 short:gap-1.5">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={`btn px-1 text-[13px] leading-tight sm:px-4 sm:text-base ${tab === t.id ? 'btn-primary' : ''}`}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="flex w-full items-center justify-between gap-3 sm:w-auto">
          <HeaderStatus />
          <button className="btn text-sm" onClick={logout} aria-label="Cerrar sesión">
            Salir
          </button>
        </div>
      </header>
      <OfflineBanner />
      <main className={`scroll min-h-0 flex-1 p-3 short:p-2 ${conn === 'offline' ? 'opacity-70' : ''}`}>
        {tab === 'dashboard' && <Dashboard />}
        {tab === 'workspace' && <Workspace />}
        {tab === 'productivity' && <Productivity />}
        {tab === 'display' && <Display />}
      </main>
    </div>
  );
}
