# Seguridad

## Modelo de amenazas

- **Activo:** el equipo Linux. El usuario `david` pertenece a los grupos `sudo` y `docker`, y `docker` equivale a root.
- **Exposición:** solo la LAN Wi-Fi 192.168.20.0/24. El equipo tiene **IPv6 global** y **ufw está inactivo**.
- **Clientes legítimos:** una tablet.

## Controles

| Control | Implementación |
|---|---|
| Sin ejecución arbitraria | La única ejecución es `git` en el backend y `systemctl show` en el broker. Ambas usan `execFile` sin shell, con argumentos fijos y timeout. El cliente envía ids, nunca rutas ni comandos |
| Sin root | Servicios `systemd --user` con `NoNewPrivileges` y `ProtectSystem=strict` |
| Aislamiento de Docker | Se detalla en la sección siguiente |
| Red | Bind a una IPv4 concreta, que la configuración valida (rechaza `0.0.0.0` y `::`). `lanGuard` corta las conexiones de IPs fuera de `allowedCidrs`. Socket.IO usa el mismo filtro en `allowRequest` |
| TLS | CA local P-256 y certificado de servidor de 397 días con SAN=IP. TLS 1.2 como mínimo |
| Autenticación | Contraseña de al menos 12 caracteres con scrypt (N=2^15). Sesión opaca de 256 bits, guardada en disco como SHA-256. Cookie `HttpOnly; Secure; SameSite=Strict`, 7 días. Máximo 20 sesiones |
| Fuerza bruta | 5 fallos cada 15 minutos por IP, después 429 con `Retry-After` |
| CSRF | `SameSite=Strict`, y además se exige `Origin` igual a `https://<host>` en todo lo que no sea GET y en el WebSocket |
| Cabeceras | CSP estricta (`'self'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, COOP/CORP y Permissions-Policy |
| Límites | JSON de 64 KB como máximo, mensajes WS de 4 KB, 300 tareas y 5000 sesiones, respuesta de Docker de 2 MB |
| Broker | Escucha solo en 127.0.0.1. Token Bearer comparado en tiempo constante. `Host` fijo contra DNS rebinding. Solo GET y dos rutas |

## Por qué un broker y no solo «GET a docker.sock»

Durante la auditoría se comprobó lo siguiente:

- `InaccessiblePaths=/run/docker.sock` en una unidad de usuario **no impide** el acceso, porque el proceso conserva el grupo `docker`.
- `RestrictAddressFamilies` (seccomp) **sí lo impide**: sin `AF_UNIX`, el backend no puede abrir el socket de Docker ni el bus de systemd.

Por eso el proceso expuesto a la red se ejecuta sin sockets Unix. Si alguien lograra ejecutar código en él, no podría:

- usar Docker (y por tanto escalar a root),
- lanzar unidades con `systemd-run --user`,
- leer más que las dos consultas fijas del broker.

### Apagado del equipo

Es la única acción que modifica el sistema y sigue el mismo camino que las consultas: el backend no puede apagar por sí mismo, solo pedírselo al broker con `POST /v1/power/shutdown`, la única ruta que acepta POST.

- El backend exige sesión válida, el mismo origen y el cuerpo `{"confirm":"shutdown"}`, y registra la IP que lo pidió (`WARN apagado solicitado`).
- El broker comprueba `power.shutdown` en su propia lectura del config. Así, un backend comprometido no puede saltarse la desactivación.
- En Linux usa `systemctl poweroff` sin root. polkit lo permite porque el usuario tiene una sesión activa. Antes, el broker pregunta a logind (`CanPowerOff`) y, si la respuesta no es `yes` (por ejemplo, sin sesión gráfica o con otros usuarios conectados), no apaga y lo explica.
- Riesgo: cualquiera con la contraseña del panel, o con la tablet ya autenticada, puede apagar el equipo. Si no lo necesitas, pon `power.shutdown: false`.

### macOS

En macOS los servicios corren como agentes de launchd y no existe un equivalente a `RestrictAddressFamilies`. El backend sigue hablando con Docker y launchd solo a través del broker, pero eso es una convención del código, no una barrera del sistema: si alguien ejecutara código en el backend, podría abrir el socket de Docker directamente. Para reducir el riesgo, limita `allowedCidrs` a la IP de la tablet y no expongas el puerto fuera de la LAN.

### Riesgo residual

- El broker y el backend corren con el mismo UID. Un atacante con ejecución de código en el backend podría escribir en `$HOME`, porque `ProtectSystem=strict` solo deja escribible `~/.local/share/devcontrol`. Por la misma vía podría leer el token del broker y los ficheros del usuario, ya que `$HOME` es legible.
- Mitigación completa: ejecutar el backend con un usuario de sistema dedicado. Requiere root, así que queda como decisión tuya.
- Sin firewall, otro equipo de la LAN puede **conectar** al puerto, aunque `lanGuard` solo deje pasar la subred y luego haga falta la contraseña. Para restringir a la tablet, usa `allowedCidrs: ["<IP-tablet>/32"]` y la regla de ufw del README.

## Operaciones sensibles

| Acción | Comando |
|---|---|
| Rotar la contraseña | `npm run setup:password` y reiniciar el backend |
| Cerrar todas las sesiones | borrar `~/.local/share/devcontrol/sessions.json` y reiniciar |
| Rotar el token del broker | borrar `~/.config/devcontrol/broker.token` y reiniciar broker y backend |
| Revocar la CA | borrar `~/.config/devcontrol/tls/ca.*`, ejecutar `npm run setup:certs` y reinstalar la CA en la tablet |
