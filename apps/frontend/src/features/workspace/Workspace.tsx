import { useEffect, useState } from 'react';
import type { ProjectDetail, ProjectStatus } from '@devcontrol/shared';
import { api, ApiFailure } from '../../api/client';
import { applyTopic, useStore } from '../../store/store';
import { Card, Chip, Empty } from '../../ui/components';
import { ago } from '../../ui/format';

function dirtyCount(p: ProjectStatus): number {
  return p.dirty.staged + p.dirty.unstaged + p.dirty.untracked + p.dirty.conflicts;
}

function ProjectRow(props: { p: ProjectStatus; selected: boolean; onSelect: () => void }) {
  const { p } = props;
  const n = dirtyCount(p);
  return (
    <li>
      <button
        onClick={props.onSelect}
        className={`flex min-h-[60px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left short:min-h-[48px] short:py-1 ${
          props.selected ? 'bg-accent/15' : 'bg-bg active:bg-line'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{p.name}</span>
            {p.error ? (
              <Chip tone="bad">error</Chip>
            ) : (
              <Chip tone="accent">{p.branch ?? 'HEAD separado'}</Chip>
            )}
          </div>
          <div className="truncate text-xs text-muted">
            {p.lastCommit ? `${p.lastCommit.subject} · ${ago(p.lastCommit.date)}` : p.error ?? 'sin commits'}
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          {p.ahead > 0 && <Chip tone="warn">↑{p.ahead}</Chip>}
          {p.behind > 0 && <Chip tone="warn">↓{p.behind}</Chip>}
          {p.dirty.conflicts > 0 && <Chip tone="bad">{p.dirty.conflicts} conflictos</Chip>}
          {n > 0 ? <Chip tone="warn">{n} {n === 1 ? 'cambio' : 'cambios'}</Chip> : !p.error && <Chip tone="ok">limpio</Chip>}
        </div>
      </button>
    </li>
  );
}

function Detail(props: { id: string }) {
  const [d, setD] = useState<ProjectDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setD(null);
    setErr(null);
    api<ProjectDetail>(`/projects/${props.id}`)
      .then((v) => alive && setD(v))
      .catch((e: unknown) => alive && setErr(e instanceof ApiFailure ? e.message : 'Error'));
    return () => {
      alive = false;
    };
  }, [props.id]);

  if (err) return <Empty>{err}</Empty>;
  if (!d) return <Empty>Cargando…</Empty>;
  return (
    <div className="flex min-h-0 flex-col gap-2 text-sm">
      <div className="truncate text-muted">{d.path}</div>
      <div>
        Rama <b>{d.branch ?? 'HEAD separado'}</b>
        {d.upstream && <span className="text-muted"> → {d.upstream}</span>}
      </div>
      {d.lastCommit && (
        <div className="rounded-lg bg-bg p-2">
          <div className="font-mono text-xs text-accent">{d.lastCommit.hash}</div>
          <div>{d.lastCommit.subject}</div>
          <div className="text-xs text-muted">
            {d.lastCommit.author} · {ago(d.lastCommit.date)}
          </div>
        </div>
      )}
      <div className="text-muted">
        {d.dirty.staged} preparados · {d.dirty.unstaged} modificados · {d.dirty.untracked} nuevos
      </div>
      <ul className="scroll min-h-0 flex-1 space-y-0.5 font-mono text-xs">
        {d.files.map((f) => (
          <li key={f.path} className="flex gap-2">
            <span className="w-6 shrink-0 text-warn">
              {f.index}
              {f.worktree}
            </span>
            <span className="truncate">{f.path}</span>
          </li>
        ))}
        {d.filesTruncated && <li className="text-muted">… (máx. 50)</li>}
      </ul>
    </div>
  );
}

export function Workspace() {
  const projects = useStore((s) => s.projects);
  const docker = useStore((s) => s.docker);
  const [onlyDirty, setOnlyDirty] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [rescanning, setRescanning] = useState(false);

  const list = (projects ?? []).filter((p) => !onlyDirty || dirtyCount(p) > 0 || p.ahead > 0 || p.behind > 0);

  async function rescan() {
    setRescanning(true);
    try {
      applyTopic('projects', await api<ProjectStatus[]>('/projects/rescan', { method: 'POST', timeoutMs: 60_000 }));
    } catch {
      /* sin conexión */
    } finally {
      setRescanning(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-3 md:h-full md:min-h-0 md:grid-cols-[3fr_2fr] short:gap-2">
      <Card
        title={`Proyectos (${projects?.length ?? 0})`}
        right={
          <div className="flex gap-2">
            <button className={`btn min-h-[44px] text-sm ${onlyDirty ? 'btn-primary' : ''}`} onClick={() => setOnlyDirty(!onlyDirty)}>
              Solo con cambios
            </button>
            <button className="btn min-h-[44px] text-sm" onClick={rescan} disabled={rescanning}>
              {rescanning ? 'Buscando…' : 'Re-escanear'}
            </button>
          </div>
        }
      >
        {!projects ? (
          <Empty>Cargando proyectos…</Empty>
        ) : list.length === 0 ? (
          <Empty>{onlyDirty ? 'Todo limpio.' : 'No se encontraron repositorios.'}</Empty>
        ) : (
          <ul className="scroll mt-1 min-h-0 flex-1 space-y-1.5 short:space-y-1">
            {list.map((p) => (
              <ProjectRow key={p.id} p={p} selected={p.id === selected} onSelect={() => setSelected(p.id === selected ? null : p.id)} />
            ))}
          </ul>
        )}
      </Card>

      <div className="flex min-h-0 flex-col gap-3">
        {selected ? (
          <Card title="Detalle" className="min-h-0 flex-1" right={<button className="btn min-h-[44px] text-sm" onClick={() => setSelected(null)}>Cerrar</button>}>
            <Detail id={selected} />
          </Card>
        ) : (
          <Card title="Contenedores Docker" className="min-h-0 flex-1">
            {!docker ? (
              <Empty>Cargando…</Empty>
            ) : !docker.available ? (
              <Empty>Docker no disponible: {docker.reason}</Empty>
            ) : docker.containers.length === 0 ? (
              <Empty>No hay contenedores.</Empty>
            ) : (
              <ul className="scroll min-h-0 space-y-1.5">
                {docker.containers.map((c) => (
                  <li key={c.id} className="rounded-lg bg-bg px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{c.name}</span>
                      <Chip tone={c.state === 'running' ? 'ok' : c.state === 'restarting' ? 'warn' : c.state === 'dead' ? 'bad' : 'muted'}>
                        {c.state}
                      </Chip>
                    </div>
                    <div className="truncate text-xs text-muted">
                      {c.image} · {c.status}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
