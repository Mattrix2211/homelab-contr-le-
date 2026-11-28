#!/usr/bin/env bash
# Restore a data snapshot made by scripts/update.sh and return to the revision it was taken at.
set -euo pipefail
cd "$(dirname "$0")/.."
ARCHIVE="${1:?usage: scripts/rollback.sh backups/data-YYYYMMDD-HHMMSS.tgz}"
[ -f "$ARCHIVE" ] || { echo "not found: $ARCHIVE" >&2; exit 1; }
read -r -p "Replace ALL current data with $ARCHIVE? Type yes: " ok; [ "$ok" = "yes" ] || exit 1
REV="$(cat "${ARCHIVE%.tgz}.rev" 2>/dev/null || echo "")"
VOL="$(docker compose config --volumes | grep -m1 data)"
PROJECT="$(docker compose config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["name"])')"
docker compose stop backend
docker run --rm -v "${PROJECT}_${VOL}:/data" -v "$PWD/$(dirname "$ARCHIVE"):/backup:ro" alpine:3.20 sh -c "rm -rf /data/* /data/.[!.]* 2>/dev/null; tar xzf /backup/$(basename "$ARCHIVE") -C /data"
[ -n "$REV" ] && [ "$REV" != unknown ] && git checkout "$REV"
docker compose up -d --build
echo "Rolled back to ${REV:-current sources} with the snapshot data."
