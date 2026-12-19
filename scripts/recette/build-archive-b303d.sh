#!/usr/bin/env bash
# B3-03c/d visual archive (v3): the delivered revision (BEFORE_REV, default c094ec5) vs the corrected one — Home density, Cockpit (fixed sections -> widget
# engine), profile scenarios, mobile edition, templates, first steps — plus the full page matrix.
#   OUT=dir (outside Git!) scripts/recette/build-archive-b303d.sh [BEFORE_REV]     Requires: chromium (CHROMIUM_PATH), imagemagick, zip.
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO="$PWD"; BEFORE_REV="${1:-c094ec5}"; OUT="${OUT:?set OUT to a directory outside the repository}"; BASE="${TMPDIR:-/tmp}/sq-before-$BEFORE_REV"
case "$OUT" in "$REPO"/*) echo "OUT must be outside the repository (archives are never committed)"; exit 1;; esac
mkdir -p "$OUT"; rm -rf "$OUT/home-before" "$OUT/home-after" "$OUT/cockpit-before" "$OUT/cockpit-after" "$OUT/b303" "$OUT/b303d" "$OUT/pages" "$OUT/densite-avant.txt" "$OUT/densite-apres.txt" "$OUT/cockpit-densite-avant.json" "$OUT/cockpit-densite-apres.json" "$OUT/cockpit-densite-avant.txt" "$OUT/cockpit-densite-apres.txt"
rm -rf "$BASE"; git worktree prune; git worktree add -f "$BASE" "$BEFORE_REV" >/dev/null
for d in . backend frontend finance-worker agent; do [ -d "$REPO/$d/node_modules" ] && ln -sfn "$REPO/$d/node_modules" "$BASE/$d/node_modules"; done
[ -f "$BASE/finance-worker/dist/index.js" ] || cp -r "$REPO/finance-worker/dist" "$BASE/finance-worker/dist"
for f in run-local.sh home-widths.mjs cockpit-widths.mjs cockpit-density.mjs density.mjs fixtures-homelab.mjs lib-recette.mjs backend-synthetic.ts; do cp "$REPO/scripts/recette/$f" "$BASE/scripts/recette/$f"; done
cp "$REPO/scripts/demo/fake-prom.mjs" "$BASE/scripts/demo/fake-prom.mjs"
export RECETTE_SYNTHETIC=1   # the synthetic infrastructure goes through the real routes and permission filtering on BOTH sides
( cd "$BASE" && RECETTE_CMD="node scripts/recette/home-widths.mjs --out $OUT/home-before && node scripts/recette/cockpit-widths.mjs --out $OUT/cockpit-before && node scripts/recette/density.mjs | tee $OUT/densite-avant.txt && node scripts/recette/cockpit-density.mjs --out $OUT/cockpit-densite-avant.json | tee $OUT/cockpit-densite-avant.txt" bash scripts/recette/run-local.sh before )
git worktree remove --force "$BASE" || true
RECETTE_CMD="node scripts/recette/home-widths.mjs --out $OUT/home-after && node scripts/recette/cockpit-widths.mjs --out $OUT/cockpit-after && node scripts/recette/density.mjs | tee $OUT/densite-apres.txt && node scripts/recette/cockpit-density.mjs --out $OUT/cockpit-densite-apres.json | tee $OUT/cockpit-densite-apres.txt && node scripts/recette/b303-scenarios.mjs --out $OUT/b303 && node scripts/recette/b303d-scenarios.mjs --out $OUT/b303d" bash scripts/recette/run-local.sh after
# the login limiter (10 / 15 min / IP) is left untouched: the page matrix gets its own fresh instance
RECETTE_CMD="node scripts/recette/capture.mjs --label B3-03d --out $OUT/pages" bash scripts/recette/run-local.sh pages
node scripts/recette/archive-b303d.mjs --out "$OUT" --before-rev "$BEFORE_REV"
