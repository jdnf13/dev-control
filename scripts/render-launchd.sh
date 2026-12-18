#!/usr/bin/env bash
# macOS: genera los agentes de launchd en ./build/launchd (NO los instala).
# Las rutas a node son absolutas porque launchd no carga nvm ni el PATH de la shell.
# Instalación (manual, tras revisarlos):
#   cp build/launchd/com.devcontrol.*.plist ~/Library/LaunchAgents/
#   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.devcontrol.broker.plist
#   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.devcontrol.backend.plist
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
OUT="$ROOT/build/launchd"
LOGS="$HOME/Library/Logs/devcontrol"
# git (Xcode CLT o Homebrew) y node deben estar en el PATH de los agentes.
AGENT_PATH="$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
mkdir -p "$OUT" "$LOGS"

# $1 = nombre (broker|backend), $2 = script, $3 = NODE_ENV extra (o vacío)
render() {
  local name="$1" script="$2" env_extra="$3"
  cat > "$OUT/com.devcontrol.$name.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.devcontrol.$name</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$ROOT/apps/$name/src/$script</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$ROOT/apps/$name</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>$AGENT_PATH</string>$env_extra
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <!-- Reinicia solo si termina con error (p. ej. la IP aún no está asignada tras el arranque). -->
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>$LOGS/$name.log</string>
  <key>StandardErrorPath</key>
  <string>$LOGS/$name.log</string>
</dict>
</plist>
PLIST
  if command -v plutil >/dev/null; then plutil -lint "$OUT/com.devcontrol.$name.plist" >/dev/null; fi
}

render broker broker.ts ""
render backend server.ts "
    <key>NODE_ENV</key>
    <string>production</string>"

echo "Agentes generados en $OUT (node: $NODE, logs: $LOGS)"
