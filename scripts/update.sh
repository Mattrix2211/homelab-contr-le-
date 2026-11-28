#!/usr/bin/env bash
# Update with a safety net: stop the backend, snapshot the data volume to backups/, rebuild, restart.
# Roll back with scripts/rollback.sh <backups/xxx.tgz>.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
STAMP="$(date +%Y%m%d-%H%M%S)"
REV="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
VOL="$(docker compose config --volumes | grep -m1 data)"
PROJECT="$(docker compose config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["name"])')"
docker compose stop backend
docker run --rm -v "${PROJECT}_${VOL}:/data:ro" -v "$PWD/backups:/backup" alpine:3.20 tar czf "/backup/data-${STAMP}.tgz" -C /data .
echo "$REV" > "backups/data-${STAMP}.rev"
echo "Data snapshot: backups/data-${STAMP}.tgz (revision ${REV})"
git pull --ff-only 2>/dev/null || echo "(not a git checkout or nothing to pull: rebuilding the current sources)"
docker compose up -d --build
echo "Updated. Previous revision: ${REV}"
