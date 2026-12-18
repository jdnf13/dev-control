import { useEffect, useState } from 'react';
import type { ServiceStatus, ShutdownResult } from '@devcontrol/shared';
import { api, ApiFailure } from '../../api/client';
import { useStore } from '../../store/store';
import { Card, Chip, Empty, Meter, Sparkline, type Tone } from '../../ui/components';
import { bytes, duration, rate } from '../../ui/format';

function serviceTone(s: ServiceStatus): Tone {
  if (s.active === 'active') return 'ok';
  if (s.active === 'failed') return 'bad';
  if (s.active === 'activating' || s.active === 'deactivating' || s.active === 'reloading') return 'warn';
  return 'muted';
}

/** Apagar el equipo: primer toque pide confirmación (se cancela sola a los 8 s), el segundo apaga. */
function ShutdownControl(props: { hostname: string }) {
  const [state, setState] = useState<{ kind: 'idle' | 'confirm' | 'busy' | 'done' | 'error'; msg?: string }>({ kind: 'idle' });

  useEffect(() => {
    if (state.kind !== 'confirm') return;
    const t = setTimeout(() => setState({ kind: 'idle' }), 8000);
    return () => clearTimeout(t);
  }, [state.kind]);

  async function shutdown() {
    setState({ kind: 'busy' });
    try {
      const r = await api<ShutdownResult>('/system/shutdown', { method: 'POST', body: { confirm: 'shutdown' }, timeoutMs: 25_000 });
      setState({ kind: 'done', msg: r.message });
    } catch (e) {
      setState({ kind: 'error', msg: e instanceof ApiFailure ? e.message : 'No se pudo apagar' });
    }
  }

  if (state.kind === 'done') return <p className="mt-3 text-sm font-medium text-bad">{state.msg}…</p>;
  if (state.kind === 'confirm' || state.kind === 'busy') {
    return (
      <div className="mt-3 rounded-lg border border-bad/50 bg-bad/10 p-2">
        <p className="mb-2 text-sm">
          ¿Apagar <b>{props.hostname}</b>? Se cerrarán todas las aplicaciones.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn text-sm" onClick={() => setState({ kind: 'idle' })} disabled={state.kind === 'busy'}>
            Cancelar
          </button>
          <button className="btn btn-danger text-sm" onClick={shutdown} disabled={state.kind === 'busy'}>
            {state.kind === 'busy' ? 'Apagando…' : 'Sí, apagar'}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-3">
      <button className="btn btn-danger w-full text-sm" onClick={() => setState({ kind: 'confirm' })}>
        ⏻ Apagar equipo
      </button>
      {state.kind === 'error' && <p className="mt-1 text-sm text-bad">{state.msg}</p>}
    </div>
  );
}

export function Dashboard() {
  const m = useStore((s) => s.metrics);
  const history = useStore((s) => s.cpuHistory);
  const services = useStore((s) => s.services);

  if (!m) return <Empty>Esperando datos del host…</Empty>;
  const memPct = (m.mem.usedB / m.mem.totalB) * 100;
  const temp = m.cpu.tempC;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:h-full md:min-h-0 md:grid-cols-3 md:grid-rows-[auto_1fr] short:gap-2 md:short:grid-cols-4 md:short:grid-rows-1">
      <Card
        title="CPU"
        right={
          temp !== null ? (
            <Chip tone={temp >= 85 ? 'bad' : temp >= 70 ? 'warn' : 'ok'}>{temp} °C</Chip>
          ) : (
            <Chip tone="muted">sin sensor</Chip>
          )
        }
      >
        <div className="text-4xl font-bold tabular-nums short:text-2xl">{m.cpu.loadPct}%</div>
        <Sparkline values={history} />
        <div className="mt-2 grid grid-cols-4 gap-2 short:mt-1">
          {m.cpu.coresPct.map((c, i) => (
            <div key={i}>
              <Meter pct={c} />
              <div className="mt-0.5 text-center text-xs tabular-nums text-muted">{c}%</div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Memoria">
        <div className="text-4xl font-bold tabular-nums short:text-2xl">{Math.round(memPct)}%</div>
        <div className="mb-2 text-sm text-muted">
          {bytes(m.mem.usedB)} de {bytes(m.mem.totalB)}
        </div>
        <Meter pct={memPct} />
        {m.mem.swapTotalB > 0 && (
          <>
            <div className="mb-1 mt-3 text-sm text-muted">
              Swap {bytes(m.mem.swapUsedB)} de {bytes(m.mem.swapTotalB)}
            </div>
            <Meter pct={(m.mem.swapUsedB / m.mem.swapTotalB) * 100} />
          </>
        )}
      </Card>

      <Card title="Sistema">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Host</dt>
          <dd className="truncate">{m.hostname}</dd>
          <dt className="text-muted">Uptime</dt>
          <dd>{duration(m.uptimeS)}</dd>
          {m.net && (
            <>
              <dt className="text-muted">Red</dt>
              <dd className="truncate">
                {m.net.iface} · {m.net.ipv4 ?? 'sin IP'}
              </dd>
              <dt className="text-muted">↓ / ↑</dt>
              <dd className="tabular-nums">
                {rate(m.net.rxBps)} / {rate(m.net.txBps)}
              </dd>
            </>
          )}
        </dl>
        <div className="mt-3 space-y-2">
          {m.disks.map((d) => (
            <div key={d.mount}>
              <div className="flex justify-between text-sm">
                <span className="truncate">{d.mount}</span>
                <span className="tabular-nums text-muted">
                  {bytes(d.usedB)} / {bytes(d.sizeB)}
                </span>
              </div>
              <Meter pct={(d.usedB / d.sizeB) * 100} />
            </div>
          ))}
        </div>
        <ShutdownControl hostname={m.hostname} />
      </Card>

      <Card title="Servicios" className="sm:col-span-2 md:col-span-3 md:short:col-span-1">
        {!services ? (
          <Empty>Sin datos de servicios (¿broker detenido?)</Empty>
        ) : services.length === 0 ? (
          <Empty>No hay servicios configurados.</Empty>
        ) : (
          <ul className="scroll grid min-h-0 grid-cols-1 content-start gap-2 sm:grid-cols-2 md:grid-cols-3 short:gap-1.5 md:short:grid-cols-1">
            {services.map((s) => (
              <li key={s.scope + s.unit} className="flex items-center justify-between gap-2 rounded-lg bg-bg px-3 py-2 short:py-1">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{s.unit.replace(/\.service$/, '')}</div>
                  <div className="truncate text-xs text-muted">{s.scope === 'user' ? 'usuario' : 'sistema'}</div>
                </div>
                <Chip tone={serviceTone(s)}>{s.active === 'not-found' ? 'no existe' : s.sub || s.active}</Chip>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
