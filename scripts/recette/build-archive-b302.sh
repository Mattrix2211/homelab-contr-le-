#!/usr/bin/env bash
# Builds the complete B3-02 visual archive: pages/modals/states (capture.mjs) + before/after journeys (prototypes.mjs) on the previous
# revision AND on the current tree, then packs them (comparatifs, manifest, index, report, SHA-256, ZIP).
#   scripts/recette/build-archive-b302.sh [BEFORE_REV]      (default 3ae104c)   Requires: chromium (CHROMIUM_PATH), imagemagick, zip.
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO="$PWD"; BEFORE_REV="${1:-3ae104c}"; OUT="${OUT:-$REPO/recette-out}"; BASE="${TMPDIR:-/tmp}/md-before-$BEFORE_REV"
mkdir -p "$OUT"
# --- the previous revision, in a throw-away worktree (its own code, its own demo seed), driven by the CURRENT capture scripts
rm -rf "$BASE"; git worktree prune; git worktree add -f "$BASE" "$BEFORE_REV" >/dev/null
for d in . backend frontend finance-worker agent; do [ -d "$REPO/$d/node_modules" ] && ln -sfn "$REPO/$d/node_modules" "$BASE/$d/node_modules"; done
[ -f "$BASE/finance-worker/dist/index.js" ] || cp -r "$REPO/finance-worker/dist" "$BASE/finance-worker/dist"
for f in run-local.sh prototypes.mjs scenarios.mjs fixtures-homelab.mjs; do cp "$REPO/scripts/recette/$f" "$BASE/scripts/recette/$f"; done
stage() { # $1 = tree, $2 = before|after
  ( cd "$1" && RECETTE_CMD="node scripts/recette/capture.mjs --label $2 --out $OUT/pages-$2 && node scripts/recette/prototypes.mjs --stage $2 --out $OUT/scenarios-$2" bash scripts/recette/run-local.sh "$2" )
}
rm -rf "$OUT"/pages-after "$OUT"/scenarios-after
if [ "${REUSE_BEFORE:-0}" != 1 ] || [ ! -d "$OUT/pages-before" ]; then rm -rf "$OUT"/pages-before "$OUT"/scenarios-before; stage "$BASE" before; fi   # REUSE_BEFORE=1: keep a previous "before" capture of the same reference revision
stage "$REPO" after
git worktree remove --force "$BASE" || true
node scripts/recette/archive-b302.mjs --before-rev "$BEFORE_REV" --out "$OUT" \
  --pair "pages:$OUT/pages-before/Squale-before-recette-visuelle:$OUT/pages-after/Squale-after-recette-visuelle" \
  --pair "parcours:$OUT/scenarios-before:$OUT/scenarios-after"
