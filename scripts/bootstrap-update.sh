#!/usr/bin/env bash
# One-command update for an installation whose own scripts/update.sh predates --rev (beta 2 and earlier).
# It is run FROM THE TARGET REVISION, without touching your checkout first:
#
#   cd /path/to/squale
#   git fetch origin
#   git show <REVISION>:scripts/bootstrap-update.sh | bash -s -- --env-file .env.beta --rev <REVISION>
#
# Order (every step stops before changing anything if it fails):
#   1 fetch + checks: the revision exists, is a fast-forward of what you run, the tree is clean
#   2 the TARGET's pre-update checks (disk, memory, Docker/Compose, proxy network, env file) run from a temporary copy, read-only
#   3 checkout moved to EXACTLY that revision (fast-forward), then the target's update.sh does the rest: encrypted verified backup of the
#     RUNNING (old) version -> rebuild -> health + smoke. The backup records the OLD revision, so rollback returns to the old code too.
#   If anything fails before the backup is made, the checkout goes back to where it was. Your env file and secrets are never modified.
#   Options: --env-file F (default .env)  --rev R (required)  --check-only (steps 1-2 only)  --auto-rollback  --skip-preflight
set -euo pipefail
ENVF=".env"; REVSPEC=""; CHECK=0; PASS=()
while [ $# -gt 0 ]; do case "$1" in
  --env-file) ENVF="${2:?}"; shift 2 ;; --rev) REVSPEC="${2:?--rev needs a commit}"; shift 2 ;; --check-only) CHECK=1; shift ;;
  --auto-rollback|--skip-preflight) PASS+=("$1"); shift ;; -h|--help) sed -n '2,17p' "${BASH_SOURCE[0]:-$0}" 2>/dev/null || true; exit 0 ;; *) echo "ERROR: unknown option $1" >&2; exit 1 ;; esac; done
die() { echo "ERROR: $*" >&2; exit 1; }
[ -n "$REVSPEC" ] || die "--rev <commit> is required (use the revision named in the release notes)"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || die "run this from inside your Squale checkout"
cd "$ROOT"
[ -f "$ENVF" ] || die "$ENVF not found in $ROOT (pass --env-file, e.g. .env.beta)"

echo "[1/3] Checking the target revision..."
git fetch origin || die "git fetch failed: nothing has been touched"
FULL="$(git rev-parse --verify "$REVSPEC^{commit}" 2>/dev/null)" || die "revision $REVSPEC not found after fetch: nothing has been touched"
OLD="$(git rev-parse HEAD)"; OLDREF="$(git symbolic-ref -q HEAD || true)"
if [ "$OLD" = "$FULL" ]; then echo "      already at $FULL: resuming with the update step"; else
  git merge-base --is-ancestor "$OLD" "$FULL" || die "$FULL is not a fast-forward of the current checkout $(git rev-parse --short HEAD): refusing (nothing touched)"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || die "local changes in tracked files: commit or stash them first (nothing touched)"
fi
echo "      running  $(git rev-parse --short "$OLD")"; echo "      target   $FULL"

echo "[2/3] Pre-update checks from the target revision (read-only)..."
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
git archive "$FULL" scripts | tar -x -C "$TMP"
SQUALE_ROOT="$ROOT" bash "$TMP/scripts/preflight.sh" --env-file "$ENVF" || die "pre-update checks failed: nothing has been touched"
[ "$CHECK" = 0 ] || { echo "Checks passed (--check-only): nothing was changed."; exit 0; }

echo "[3/3] Moving to the target and updating..."
PROJECT="$(grep -E '^COMPOSE_PROJECT_NAME=' "$ENVF" | tail -1 | cut -d= -f2-)"; PROJECT="${PROJECT:-squale}"
MARK="backups/.update-in-progress.${PROJECT}"; BEFORE="$(cat "$MARK" 2>/dev/null || true)"
if [ "$OLD" != "$FULL" ]; then git merge --ff-only "$FULL" >/dev/null || die "fast-forward failed: nothing has been touched"; fi
set +e
SQUALE_PREVIOUS_REV="$OLD" scripts/update.sh --env-file "$ENVF" --no-pull --skip-preflight ${PASS[@]+"${PASS[@]}"}
RC=$?
set -e
if [ "$RC" != 0 ]; then
  AFTER="$(cat "$MARK" 2>/dev/null || true)"
  if [ "$OLD" != "$FULL" ] && { [ ! -f "$MARK" ] || [ "$AFTER" = "$BEFORE" ]; }; then
    # no new backup was recorded: the update stopped before changing anything. Put the checkout back.
    if [ -n "$OLDREF" ]; then git reset --keep "$OLD" >/dev/null 2>&1 && echo "The update stopped before any change: checkout restored to $(git rev-parse --short "$OLD")." >&2
    else git checkout --detach "$OLD" >/dev/null 2>&1 || true; fi
  fi
  exit "$RC"
fi
echo "Done. Next time: scripts/update.sh --env-file $ENVF --rev <REVISION>"
