#!/usr/bin/env bash
set -euo pipefail
REV="${1:-}"
ROOT="${AERIS_INSTALL_DIR:-/opt/aeris}"
[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }
[[ "$REV" =~ ^[0-9a-f]{7,40}$ ]] || { echo "Usage: sudo $0 <commit>" >&2; exit 1; }
cd "$ROOT"
systemctl stop aeris.service
git checkout --detach "$REV"
npm ci --omit=dev
npm run build:all
systemctl start aeris.service
curl --fail --silent --retry 10 --retry-delay 1 http://127.0.0.1:3400/api/health >/dev/null
echo "Rolled back to $REV"
