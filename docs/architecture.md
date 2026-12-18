# Arquitectura

## Componentes

```
┌──────────────── Fire HD 8 · Silk ────────────────┐
│ SPA React (≈90 KB gzip)                          │
│  store (useSyncExternalStore) ◄── localStorage   │
│  connection: Socket.IO (WS) + REST /api/v1       │
│  productivity: local-first, cola de sincronía    │
│  sw.js: carcasa offline (requiere CA de confianza)│
└───────────────┬──────────────────────────────────┘
                │ HTTPS/WSS · cookie de sesión · LAN
┌───────────────▼──────── devcontrol-backend ──────┐   systemd --user
│ lanGuard → headers → auth → routes (/api/v1)     │   RestrictAddressFamilies=
│ Socket.IO (allowRequest: IP + Origin + sesión)   │     AF_INET AF_INET6 AF_NETLINK
│ Hub: sondeo por tema SOLO con suscriptores       │   ProtectSystem=strict
│  metrics  (systeminformation, 2 s; temp 5 s;     │
│            discos 30 s)                          │
│  projects (git status/log vía execFile, 30 s)    │
│  display  (/proc + connect TCP, 10 s)            │
│  services/docker ──────────────┐ (30 s / 15 s)   │
│ ProductivityStore (JSON atómico)│                │
└─────────────────────────────────┼────────────────┘
                                  │ HTTP 127.0.0.1:7444 + Bearer token + Host fijo
┌─────────────────────────────────▼─ devcontrol-broker ─┐
│ GET /v1/docker   → docker.sock GET /containers/json  │
│ GET /v1/services → systemctl [--user] show <allowlist>│
└───────────────────────────────────────────────────────┘
```

## Modelo de comunicación

- **REST** (`/api/v1`) se usa para el estado inicial (`/snapshot`), los detalles, las acciones de productividad y el «re-escanear».
- **WebSocket** (Socket.IO) sirve para los eventos `<tema>:update` con `{seq, ts, data}`. El único mensaje que envía el cliente es `subscribe(topics[])`.
- **Suscripción por pestaña:** el cliente solo se suscribe a los temas de la pestaña visible, más `metrics`, que alimenta la cabecera. El backend deja de sondear un tema cuando su sala queda vacía. Sin tablet conectada, la CPU usada es 0 %.
- **Reconexión:** Socket.IO aplica un backoff de 1 s a 10 s con jitter. En cada `connect` el cliente pide `/snapshot` y sincroniza la productividad. Al volver a primer plano (`visibilitychange`) fuerza una reconexión, porque Silk congela las pestañas en segundo plano.
- **Sin conexión:**
  - Se mantiene el último estado y se guarda en localStorage.
  - Aparece el aviso «Sin conexión desde…».
  - El reloj y el pomodoro van en el cliente.
  - Las tareas usan una fusión «gana el más reciente» (LWW) por id con marcas de borrado.
  - Las sesiones se envían con POST idempotente por id.
  - Con la CA instalada, el Service Worker permite **recargar** la página sin backend.

## Contratos

Están en `packages/shared/src/index.ts` y los usan tanto el backend como el frontend.

```
GET  /api/v1/health                      (sin auth)
POST /api/v1/auth/login  {password}      204 + cookie | 400 | 401 | 403 | 429
POST /api/v1/auth/logout                 204
GET  /api/v1/auth/me                     {authenticated, expiresAt}
GET  /api/v1/snapshot                    Snapshot
GET  /api/v1/system/metrics              SystemMetrics
GET  /api/v1/system/services             ServiceStatus[]
GET  /api/v1/projects                    ProjectStatus[]
POST /api/v1/projects/rescan             ProjectStatus[]
GET  /api/v1/projects/:id                ProjectDetail   (id = 12 hex, nunca una ruta)
GET  /api/v1/docker/containers           DockerStatus
GET  /api/v1/display/status              DisplayStatus
POST /api/v1/display/report  {text}      DisplayReportResult (.txt en reports/, máx. 16 000 caracteres)
GET  /api/v1/productivity/tasks          Task[]
PUT  /api/v1/productivity/tasks  Task[]  Task[] fusionadas
POST /api/v1/productivity/sessions       WorkSession (idempotente)
GET  /api/v1/productivity/sessions?from&to
GET  /ca.crt                             CA pública para instalar en la tablet
Errores: {"error":{"code","message"}}
```

## Persistencia

| Fichero | Contenido |
|---|---|
| `~/.config/devcontrol/config.json` | Configuración |
| `~/.config/devcontrol/auth.json` | Hash scrypt (0600) |
| `~/.config/devcontrol/broker.token` | Token del broker (0600, lo crea el broker) |
| `~/.config/devcontrol/tls/` | CA y certificado del servidor (0600) |
| `~/.local/share/devcontrol/sessions.json` | SHA-256 de las sesiones activas |
| `~/.local/share/devcontrol/productivity.json` | Tareas y sesiones de trabajo |
| `~/.local/share/devcontrol/reports/` | Informes de la pestaña Display (0600, últimos 20 y `display-latest.txt`) |

## Decisiones

- **TypeScript sin compilar en el backend:** Node 26 elimina los tipos al cargar. El código evita la sintaxis no borrable (`erasableSyntaxOnly`).
- **Tailwind 3.4, no 4:** la v4 necesita Chrome 111 o superior y la versión de Silk no está verificada. La salida es ES2019 / Chrome 80.
- **Sin `@vitejs/plugin-react`:** Vite transforma JSX solo; no hace falta Fast Refresh.
- **Broker separado:** ver [security.md](security.md).
