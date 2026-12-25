#!/usr/bin/env bash
set -euo pipefail
DATA_DIR="${AERIS_DATA_DIR:-/var/lib/aeris}"
DEST="${1:-$DATA_DIR/backups/aeris-$(date -u +%Y%m%dT%H%M%SZ).tar.gz}"
[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }
[[ -f "$DATA_DIR/aeris.sqlite" ]] || { echo "Database does not exist." >&2; exit 1; }
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
sqlite3 "$DATA_DIR/aeris.sqlite" ".backup '$TMP/aeris.sqlite'"
tar -C "$DATA_DIR" -czf "$DEST" aeris.env zalo.session.enc 2>/dev/null || {
  tar -C "$DATA_DIR" -czf "$DEST" aeris.env
}
tar -rf "$DEST" -C "$TMP" aeris.sqlite
chmod 0600 "$DEST"
echo "Encrypted session envelope and credentials are in this backup; protect it as a secret."
