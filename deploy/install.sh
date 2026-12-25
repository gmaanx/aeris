#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVICE_USER="aeris"
INSTALL_DIR="/opt/aeris"
DATA_DIR="/var/lib/aeris"
if [[ $EUID -ne 0 ]]; then echo "Run with sudo: sudo $0" >&2; exit 1; fi
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then echo "Node.js 22+ required. Install Node LTS first." >&2; exit 1; fi
apt-get update
apt-get install -y --no-install-recommends ca-certificates rsync
getent passwd "$SERVICE_USER" >/dev/null || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
install -d -o root -g root -m 0755 "$INSTALL_DIR"
install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0700 "$DATA_DIR" "$DATA_DIR/backups"
rsync -a --delete --exclude .env --exclude data/ --exclude node_modules/ "$ROOT/" "$INSTALL_DIR/"
cd "$INSTALL_DIR"
npm ci
npm run build:all --if-present
if [[ ! -f "$DATA_DIR/aeris.env" ]]; then
  umask 077
  ADMIN_PASSWORD="$(openssl rand -base64 36)"
  SESSION_KEY="$(openssl rand -base64 36)"
  cat > "$DATA_DIR/aeris.env" <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=3400
DATA_DIR=$DATA_DIR
AERIS_GATEWAY=mock
AERIS_SESSION_FILE=$DATA_DIR/zalo.session.enc
AERIS_ADMIN_PASSWORD=$ADMIN_PASSWORD
AERIS_SESSION_KEY=$SESSION_KEY
AERIS_AI_ENABLED=false
AERIS_AI_ALLOW_EXTERNAL=false
EOF
  chown "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR/aeris.env"
  chmod 0600 "$DATA_DIR/aeris.env"
  echo "Created secure credentials at $DATA_DIR/aeris.env; save them in your password manager. They are not printed."
fi
install -o root -g root -m 0644 "$INSTALL_DIR/deploy/aeris.service" /etc/systemd/system/aeris.service
systemctl daemon-reload
systemctl enable --now aeris.service
echo "Installed Aeris. Use Tailscale Serve or a TLS reverse proxy for private HTTPS; do not expose the port publicly."
