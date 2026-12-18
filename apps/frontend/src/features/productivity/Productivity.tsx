import { useState, type FormEvent } from 'react';
import {
  addTask,
  clearDone,
  deleteTask,
  pomoLabel,
  pomoPause,
  pomoReset,
  pomoStart,
  toggleTask,
  useProductivity,
} from '../../store/productivity';
import { Card, Chip, Empty, useNow } from '../../ui/components';
import { hhmm, mmss } from '../../ui/format';

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function Clock() {
  const now = useNow(1000);
  const d = new Date(now);
  return (
    <Card title="Reloj" className="shrink-0 short:hidden">
      <div className="text-6xl font-bold tabular-nums">
        {hhmm(now)}
        <span className="text-3xl text-muted">:{String(d.getSeconds()).padStart(2, '0')}</span>
      </div>
      <div className="mt-1 text-muted">
        {WEEKDAYS[d.getDay()]}, {d.getDate()} de {MONTHS[d.getMonth()]}
      </div>
    </Card>
  );
}

function Pomodoro() {
  const p = useProductivity((s) => s.pomodoro);
  const now = useNow(p.endsAt ? 1000 : 60_000);
  const running = p.endsAt !== null;
  const remaining = running ? p.endsAt! - now : (p.remainingMs ?? p.durationMs);
  const isFocus = p.mode === 'focus';

  return (
    <Card title="Pomodoro" className="shrink-0" right={<Chip tone={isFocus ? 'accent' : 'ok'}>{isFocus ? 'Enfoque' : 'Descanso'}</Chip>}>
      {p.finishedAt && !running && (
        <div className="mb-2 rounded-lg bg-ok/15 px-3 py-2 text-sm text-ok">
          Bloque terminado a las {hhmm(p.finishedAt)}. Siguiente: {isFocus ? 'enfoque' : 'descanso'}.
        </div>
      )}
      <div className={`text-center text-7xl font-bold tabular-nums short:text-5xl ${running ? '' : 'text-muted'}`}>{mmss(remaining)}</div>
      <input
        value={p.label}
        onChange={(e) => pomoLabel(e.target.value)}
        placeholder="¿En qué trabajas? (opcional)"
        className="mt-3 h-12 w-full rounded-xl border border-line bg-bg px-3 outline-none focus:border-accent short:mt-2 short:h-11"
      />
      <div className="mt-3 grid grid-cols-2 gap-2 short:mt-2">
        {running ? (
          <button className="btn" onClick={pomoPause}>
            Pausa
          </button>
        ) : (
          <button className="btn btn-primary" onClick={pomoStart}>
            {p.remainingMs !== null ? 'Reanudar' : 'Iniciar'}
          </button>
        )}
        <button className="btn" onClick={() => pomoReset()}>
          Reiniciar
        </button>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-2 short:mt-1.5">
        <button className="btn text-sm" onClick={() => pomoReset('focus', 25)}>25</button>
        <button className="btn text-sm" onClick={() => pomoReset('focus', 50)}>50</button>
        <button className="btn text-sm" onClick={() => pomoReset('break', 5)}>☕ 5</button>
        <button className="btn text-sm" onClick={() => pomoReset('break', 15)}>☕ 15</button>
      </div>
    </Card>
  );
}

function Sessions() {
  const sessions = useProductivity((s) => s.sessionsToday);
  const pending = useProductivity((s) => s.pendingSessions.length);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const today = sessions.filter((s) => s.start >= start.getTime());
  const focus = today.filter((s) => s.kind !== 'break');
  const minutes = Math.round(focus.reduce((a, s) => a + (s.end - s.start), 0) / 60_000);

  return (
    <Card title="Sesiones de hoy" className="min-h-0" right={pending > 0 ? <Chip tone="warn">{pending} sin sincronizar</Chip> : undefined}>
      <div className="flex gap-6">
        <div>
          <div className="text-3xl font-bold tabular-nums">{focus.length}</div>
          <div className="text-xs text-muted">bloques</div>
        </div>
        <div>
          <div className="text-3xl font-bold tabular-nums">
            {Math.floor(minutes / 60)}h {minutes % 60}m
          </div>
          <div className="text-xs text-muted">de enfoque</div>
        </div>
      </div>
      <ul className="scroll mt-2 min-h-0 space-y-1 text-sm">
        {today
          .slice()
          .reverse()
          .map((s) => (
            <li key={s.id} className="flex justify-between gap-2">
              <span className="truncate">{s.kind === 'break' ? '☕ descanso' : (s.label ?? 'enfoque')}</span>
              <span className="shrink-0 tabular-nums text-muted">
                {hhmm(s.start)}–{hhmm(s.end)}
              </span>
            </li>
          ))}
      </ul>
    </Card>
  );
}

function Tasks() {
  const tasks = useProductivity((s) => s.tasks);
  const dirty = useProductivity((s) => s.tasksDirty);
  const [title, setTitle] = useState('');
  const visible = tasks.filter((t) => !t.deleted).sort((a, b) => Number(a.done) - Number(b.done));

  function submit(e: FormEvent) {
    e.preventDefault();
    addTask(title);
    setTitle('');
  }

  return (
    <Card
      title="Tareas"
      className="min-h-0"
      right={
        <div className="flex items-center gap-2">
          {dirty && <Chip tone="warn">pendiente de sincronizar</Chip>}
          <button className="btn min-h-[44px] text-sm" onClick={clearDone}>
            Limpiar hechas
          </button>
        </div>
      }
    >
      <form onSubmit={submit} className="mb-2 flex gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder="Nueva tarea"
          className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 outline-none focus:border-accent short:h-11"
        />
        <button type="submit" className="btn btn-primary" disabled={!title.trim()}>
          Añadir
        </button>
      </form>
      {visible.length === 0 ? (
        <Empty>Sin tareas.</Empty>
      ) : (
        <ul className="scroll min-h-0 flex-1 space-y-1.5">
          {visible.map((t) => (
            <li key={t.id} className="flex items-center gap-2 rounded-lg bg-bg">
              <button
                onClick={() => toggleTask(t.id)}
                className="flex min-h-[52px] flex-1 items-center gap-3 px-3 text-left short:min-h-[44px]"
                aria-pressed={t.done}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-2 ${
                    t.done ? 'border-ok bg-ok/20 text-ok' : 'border-muted'
                  }`}
                >
                  {t.done ? '✓' : ''}
                </span>
                <span className={t.done ? 'text-muted line-through' : ''}>{t.title}</span>
              </button>
              <button className="min-h-[52px] px-4 text-muted active:text-bad short:min-h-[44px]" onClick={() => deleteTask(t.id)} aria-label="Borrar">
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function Productivity() {
  return (
    <div className="grid grid-cols-1 gap-3 md:h-full md:min-h-0 md:grid-cols-[2fr_3fr] short:gap-2">
      <div className="flex min-h-0 flex-col gap-3 md:overflow-y-auto short:gap-2">
        <Clock />
        <Pomodoro />
      </div>
      <div className="flex min-h-0 flex-col gap-3 md:grid md:grid-rows-[3fr_2fr] short:gap-2">
        <Tasks />
        <Sessions />
      </div>
    </div>
  );
}
