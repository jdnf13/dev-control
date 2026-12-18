import { useEffect, useState, type ReactNode } from 'react';
import { pctColor } from './format';

export function Card(props: { title: string; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`card flex min-h-0 flex-col ${props.className ?? ''}`}>
      <div className="flex items-center justify-between">
        <h2 className="card-title">{props.title}</h2>
        {props.right}
      </div>
      {props.children}
    </section>
  );
}

export function Meter(props: { pct: number; className?: string }) {
  const p = Math.min(100, Math.max(0, props.pct));
  return (
    <div className={`h-3 w-full overflow-hidden rounded bg-line ${props.className ?? ''}`}>
      <div className={`h-full ${pctColor(p)}`} style={{ width: `${p}%` }} />
    </div>
  );
}

/** Sparkline SVG propio (sin librería de gráficas). Valores 0-100. Alto por CSS (h-12 / compacto h-7). */
export function Sparkline(props: { values: number[] }) {
  const h = 48;
  const w = 300;
  const n = props.values.length;
  if (n < 2) return <div className="h-12 short:h-7" />;
  const step = w / 59;
  const x0 = w - (n - 1) * step;
  const pts = props.values.map((v, i) => `${(x0 + i * step).toFixed(1)},${(h - (v / 100) * (h - 2) - 1).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-12 w-full short:h-7" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="#58a6ff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'accent';
const TONES: Record<Tone, string> = {
  ok: 'bg-ok/15 text-ok',
  warn: 'bg-warn/15 text-warn',
  bad: 'bg-bad/15 text-bad',
  muted: 'bg-line text-muted',
  accent: 'bg-accent/15 text-accent',
};
export function Chip(props: { tone: Tone; children: ReactNode }) {
  return <span className={`chip ${TONES[props.tone]}`}>{props.children}</span>;
}

/** Re-render periódico solo del componente que lo usa (reloj, cuenta atrás). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Copia texto al portapapeles. La API moderna exige contexto seguro y puede no estar en Silk:
 *  si falla, se usa el método clásico (textarea temporal + execCommand). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* se intenta el método clásico */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

/** Botón táctil "Copiar" con confirmación breve. El texto se calcula al pulsar (valores actuales). */
export function CopyButton(props: { getText: () => string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'error'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <button
      className={`btn min-h-[44px] text-sm ${state === 'ok' ? 'border-ok text-ok' : state === 'error' ? 'border-bad text-bad' : ''}`}
      onClick={async () => setState((await copyText(props.getText())) ? 'ok' : 'error')}
      aria-label="Copiar contenido"
    >
      {state === 'ok' ? 'Copiado ✓' : state === 'error' ? 'No se pudo' : 'Copiar'}
    </button>
  );
}

export function Empty(props: { children: ReactNode }) {
  return <p className="py-4 text-center text-sm text-muted">{props.children}</p>;
}
