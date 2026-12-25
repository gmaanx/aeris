#!/usr/bin/env bash
set -euo pipefail
ARCHIVE="${1:-}"
DATA_DIR="${AERIS_DATA_DIR:-/var/lib/aeris}"
[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }
[[ -n "$ARCHIVE" && -f "$ARCHIVE" ]] || { echo "Usage: sudo $0 backup.tar.gz" >&2; exit 1; }
systemctl stop aeris.service || true
install -d -o aeris -g aeris -m 0700 "$DATA_DIR"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
tar -tzf "$ARCHIVE" | while read -r path; do [[ "$path" != /* && "$path" != *..* ]] || { echo "Unsafe archive path" >&2; exit 1; }; done
tar -xzf "$ARCHIVE" -C "$TMP"
[[ -f "$TMP/aeris.sqlite" && -f "$TMP/aeris.env" ]] || { echo "Backup is missing required files." >&2; exit 1; }
install -o aeris -g aeris -m 0600 "$TMP/aeris.sqlite" "$DATA_DIR/aeris.sqlite"
install -o aeris -g aeris -m 0600 "$TMP/aeris.env" "$DATA_DIR/aeris.env"
if [[ -f "$TMP/zalo.session.enc" ]]; then install -o aeris -g aeris -m 0600 "$TMP/zalo.session.enc" "$DATA_DIR/zalo.session.enc"; fi
systemctl start aeris.service
echo "Restore completed. Verify /api/health and the dashboard before enabling groups."
