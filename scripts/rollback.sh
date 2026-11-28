#!/usr/bin/env bash
# Roll back to an archive made by scripts/update.sh (or the app's Administration > Backups).
# NOTHING is changed until the archive is fully verified (decrypt, hashes, DB integrity, schema compatibility) and the CURRENT state
# has been saved to backups/pre-rollback-*. The restore itself is the app's two-phase restore (staged, applied at boot, previous state kept).
#   scripts/rollback.sh [--env-file F] [--yes] backups/md-....mdbak
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/lib.sh
. scripts/lib.sh
YES=0; ARCHIVE=""
while [ $# -gt 0 ]; do case "$1" in
  --env-file) ENVF="$2"; shift 2 ;; --yes) YES=1; shift ;; -*) die "unknown option $1" ;; *) ARCHIVE="$1"; shift ;; esac; done
[ -n "$ARCHIVE" ] || die "usage: scripts/rollback.sh [--env-file F] [--yes] backups/md-....mdbak"
[ -f "$ARCHIVE" ] || die "not found: $ARCHIVE"
need docker; init_compose; ensure_passphrase
umask 077; NAME="$(basename "$ARCHIVE")"; case "$NAME" in md-*.mdbak) ;; *) die "not a Master Dashboard archive: $NAME" ;; esac
REVFILE="${ARCHIVE%.mdbak}.mdbak.rev"; [ -f "$REVFILE" ] || REVFILE="$ARCHIVE.rev"
CID="$(dc ps -q backend)"; [ -n "$CID" ] || die "the backend container is not running (start the stack first)"

echo "[1/5] Verifying the archive (changes nothing)..."
dc exec -T backend mkdir -p /data/system-backups
docker cp "$ARCHIVE" "$CID:/data/system-backups/$NAME"
# docker cp creates the file as root; the backend runs unprivileged: give it back to the backend user (mode 600)
OWNER="$(dc exec -T backend sh -c 'echo $(id -u):$(id -g)' | tr -d '\r')"
dc exec -T -u root backend sh -c "chown $OWNER /data/system-backups/$NAME && chmod 600 /data/system-backups/$NAME"
backup_cli verify "$NAME" | tee /dev/stderr >/dev/null || die "archive refused (wrong passphrase, tampered, corrupt or from a NEWER version): nothing was changed"

if [ "$YES" != 1 ]; then read -r -p "Replace ALL current data with $NAME? Type yes: " ok; [ "$ok" = yes ] || die "cancelled, nothing changed"; fi

echo "[2/5] Saving the CURRENT state first..."
mkdir -p backups; chmod 700 backups
CUR="$(backup_cli create | tail -1)"; case "$CUR" in md-*.mdbak) ;; *) die "could not save the current state ($CUR): aborting, nothing changed" ;; esac
docker cp "$CID:/data/system-backups/$CUR" "backups/pre-rollback-$CUR"; chmod 600 "backups/pre-rollback-$CUR"
git rev-parse HEAD > "backups/pre-rollback-$CUR.rev" 2>/dev/null || true
echo "      backups/pre-rollback-$CUR"

echo "[3/5] Staging the restore..."
backup_cli stage "$NAME" >/dev/null || die "staging failed: nothing was changed (current state is in backups/pre-rollback-$CUR)"

echo "[4/5] Code revision..."
if [ -f "$REVFILE" ] && git rev-parse --git-dir >/dev/null 2>&1; then
  REV="$(cat "$REVFILE")"
  if [ "$REV" != unknown ] && [ "$REV" != "$(git rev-parse HEAD)" ]; then
    if [ -n "$(git status --porcelain)" ]; then
      backup_cli_nopass cancel >/dev/null || true
      die "working tree has local changes: refusing to switch revision. Staged restore cancelled; nothing changed."
    fi
    git checkout --detach "$REV"
  fi
fi

echo "[5/5] Restart (the restore is applied at boot) and verify..."
dc up -d --build
dc restart backend
wait_services_healthy 100 || die "services not healthy after the rollback. The pre-rollback state is saved: backups/pre-rollback-$CUR"
[ "$(backup_cli_nopass pending | tail -1)" = no ] || die "restore still pending after restart: see 'docker compose -p $PROJECT logs backend'"
scripts/smoke.sh --env-file "$ENVF" $( [ "$(envget DOCKER_ENABLED)" = true ] && echo --expect-agent ) || die "smoke checks failed after the rollback (state before: backups/pre-rollback-$CUR)"
echo "Rolled back to $NAME. State before the rollback: backups/pre-rollback-$CUR"
