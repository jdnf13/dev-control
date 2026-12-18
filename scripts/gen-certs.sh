#!/usr/bin/env bash
# Genera una CA local y un certificado de servidor para la IP de DEV CONTROL.
#  - La CA (10 años) se crea solo una vez: es la que se instala en la tablet.
#  - El certificado de servidor (397 días, SAN = IP) se regenera en cada ejecución.
# Todo queda en ~/.config/devcontrol/tls con permisos 0600/0700. No toca el sistema.
# Uso: npm run setup:certs [-- <ip>]
set -euo pipefail

DIR="${DEVCONTROL_CONFIG_DIR:-$HOME/.config/devcontrol}"
TLS="$DIR/tls"
IP="${1:-}"
if [[ -z "$IP" ]]; then
  IP="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).server.host)' "$DIR/config.json")"
fi
[[ "$IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "IP inválida: $IP" >&2; exit 1; }

umask 077
mkdir -p "$TLS"
chmod 700 "$TLS"

if [[ ! -f "$TLS/ca.key" ]]; then
  echo "Creando CA local…"
  openssl ecparam -name prime256v1 -genkey -noout -out "$TLS/ca.key"
  # CSR + autofirma con -extfile en lugar de "req -x509 -addext": funciona igual con
  # OpenSSL (Linux) y con el LibreSSL que trae macOS.
  openssl req -new -key "$TLS/ca.key" -subj "/CN=DEV CONTROL Local CA/O=DEV CONTROL" -out "$TLS/ca.csr"
  cat > "$TLS/ca.ext" <<EOF
basicConstraints=critical,CA:TRUE,pathlen:0
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=hash
EOF
  openssl x509 -req -in "$TLS/ca.csr" -signkey "$TLS/ca.key" -days 3650 -sha256 \
    -extfile "$TLS/ca.ext" -out "$TLS/ca.crt"
  rm -f "$TLS/ca.csr" "$TLS/ca.ext"
else
  echo "CA existente: se reutiliza (la tablet no necesita reinstalarla)."
fi

echo "Emitiendo certificado de servidor para $IP…"
openssl ecparam -name prime256v1 -genkey -noout -out "$TLS/server.key"
openssl req -new -key "$TLS/server.key" -subj "/CN=$IP" -out "$TLS/server.csr"
cat > "$TLS/server.ext" <<EOF
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=IP:$IP
EOF
openssl x509 -req -in "$TLS/server.csr" -CA "$TLS/ca.crt" -CAkey "$TLS/ca.key" -CAcreateserial \
  -days 397 -sha256 -extfile "$TLS/server.ext" -out "$TLS/server.crt"
rm -f "$TLS/server.csr" "$TLS/server.ext"
chmod 600 "$TLS"/*

echo
openssl x509 -in "$TLS/server.crt" -noout -subject -ext subjectAltName -enddate
echo "Huella SHA-256 de la CA (compárala al instalarla en la tablet):"
openssl x509 -in "$TLS/ca.crt" -noout -fingerprint -sha256
