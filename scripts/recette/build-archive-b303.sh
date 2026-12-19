#!/usr/bin/env bash
# B3-03 visual archive: the OLD Home (revision before the widget engine) vs the NEW engine, plus the acceptance scenes and the full page matrix.
#   scripts/recette/build-archive-b303.sh [BEFORE_REV]   (default 110548a)   OUT=dir (outside Git!)   Requires: chromium (CHROMIUM_PATH), imagemagick, zip.
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO="$PWD"; BEFORE_REV="${1:-110548a}"; OUT="${OUT:?set OUT to a directory outside the repository}"; BASE="${TMPDIR:-/tmp}/sq-before-$BEFORE_REV"
case "$OUT" in "$REPO"/*) echo "OUT must be outside the repository (archives are never committed)"; exit 1;; esac
mkdir -p "$OUT"; rm -rf "$OUT/home-before" "$OUT/home-after" "$OUT/b303" "$OUT/pages"
rm -rf "$BASE"; git worktree prune; git worktree add -f "$BASE" "$BEFORE_REV" >/dev/null
for d in . backend frontend finance-worker agent; do [ -d "$REPO/$d/node_modules" ] && ln -sfn "$REPO/$d/node_modules" "$BASE/$d/node_modules"; done
[ -f "$BASE/finance-worker/dist/index.js" ] || cp -r "$REPO/finance-worker/dist" "$BASE/finance-worker/dist"
for f in run-local.sh home-widths.mjs lib-recette.mjs; do cp "$REPO/scripts/recette/$f" "$BASE/scripts/recette/$f"; done
( cd "$BASE" && RECETTE_CMD="node scripts/recette/home-widths.mjs --out $OUT/home-before" bash scripts/recette/run-local.sh before )
git worktree remove --force "$BASE" || true
RECETTE_CMD="node scripts/recette/home-widths.mjs --out $OUT/home-after && node scripts/recette/b303-scenarios.mjs --out $OUT/b303 && node scripts/recette/capture.mjs --label B3-03c --out $OUT/pages" bash scripts/recette/run-local.sh after
node scripts/recette/archive-b303.mjs --before "$OUT/home-before" --after "$OUT/home-after" --scenes "$OUT/b303" --pages "$OUT/pages/Squale-B3-03c-recette-visuelle" --before-rev "$BEFORE_REV" --out "$OUT"
