#!/usr/bin/env bash
# V3 recette archive (stabilised delivery int.2). ONE revision from start to end: refuses a dirty tree, and refuses to pack if HEAD moved while capturing.
#   OUT=dir (outside Git!)  V2_DIR=extracted-v2-archive  RESULTS=dir-with-qualification-logs  CI_FILE=ci.txt  scripts/recette/build-archive-v3.sh
# Requires chromium (CHROMIUM_PATH), imagemagick, zip.
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO="$PWD"; OUT="${OUT:?set OUT to a directory outside the repository}"; V2_DIR="${V2_DIR:?V2_DIR = extracted v2 archive}"
case "$OUT" in "$REPO"/*) echo "OUT must be outside the repository"; exit 1;; esac
[ -z "$(git status --porcelain)" ] || { echo "working tree is not clean: commit first, the archive must match ONE revision"; exit 1; }
REV="$(git rev-parse HEAD)"
mkdir -p "${OUT:?}"
for d in b305 b305-vide b305-ext b305-large pages; do rm -rf "${OUT:?}/$d"; done
rm -f "${OUT:?}/perf.json"
RECETTE_SYNTHETIC=infra RECETTE_CMD="node scripts/recette/b305-scenarios.mjs --out $OUT/b305 && node scripts/recette/perf-b305.mjs --out $OUT/perf.json" bash scripts/recette/run-local.sh v3-a
RECETTE_SYNTHETIC=infra RECETTE_CMD="node scripts/recette/b305-extended.mjs --out $OUT/b305-ext" bash scripts/recette/run-local.sh v3-ext
RECETTE_SYNTHETIC=infra RECETTE_INFRA=large RECETTE_CMD="node scripts/recette/large-peek.mjs $OUT/b305-large" bash scripts/recette/run-local.sh v3-large
RECETTE_SYNTHETIC=infra RECETTE_INFRA=empty RECETTE_CMD="node scripts/recette/b305-scenarios.mjs --out $OUT/b305-vide --mode empty" bash scripts/recette/run-local.sh v3-vide
RECETTE_SYNTHETIC=1 LEGACY_REGISTRY_SEED=1 RECETTE_CMD="node scripts/recette/capture.mjs --label V3 --out $OUT/pages" bash scripts/recette/run-local.sh v3-pages
[ "$(git rev-parse HEAD)" = "$REV" ] && [ -z "$(git status --porcelain)" ] || { echo "the revision changed while capturing: discard this run"; exit 1; }
node scripts/recette/archive-v3.mjs --out "$OUT" --v2 "$V2_DIR" ${RESULTS:+--results "$RESULTS"} ${CI_FILE:+--ci-file "$CI_FILE"}
