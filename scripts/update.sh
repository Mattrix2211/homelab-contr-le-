#!/usr/bin/env bash
# Safe update. Order matters and every step is re-runnable:
#   1 verify the running stack  2 ENCRYPTED backup with the app's own engine, copied out and re-verified  3 git (errors are shown)
#   4 rebuild + restart  5 health + smoke before announcing success (with --auto-rollback a failed update is rolled back)
#   scripts/update.sh [--env-file F] [--rev <commit>] [--no-pull] [--auto-rollback] [--skip-preflight]
#   --rev pins the update to ONE qualified commit (fast-forward to exactly that revision, never further, even if the branch moved on).
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/lib.sh
. scripts/lib.sh
PULL=1; AUTO=0; TARGET=""; PRE=1
while [ $# -gt 0 ]; do case "$1" in
  --env-file) ENVF="$2"; shift 2 ;; --rev) TARGET="${2:?--rev needs a commit}"; shift 2 ;; --no-pull) PULL=0; shift ;; --auto-rollback) AUTO=1; shift ;; --skip-preflight) PRE=0; shift ;; *) die "unknown option $1" ;; esac; done
[ -z "$TARGET" ] || [ "$PULL" = 1 ] || die "--rev and --no-pull are mutually exclusive"
need docker; init_compose
if [ "$PRE" = 1 ]; then scripts/preflight.sh --env-file "$ENVF" || die "pre-update checks failed: nothing has been touched (fix the points above, or --skip-preflight at your own risk)"; fi
ensure_passphrase
umask 077; mkdir -p backups; chmod 700 backups
MARK="backups/.update-in-progress.${PROJECT}"
[ ! -f "$MARK" ] || echo "NOTE: a previous update did not finish (backup recorded in $MARK). Continuing is safe: nothing was destroyed." >&2

echo "[1/5] Checking the running installation..."
scripts/smoke.sh --env-file "$ENVF" --no-login $( [ "$(envget DOCKER_ENABLED)" = true ] && echo --expect-agent ) >/dev/null || die "the current installation is not healthy: fix it first (scripts/smoke.sh --env-file $ENVF)"

echo "[2/5] Encrypted backup with the application's backup engine..."
NAME="$(backup_cli create | tail -1)"
case "$NAME" in md-*.mdbak) ;; *) die "backup failed: $NAME" ;; esac
# SQUALE_PREVIOUS_REV: set by scripts/bootstrap-update.sh, which already moved the checkout to the target: the archive must point at the revision that RUNS
REV="${SQUALE_PREVIOUS_REV:-$(git rev-parse HEAD 2>/dev/null || echo unknown)}"
CID="$(dc ps -q backend)"
docker cp "$CID:/data/system-backups/$NAME" "backups/$NAME.part"
INSIDE="$(dc exec -T backend sha256sum "/data/system-backups/$NAME" | cut -d' ' -f1)"
OUTSIDE="$( { if command -v sha256sum >/dev/null 2>&1; then sha256sum "backups/$NAME.part"; else shasum -a 256 "backups/$NAME.part"; fi; } | cut -d' ' -f1)"
[ "$INSIDE" = "$OUTSIDE" ] || { rm -f "backups/$NAME.part"; die "copied archive differs from the original (checksum): aborting before any change"; }
mv "backups/$NAME.part" "backups/$NAME"; chmod 600 "backups/$NAME"
echo "$REV" > "backups/$NAME.rev"; chmod 600 "backups/$NAME.rev"
backup_cli verify "$NAME" >/dev/null || die "the backup just made does not verify: aborting before any change"
echo "$NAME $REV" > "$MARK"
echo "      backups/$NAME (verified; revision $REV)"

echo "[3/5] Sources..."
if [ "$PULL" = 1 ]; then
  git rev-parse --git-dir >/dev/null 2>&1 || die "not a git checkout: use --no-pull to rebuild the current sources"
  if [ -n "$TARGET" ]; then
    # Pinned revision: fetch, check the commit exists and is a fast-forward of the current one, then move to EXACTLY that commit.
    git fetch origin || die "git fetch failed: nothing has been touched"
    FULL="$(git rev-parse --verify "$TARGET^{commit}" 2>/dev/null)" || die "revision $TARGET not found (after fetch): nothing has been touched"
    git merge-base --is-ancestor HEAD "$FULL" || die "revision $FULL is not a fast-forward of the current checkout $(git rev-parse --short HEAD): refusing (nothing touched)"
    git merge --ff-only "$FULL"
    [ "$(git rev-parse HEAD)" = "$FULL" ] || die "checkout is not at $FULL after the merge"
    echo "      pinned to $FULL"
  else
    git pull --ff-only   # errors stay visible and stop the update (set -e): nothing has been touched yet
  fi
else echo "      --no-pull: rebuilding the current sources"; fi

echo "[4/5] Rebuild and restart..."
# small host: build one image at a time (a parallel frontend + backend build can exhaust 6-8 GB)
AV="$( [ -r /proc/meminfo ] && awk '/MemAvailable/ {printf "%d", $2/1024}' /proc/meminfo || echo 99999)"; [ "$AV" -ge 4096 ] || export COMPOSE_PARALLEL_LIMIT=1
dc up -d --build
wait_services_healthy 100 || { echo "Services are not healthy after the update." >&2; FAILED=1; }

echo "[5/5] Smoke checks..."
FAILED="${FAILED:-0}"
scripts/smoke.sh --env-file "$ENVF" $( [ "$(envget DOCKER_ENABLED)" = true ] && echo --expect-agent ) || FAILED=1
if [ "$FAILED" != 0 ]; then
  echo "UPDATE FAILED. Previous data: backups/$NAME  (revision $REV)" >&2
  if [ "$AUTO" = 1 ]; then exec scripts/rollback.sh --env-file "$ENVF" --yes "backups/$NAME"; fi
  echo "Roll back with: scripts/rollback.sh --env-file $ENVF backups/$NAME" >&2; exit 1
fi
rm -f "$MARK"
echo "Update verified. Backup kept: backups/$NAME"
