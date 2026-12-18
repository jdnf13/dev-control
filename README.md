# DEV CONTROL

Panel táctil de la LAN para una estación de trabajo Linux o macOS, pensado para la **Amazon Fire HD 8 (2020)** con el navegador **Silk** en horizontal. Cliente 100 % web: no hay que instalar ningún APK.

| Subsistema | Estado |
|---|---|
| **Dashboard** (sistema, workspace, productividad, estado del display) | MVP implementado y validado en el host. Falta validarlo en la tablet. |
| **Display Bridge** (Weylus / Deskreen) | Sin empezar, a propósito. Solo hay detección de estado e instrucciones. Ver [docs/display-bridge.md](docs/display-bridge.md). |

## Arquitectura en una imagen

```
Fire HD 8 (Silk) ──HTTPS + WSS──► devcontrol-backend  (192.168.20.98:7443, systemd --user, sin sockets Unix)
                                     │ HTTP + token (127.0.0.1:7444)
                                     ▼
                                  devcontrol-broker   (solo lectura: Docker GET /containers/json, systemctl show)
```

Hay más detalle en [docs/architecture.md](docs/architecture.md) y [docs/security.md](docs/security.md).

## Requisitos

- Node.js 22.18 o superior. Se ejecuta TypeScript directamente con *type stripping*, sin paso de compilación en el backend. Probado con Node 26.15.
- `git`, `openssl` y `systemd` (servicios de usuario). Docker es opcional.
- En macOS: Xcode Command Line Tools (`xcode-select --install`, trae `git`); `openssl` y `launchd` ya vienen con el sistema. Ver [Instalación en macOS](#instalación-en-macos).

## Instalación

Todos los pasos son sin root y solo escriben en el repo, `~/.config/devcontrol` y `~/.local/share/devcontrol`. La excepción es el paso 6 (instalar unidades de usuario).

```bash
cd ~/PersonalRepos/dev-control
npm install
npm run build                 # compila la SPA → apps/frontend/dist

npm run setup:config          # crea ~/.config/devcontrol/config.json (revísalo)
npm run setup:password        # contraseña (mín. 12 caracteres), hash scrypt
npm run setup:certs           # CA local + certificado del servidor para server.host
npm run setup:units           # genera build/systemd/*.service (NO las instala)
```

### Instalar el inicio automático (systemd `--user`)

```bash
cp build/systemd/devcontrol-*.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now devcontrol-broker devcontrol-backend
journalctl --user -u devcontrol-backend -f      # logs
```

- **Las unidades arrancan al iniciar sesión.** Para que arranquen con el equipo sin iniciar sesión hay que ejecutar `loginctl enable-linger $USER` (decisión tuya).
- **Si actualizas Node con nvm,** vuelve a ejecutar `npm run setup:units` y copia las unidades de nuevo, porque la ruta a `node` es absoluta.

### Firewall (recomendado, requiere sudo; no se aplica automáticamente)

ufw está inactivo en este equipo. Para limitar el puerto a la LAN:

```bash
sudo ufw allow from 192.168.20.0/24 to any port 7443 proto tcp
sudo ufw deny 7443/tcp
sudo ufw enable        # ¡ojo! revisa antes otras reglas que necesites (ssh, etc.)
```

## Instalación en macOS

Funciona en Macs con chip Apple o Intel. Los pasos de instalación son los mismos que en Linux (`npm install`, `build`, `setup:config`, `setup:password`, `setup:certs`). Estas son las diferencias:

- **`npm run setup:config`** usa `config/devcontrol.example.macos.json` y detecta la IP de la LAN, la interfaz (normalmente `en0`) y la red permitida. Revisa el resultado.
- **IP fija:** reserva en el router la IP del Mac, igual que en Linux. Si cambia, actualiza `server.host` y ejecuta `npm run setup:certs`.
- **`npm run setup:units`** genera agentes de launchd en `build/launchd/` (no los instala). Para instalarlos:

```bash
cp build/launchd/com.devcontrol.*.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.devcontrol.broker.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.devcontrol.backend.plist
```

| Acción | Comando |
|---|---|
| Ver estado | `launchctl print gui/$(id -u)/com.devcontrol.backend \| grep -E 'state\|pid'` |
| Reiniciar (p. ej. tras editar el config) | `launchctl kickstart -k gui/$(id -u)/com.devcontrol.broker && launchctl kickstart -k gui/$(id -u)/com.devcontrol.backend` |
| Detener y desinstalar | `launchctl bootout gui/$(id -u)/com.devcontrol.backend; launchctl bootout gui/$(id -u)/com.devcontrol.broker` |
| Logs | `tail -f ~/Library/Logs/devcontrol/backend.log` |

Los agentes arrancan al iniciar sesión en el Mac. Si actualizas Node, vuelve a ejecutar `setup:units` y repite la instalación.

**Permisos de macOS:** la primera vez, macOS puede preguntar si `node` puede aceptar conexiones entrantes (cortafuegos) o acceder a la red local. Hay que permitirlo, o la tablet no podrá conectarse. Si lo rechazaste, actívalo en *Ajustes del Sistema → Red → Cortafuegos → Opciones* y en *Privacidad y seguridad → Red local*.

**Diferencias con Linux:**

| Parte | En macOS |
|---|---|
| Servicios | `services.system` y `services.user` son *labels* de launchd (`com.openssh.sshd`, `com.devcontrol.backend`), no unidades `.service`. El broker los consulta con `launchctl print` |
| Docker | Busca el socket de Docker Desktop, OrbStack o Colima. Si usas otro, define `DOCKER_SOCK` |
| Discos | Muestra el volumen de datos (como `/`) y los discos externos en `/Volumes`, sin los volúmenes internos de APFS |
| Temperatura | En chips Apple no hay sensor accesible sin root: la tarjeta CPU muestra «sin sensor» |
| Display | Detecta Weylus y Deskreen en `/Applications` y con `ps`. Necesitan el permiso de Grabación de pantalla |
| Apagado | Lo pide a System Events. La primera vez macOS pide permiso de Automatización para `node` (hay que aceptarlo en el Mac). Si una app tiene cambios sin guardar, puede detener el apagado |
| Aislamiento | No hay equivalente al bloqueo de sockets Unix de systemd: el backend sí podría hablar con Docker si lo comprometieran. Ver [docs/security.md](docs/security.md) |

## Preparar la Fire HD 8

1. **Instalar la CA local.** Sin ella, Silk muestra un aviso y desactiva el modo offline.
   1. Abre en Silk `https://192.168.20.98:7443/ca.crt`. La primera vez tendrás que aceptar el aviso del certificado.
   2. Ve a *Ajustes → Seguridad y privacidad → Credenciales → Instalar desde almacenamiento*. El nombre exacto del menú puede variar según la versión de Fire OS. Elige `devcontrol-ca.crt` como «certificado de CA».
   3. Comprueba la huella SHA-256 que imprimió `npm run setup:certs`.
2. Abre `https://192.168.20.98:7443` e inicia sesión.
3. En la pestaña **Display → Esta tablet** comprueba lo siguiente:
   - El viewport y el DPR.
   - La versión de Chromium de Silk.
   - Que el **Service Worker** aparezca como `activo`, lo que confirma que la CA es de confianza.
4. Pulsa **Pantalla completa** para ganar el espacio de la barra de Silk.

> **IP fija:** el certificado y el bind usan `192.168.20.98`. Reserva esa IP en el DHCP del router. Si cambia, actualiza `server.host` y `allowedCidrs` en el config y ejecuta `npm run setup:certs`. La CA se reutiliza, así que la tablet no necesita reinstalarla.

## Uso

| Pestaña | Contenido |
|---|---|
| Sistema | CPU (total, por núcleo, historial de 2 min y temperatura), RAM y swap, discos, red, uptime y servicios de la allowlist. Botón **Apagar equipo**, que pide una confirmación (se cancela sola a los 8 s) |
| Workspace | Repos Git descubiertos bajo `projects.roots`: rama, ahead/behind, cambios y último commit. Al tocar uno se ven los ficheros cambiados. Contenedores Docker |
| Productividad | Reloj, pomodoro (25/50 de enfoque y 5/15 de descanso, con aviso sonoro), tareas y sesiones de hoy. Funciona sin conexión y sincroniza al volver |
| Display | Sesión gráfica del host, estado de Weylus y Deskreen, y diagnóstico de la tablet. Cada card tiene **Copiar**. **Enviar al host** guarda toda la vista en `~/.local/share/devcontrol/reports/display-latest.txt` (y una copia con fecha; se conservan las últimas 20) |

### Pantallas y dispositivos

| Pantalla | Comportamiento |
|---|---|
| Alto de 520 px o menos (Silk con barras, móviles en horizontal) | **Modo compacto**: menos relleno y cifras más pequeñas. Sistema pasa a 4 columnas y en Productividad se oculta la card Reloj (la hora ya está en la cabecera) |
| Ancho menor de 768 px (móviles en vertical) | Una sola columna con scroll y las pestañas en una rejilla de 4 |
| Si algo no cabe | Se desplaza (scroll en la columna o en la página), nunca se recorta ni se solapa |

Se puede abrir en varios navegadores y dispositivos a la vez: cada cliente tiene su propia sesión y suscripción.

## Configuración (`~/.config/devcontrol/config.json`)

| Clave | Significado |
|---|---|
| `server.host` | IPv4 de la LAN donde escuchar. **Nunca** `0.0.0.0` ni `::`: el equipo tiene IPv6 global |
| `server.allowedCidrs` | Clientes permitidos. Puedes restringirlo a la IP de la tablet, por ejemplo `["192.168.20.57/32"]` |
| `projects.roots` / `maxDepth` / `include` / `excludeDirs` | Descubrimiento de repos. Se ignoran los directorios ocultos y los enlaces simbólicos |
| `services.system` / `services.user` | Allowlist de unidades. El broker la valida por su cuenta |
| `network.iface` | Interfaz que se muestra en el panel de red |
| `power.shutdown` | `false` desactiva el botón de apagado en el broker. Si no aparece, está activado |

Después de editar el config, reinicia los servicios: `systemctl --user restart devcontrol-broker devcontrol-backend`.

## Desarrollo

```bash
npm run typecheck                         # TS en los tres paquetes
npm test -w @devcontrol/backend           # tests unitarios (node:test)
npm run dev:frontend                      # Vite con proxy al backend HTTPS
DEVCONTROL_CONFIG_DIR=/tmp/dc/config DEVCONTROL_DATA_DIR=/tmp/dc/data npm start   # entorno aislado
```

## Estructura

```
apps/backend    Express 5 + Socket.IO + systeminformation (API /api/v1, WebSocket)
apps/broker     proxy local de solo lectura (sin dependencias)
apps/frontend   React 19 + Vite + Tailwind 3.4 (salida ES2019 / Chrome 80)
packages/shared contratos de API y eventos (solo tipos)
config/         ejemplo de configuración
scripts/        setup: config, contraseña, certificados, unidades systemd
docs/           arquitectura, seguridad, Display Bridge, validación
```

## Dependencias en tiempo de ejecución y por qué

| Paquete | Motivo |
|---|---|
| express | API REST y ficheros estáticos |
| socket.io / socket.io-client | Tiempo real con reconexión y backoff incluidos |
| systeminformation | Métricas sin módulos nativos |
| react / react-dom | UI |

Lo que no se usa: ORM, base de datos, librerías de gráficas, router, helmet, bcrypt ni dockerode. Se cubre con `node:crypto`, `node:http`, SVG propio y cabeceras escritas a mano. Las dependencias de build son vite, tailwindcss y typescript.

## Validación

Los resultados medidos en el host y la checklist pendiente en la tablet están en [docs/validation.md](docs/validation.md).
