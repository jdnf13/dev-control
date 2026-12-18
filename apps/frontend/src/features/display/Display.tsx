import { useEffect, useState } from 'react';
import type { BridgeStatus, DisplayReportResult, DisplayStatus } from '@devcontrol/shared';
import { api, ApiFailure } from '../../api/client';
import { useStore } from '../../store/store';
import { Card, Chip, CopyButton, Empty, type Tone } from '../../ui/components';
import { hhmm } from '../../ui/format';

// Cada card muestra y copia el mismo contenido, y el informe completo es la unión
// de esos mismos textos: se definen una sola vez.

const WAYLAND_NOTE =
  'En Wayland la captura pasa por el portal de GNOME (PipeWire): se puede duplicar la pantalla o una ventana, pero no extender el escritorio a la tablet.';

const MAC_NOTE =
  'En macOS, Weylus y Deskreen necesitan el permiso de Grabación de pantalla (Ajustes del Sistema → Privacidad y seguridad). Duplican la pantalla; para extender el escritorio hace falta una pantalla virtual.';

const sessionLabel = (t: DisplayStatus['sessionType']) => (t === 'quartz' ? 'macOS (Quartz)' : t);

function bridgeState(b: BridgeStatus): { label: string; tone: Tone } {
  if (b.listening) return { label: 'escuchando', tone: 'ok' };
  if (b.running) return { label: 'en ejecución', tone: 'warn' };
  if (b.installed) return { label: 'detenido', tone: 'muted' };
  return { label: 'no instalado', tone: 'muted' };
}

const yesNo = (v: boolean) => (v ? 'sí' : 'no');

const weylusHint = (d: DisplayStatus) =>
  d.weylus.installed
    ? d.sessionType === 'quartz'
      ? 'Arranca Weylus en el host, dale permiso de Grabación de pantalla si lo pide y pulsa el botón de arriba.'
      : 'Arranca Weylus en el host, acepta el diálogo de captura de GNOME y pulsa el botón de arriba.'
    : 'No instalado. El Display Bridge se evaluará cuando el dashboard esté validado en la tablet.';
const deskreenHint = (d: DisplayStatus) =>
  d.deskreen.installed ? 'Inicia Deskreen y abre la URL que muestra junto al código.' : 'No instalado.';

function bridgeText(name: string, b: BridgeStatus, hint: string): string {
  return [
    name,
    `Estado: ${bridgeState(b).label}`,
    `Instalado: ${yesNo(b.installed)}`,
    `En ejecución: ${yesNo(b.running)}`,
    `Escuchando: ${yesNo(b.listening)}`,
    `URL: ${b.url ?? '–'}`,
    hint,
  ].join('\n');
}

function sessionText(d: DisplayStatus): string {
  return [
    'Sesión gráfica del host',
    `Tipo: ${sessionLabel(d.sessionType)}`,
    `Escritorio: ${d.desktop ?? '–'}`,
    `IP del host: ${d.hostIp}`,
    ...(d.sessionType === 'wayland' ? [WAYLAND_NOTE] : d.sessionType === 'quartz' ? [MAC_NOTE] : []),
  ].join('\n');
}

type Rows = [string, string][];
const tabletText = (rows: Rows) => ['Esta tablet', ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n');

/** Datos del navegador de la tablet (para la validación en Silk). */
function useClientRows(): Rows {
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [sw, setSw] = useState('comprobando…');
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    if (!('serviceWorker' in navigator)) setSw('no soportado');
    else if (!window.isSecureContext) setSw('contexto no seguro');
    else
      navigator.serviceWorker
        .getRegistration()
        .then((r) => setSw(r?.active ? 'activo (modo offline disponible)' : 'no registrado (¿CA no instalada?)'))
        .catch(() => setSw('error'));
    return () => window.removeEventListener('resize', on);
  }, []);
  const chrome = /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1];
  const silk = /Silk\/([\d.]+)/.exec(navigator.userAgent)?.[1];
  return [
    [
      'Viewport',
      `${vp.w}×${vp.h} CSS px · DPR ${Math.round(window.devicePixelRatio * 100) / 100} · ${vp.w > vp.h ? 'horizontal' : 'vertical'}`,
    ],
    ['Navegador', `${silk ? `Silk ${silk}` : 'no Silk'} · Chromium ${chrome ?? '?'}`],
    ['HTTPS', window.isSecureContext ? 'contexto seguro' : 'no seguro'],
    ['Service Worker', sw],
    ['User-Agent', navigator.userAgent],
  ];
}

function BridgeCard(props: { name: string; b: BridgeStatus; hint: string }) {
  const { b } = props;
  const st = bridgeState(b);
  return (
    <Card
      title={props.name}
      className="shrink-0"
      right={
        <div className="flex items-center gap-2">
          <Chip tone={st.tone}>{st.label}</Chip>
          <CopyButton getText={() => bridgeText(props.name, b, props.hint)} />
        </div>
      }
    >
      {b.url && (
        <a href={b.url} target="_blank" rel="noreferrer" className="btn btn-primary mb-2 w-full">
          Abrir {b.url}
        </a>
      )}
      <div className="text-sm text-muted">{props.hint}</div>
    </Card>
  );
}

function ClientCard(props: { rows: Rows }) {
  const fullscreen = () => {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el.requestFullscreen) void el.requestFullscreen();
    else el.webkitRequestFullscreen?.();
  };
  return (
    <Card
      title="Esta tablet"
      className="shrink-0"
      right={
        <div className="flex items-center gap-2">
          <CopyButton getText={() => tabletText(props.rows)} />
          <button className="btn min-h-[44px] text-sm" onClick={fullscreen}>
            Pantalla completa
          </button>
        </div>
      }
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {props.rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className={k === 'User-Agent' ? 'break-all text-xs text-muted' : 'tabular-nums'}>{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Envía toda la vista al host, que la guarda como .txt en ~/.local/share/devcontrol/reports/. */
function SendReport(props: { getText: () => string }) {
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'error'; msg?: string }>({ kind: 'idle' });
  async function send() {
    setState({ kind: 'busy' });
    try {
      const r = await api<DisplayReportResult>('/display/report', { method: 'POST', body: { text: props.getText() } });
      setState({ kind: 'ok', msg: `Guardado ${r.file} a las ${hhmm(Date.now())}` });
    } catch (e) {
      setState({ kind: 'error', msg: e instanceof ApiFailure ? e.message : 'Error al enviar' });
    }
  }
  return (
    <div className="card flex shrink-0 items-center justify-between gap-3 py-2 short:py-1">
      <span className={`text-sm ${state.kind === 'ok' ? 'text-ok' : state.kind === 'error' ? 'text-bad' : 'text-muted'}`}>
        {state.msg ?? 'Envía toda la información de esta vista al host como archivo .txt.'}
      </span>
      <button className="btn btn-primary shrink-0 text-sm" onClick={send} disabled={state.kind === 'busy'}>
        {state.kind === 'busy' ? 'Enviando…' : 'Enviar al host'}
      </button>
    </div>
  );
}

export function Display() {
  const d = useStore((s) => s.display);
  const rows = useClientRows();

  const fullReport = () =>
    [
      d ? sessionText(d) : 'Sesión gráfica del host\n(sin datos del host todavía)',
      ...(d
        ? [bridgeText('Weylus', d.weylus, weylusHint(d)), bridgeText('Deskreen (alternativa)', d.deskreen, deskreenHint(d))]
        : []),
      tabletText(rows),
    ].join('\n\n');

  return (
    <div className="flex min-h-0 flex-col gap-3 md:h-full short:gap-2">
      <SendReport getText={fullReport} />
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 short:gap-2">
        <div className="flex min-h-0 flex-col gap-3 md:overflow-y-auto short:gap-2">
          {!d ? (
            <Empty>Cargando estado de Display…</Empty>
          ) : (
            <>
              <Card title="Sesión gráfica del host" className="shrink-0" right={<CopyButton getText={() => sessionText(d)} />}>
                <div className="flex flex-wrap gap-2">
                  <Chip tone={d.sessionType === 'wayland' ? 'accent' : 'muted'}>{sessionLabel(d.sessionType)}</Chip>
                  {d.desktop && <Chip tone="muted">{d.desktop}</Chip>}
                  <Chip tone="muted">{d.hostIp}</Chip>
                </div>
                {d.sessionType === 'wayland' && <p className="mt-2 text-sm text-muted">{WAYLAND_NOTE}</p>}
                {d.sessionType === 'quartz' && <p className="mt-2 text-sm text-muted">{MAC_NOTE}</p>}
              </Card>
              <BridgeCard name="Weylus" b={d.weylus} hint={weylusHint(d)} />
              <BridgeCard name="Deskreen (alternativa)" b={d.deskreen} hint={deskreenHint(d)} />
            </>
          )}
        </div>
        <div className="min-h-0 md:overflow-y-auto">
          <ClientCard rows={rows} />
        </div>
      </div>
    </div>
  );
}
