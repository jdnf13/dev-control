# Validación

## Medido en el host (18 de diciembre de 2026, entorno aislado, unidades transitorias con el mismo sandbox)

| Prueba | Resultado |
|---|---|
| Typecheck (backend, broker, frontend) | OK |
| Tests unitarios (`node --test`) | 4/4 OK: porcelain v2, LAN guard, cookies, origen |
| Bundle | JS 291 KB (**90 KB gzip**) y CSS 11 KB (3 KB gzip). Salida ES2019 sin `?.` ni `??` |
| Login correcto / incorrecto / Origin ajeno | 204 / 401 / 403 |
| API sin sesión | 401 |
| Rate limit | 429 en el 6.º intento fallido |
| CSRF (PUT con Origin ajeno) | 403 |
| Id de proyecto con traversal / ruta `../../etc/passwd` | 400 / 404 |
| Bind | Solo `192.168.20.98:7443`. 127.0.0.1 e IPv6 global no responden |
| Broker: sin token / POST / Host ajeno / otra ruta | 401 / 405 / 421 / 404 |
| Sandbox del backend | `Seccomp: 2`, `NoNewPrivs: 1`. Sin acceso a docker.sock ni al bus de systemd (verificado con `systemd-run`) |
| WebSocket sin cookie / cookie inválida / Origin ajeno | rechazado |
| WebSocket con suscripción a `metrics` | 1 evento cada 2 s. Al desuscribirse no llegan más eventos |
| Snapshot (en frío, 20 repos) | 0,83 s |
| Fusión de tareas (LWW) / POST de sesión repetido | Correcto: la versión antigua no gana / sin duplicados |
| Reconexión (parar y arrancar el backend con la página abierta) | Aviso «sin conexión» inmediato y **reconexión en 2,0 s** |
| Tarea creada sin conexión | Queda en cola y se sincroniza al reconectar |
| Memoria (RSS) | Backend unos 105 MB, broker unos 76 MB (límites de systemd: 256 / 160 MB) |
| CPU sin clientes | 0 ticks en 10 s: el sondeo se detiene |
| Maquetación (Chrome headless, UA de Silk emulado) | 962×601 con DPR 1,33 y 1280×800 con DPR 1: sin scroll de página en ninguna pestaña |
| Modo compacto y responsive (comprobación automática de cards recortadas o solapadas en las 4 pestañas) | 961×415 (Silk real con barras), 961×601, 1024×600, 1280×800 y 844×390: sin recortes ni solapes y sin scroll de página. 390×844 (móvil vertical): una columna con scroll, sin recortes ni solapes |

## Pendiente en la Fire HD 8 (checklist)

- [x] Instalar la CA y que el Service Worker aparezca como «activo» en Display → Esta tablet.
- [x] Versión real: Silk 138.21.1 / Chromium 138. Viewport 961×415 con barras, DPR 1,33. CA instalada y Service Worker activo (informe del 18 de diciembre de 2026).
- [ ] Recorrer las 4 pestañas en horizontal: sin cortes de texto ni scroll de página, y botones cómodos.
- [ ] Pantalla completa.
- [ ] Reconexión: apagar el Wi-Fi de la tablet 30 s y encenderlo. Bloquear la pantalla 5 minutos y desbloquear.
- [ ] Recargar la página con el backend parado (requiere SW activo).
- [ ] Pomodoro de 1 minuto: suena el aviso y la sesión aparece en «Sesiones de hoy».
- [ ] Memoria de Silk durante 1 h con la pestaña Sistema abierta (Ajustes → Aplicaciones → Silk).
- [ ] Latencia percibida de las métricas (≤ 2 s).
- [ ] Inicio automático: reiniciar el host, iniciar sesión y comprobar que la tablet reconecta sola.
