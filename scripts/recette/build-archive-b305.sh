#!/usr/bin/env bash
# B3-05 visual archive: (1) before|after on the SAME legacy synthetic dataset (Home, Cockpit, Infrastructure/Services), (2) the realistic synthetic
# infrastructure through the real routes (scenarios, sheets, graphs, widgets, profiles, empty installation), (3) the page matrix, (4) performance.
#   PERF_BEFORE=perf-b305.json of the previous archive (copied as the "before" performance). OUT=dir (outside Git!) [CI_FILE=ci.txt TESTS_FILE=tests.txt] scripts/recette/build-archive-b305.sh [BEFORE_REV]   Requires chromium (CHROMIUM_PATH), imagemagick, zip.
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO="$PWD"; BEFORE_REV="${1:-08e72e1}"; OUT="${OUT:?set OUT to a directory outside the repository}"; BASE="${TMPDIR:-/tmp}/sq-before-$BEFORE_REV"
case "$OUT" in "$REPO"/*) echo "OUT must be outside the repository"; exit 1;; esac
mkdir -p "$OUT"; rm -rf "$OUT"/{home-before,home-after,cockpit-before,cockpit-after,infra-before,infra-after,b305,b305-vide,b305-ext,b305-large,pages,perf-b305.json}
rm -rf "$BASE"; git worktree prune; git worktree add -f "$BASE" "$BEFORE_REV" >/dev/null
for d in . backend frontend finance-worker agent; do [ -d "$REPO/$d/node_modules" ] && ln -sfn "$REPO/$d/node_modules" "$BASE/$d/node_modules"; done
[ -f "$BASE/finance-worker/dist/index.js" ] || cp -r "$REPO/finance-worker/dist" "$BASE/finance-worker/dist"
for f in run-local.sh home-widths.mjs cockpit-widths.mjs infra-widths.mjs fixtures-homelab.mjs lib-recette.mjs backend-synthetic.ts; do cp "$REPO/scripts/recette/$f" "$BASE/scripts/recette/$f"; done
cp "$REPO/scripts/demo/fake-prom.mjs" "$BASE/scripts/demo/fake-prom.mjs"
( cd "$BASE" && RECETTE_SYNTHETIC=1 RECETTE_CMD="node scripts/recette/home-widths.mjs --out $OUT/home-before && node scripts/recette/cockpit-widths.mjs --out $OUT/cockpit-before && node scripts/recette/infra-widths.mjs --out $OUT/infra-before" bash scripts/recette/run-local.sh before )
git worktree remove --force "$BASE" || true
# the legacy dataset needs the historical registry ids: the registry now seeds only on request (LEGACY_REGISTRY_SEED), like a migrated installation
RECETTE_SYNTHETIC=1 LEGACY_REGISTRY_SEED=1 RECETTE_CMD="node scripts/recette/home-widths.mjs --out $OUT/home-after && node scripts/recette/cockpit-widths.mjs --out $OUT/cockpit-after && node scripts/recette/infra-widths.mjs --out $OUT/infra-after" bash scripts/recette/run-local.sh after
RECETTE_SYNTHETIC=infra RECETTE_CMD="node scripts/recette/b305-scenarios.mjs --out $OUT/b305 && node scripts/recette/perf-b305.mjs --out $OUT/perf-b305.json" bash scripts/recette/run-local.sh b305
RECETTE_SYNTHETIC=infra RECETTE_CMD="node scripts/recette/b305-extended.mjs --out $OUT/b305-ext" bash scripts/recette/run-local.sh b305-ext
RECETTE_SYNTHETIC=infra RECETTE_INFRA=large RECETTE_CMD="node scripts/recette/large-peek.mjs $OUT/b305-large" bash scripts/recette/run-local.sh b305-large
RECETTE_SYNTHETIC=infra RECETTE_INFRA=empty RECETTE_CMD="node scripts/recette/b305-scenarios.mjs --out $OUT/b305-vide --mode empty" bash scripts/recette/run-local.sh b305-vide
RECETTE_SYNTHETIC=1 LEGACY_REGISTRY_SEED=1 RECETTE_CMD="node scripts/recette/capture.mjs --label B3-05 --out $OUT/pages" bash scripts/recette/run-local.sh pages
[ -n "${PERF_BEFORE:-}" ] && cp "$PERF_BEFORE" "$OUT/perf-b305-before.json"
node scripts/recette/archive-b305.mjs --out "$OUT" --before-rev "$BEFORE_REV" ${CI_FILE:+--ci-file "$CI_FILE"} ${TESTS_FILE:+--tests-file "$TESTS_FILE"}
