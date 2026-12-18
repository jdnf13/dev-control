# Display Bridge: evaluación previa

> **Estado:** sin implementar, a propósito. Según el plan, se empieza cuando el dashboard esté validado en la Fire HD 8. Hoy el dashboard solo **detecta** Weylus y Deskreen (binario, proceso y puerto) y muestra instrucciones. No arranca ni configura nada.

## Entorno auditado (18 de diciembre de 2026)

| Aspecto | Valor | Consecuencia |
|---|---|---|
| Sesión | GNOME Shell 50.1, **Wayland**. **No hay sesión X11 instalada** | Captura solo mediante xdg-desktop-portal ScreenCast y PipeWire |
| Portales | xdg-desktop-portal 1.21 con backends gnome, gtk y kde. `gstreamer1.0-pipewire` instalado | La captura de escritorio o ventana es posible con un diálogo de permiso |
| GPU | Intel HD 4000 (Ivy Bridge), i915 y Mesa 26.2 | **No hay ningún driver VA-API instalado.** `i965-va-driver` está disponible y soporta codificar H.264 en Ivy Bridge |
| CPU | i5-3210M (2 núcleos y 4 hilos) | Codificar x264 por software a 1280x800 es caro |
| `/dev/uinput` | `root:root 0600` | Sin acceso, la tablet solo puede **ver**, no mandar toques ni ratón |
| Pantalla | LVDS-1 a 1280x800 | La misma resolución que la tablet: la duplicación se vería 1:1 |
| Wi-Fi | BCM4331 802.11n, driver `wl`, 5 GHz (canal 48) | El driver `wl` no informa de señal ni bitrate a `iw`, así que la latencia hay que medirla |

## Conclusiones

1. **No habrá pantalla extendida real con Weylus en Wayland.** Weylus solo crea salidas virtuales con xrandr en X11. Lo realista es **duplicar la pantalla o capturar una ventana concreta**, por ejemplo una terminal o la documentación.
2. Las opciones de **monitor virtual** en este entorno no cumplen tus restricciones:
   - gnome-remote-desktop en modo «extend» usa RDP y exige un APK.
   - `krfb-virtualmonitor` de Plasma exige una sesión de Plasma y un cliente VNC (noVNC sería otra pieza a evaluar).
3. **Codificación:**
   - Sin VA-API, el coste de CPU es alto en este portátil (por medir en la etapa 4).
   - Instalar `i965-va-driver` es un **cambio del sistema** y queda pendiente de tu aprobación.
4. **Entrada táctil:** necesita una regla udev y un grupo para `/dev/uinput`, otro **cambio del sistema** pendiente de aprobación.
5. **Silk:** el cliente web de Weylus usa MSE con H.264, algo que Chromium soporta. Está por validar en el dispositivo.
6. **Latencia esperada:** entre 80 y 200 ms con 802.11n a 5 GHz y codificación por software. Es una estimación, no una medición.
7. **Mantenimiento:** Weylus tiene pocas versiones recientes y Deskreen está casi abandonado (existe un fork «CE»). Es un riesgo para la integración.

## Plan propuesto para la fase Display (requiere aprobación)

1. Instalar Weylus en espacio de usuario (AppImage o .deb oficial) **sin** uinput: solo visualización.
2. Medir con la tablet en la pestaña Display:
   - CPU con x264 a 1280x800 y a 30 fps;
   - latencia «movimiento → tablet» con un cronómetro en pantalla y una foto;
   - estabilidad del diálogo del portal y si Weylus guarda el permiso o lo pide cada vez.
3. Según los resultados, decidir:
   - si instalar `i965-va-driver`;
   - si dar acceso a uinput;
   - si probar Deskreen CE como alternativa.
