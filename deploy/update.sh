#!/usr/bin/env bash
set -euo pipefail
ROOT="${AERIS_INSTALL_DIR:-/opt/aeris}"
[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }
cd "$ROOT"
[[ -z "$(git status --porcelain)" ]] || { echo "Local changes exist; refusing update." >&2; exit 1; }
OLD="$(git rev-parse HEAD)"
git fetch origin
git pull --ff-only
if ! npm ci || ! npm test || ! npm run build:all; then
  echo "Update validation failed. Rollback command: sudo $ROOT/deploy/rollback.sh $OLD" >&2
  exit 1
fi
systemctl restart aeris.service
for _ in {1..20}; do curl --fail --silent http://127.0.0.1:3400/api/health >/dev/null && exit 0; sleep 1; done
echo "Health check failed. Rollback: sudo $ROOT/deploy/rollback.sh $OLD" >&2
exit 1
