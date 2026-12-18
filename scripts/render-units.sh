#!/usr/bin/env bash
# Linux: genera las unidades systemd --user en ./build/systemd (NO las instala).
# macOS: delega en render-launchd.sh, que genera los agentes de launchd.
# Las rutas a node son absolutas porque systemd no carga nvm.
# Instalación (manual, tras revisarlas):
#   cp build/systemd/*.service ~/.config/systemd/user/
#   systemctl --user daemon-reload
#   systemctl --user enable --now devcontrol-broker devcontrol-backend
set -euo pipefail

if [[ "$(uname -s)" == "Darwin" ]]; then
  exec bash "$(dirname "$0")/render-launchd.sh"
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
OUT="$ROOT/build/systemd"
mkdir -p "$OUT"

cat > "$OUT/devcontrol-broker.service" <<EOF
[Unit]
Description=DEV CONTROL broker (proxy local de solo lectura: Docker + systemd)

[Service]
Type=simple
WorkingDirectory=$ROOT/apps/broker
ExecStart=$NODE $ROOT/apps/broker/src/broker.ts
Restart=on-failure
RestartSec=5
# Endurecimiento disponible sin root.
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ReadWritePaths=%h/.config/devcontrol
RestrictAddressFamilies=AF_UNIX AF_INET
LockPersonality=yes
RestrictRealtime=yes
MemoryHigh=96M
MemoryMax=160M
Nice=10

[Install]
WantedBy=default.target
EOF

cat > "$OUT/devcontrol-backend.service" <<EOF
[Unit]
Description=DEV CONTROL backend (dashboard HTTPS en la LAN)
After=devcontrol-broker.service network-online.target
Wants=devcontrol-broker.service

[Service]
Type=simple
WorkingDirectory=$ROOT/apps/backend
ExecStart=$NODE $ROOT/apps/backend/src/server.ts
Environment=NODE_ENV=production
Restart=on-failure
# Reintenta si la IP aún no está asignada (Wi-Fi conectando tras el arranque).
RestartSec=10
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ReadWritePaths=%h/.local/share/devcontrol
# Sin sockets Unix: el proceso expuesto a la red no puede hablar con Docker
# ni con el bus de systemd aunque el usuario pertenezca al grupo docker.
RestrictAddressFamilies=AF_INET AF_INET6 AF_NETLINK
LockPersonality=yes
RestrictRealtime=yes
MemoryHigh=192M
MemoryMax=256M
Nice=5

[Install]
WantedBy=default.target
EOF

echo "Unidades generadas en $OUT (node: $NODE)"
