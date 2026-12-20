#!/usr/bin/env bash
# Full LOCAL qualification of the current revision; each step's log is written to $RESULTS (kept for the recette archive).
#   RESULTS=dir scripts/qualify/local-qualification.sh
# Needs: node, chromium (CHROMIUM_PATH), a Docker daemon (for the guards + the real agent test). Stops at the first failing step.
set -uo pipefail
cd "$(dirname "$0")/../.."
RESULTS="${RESULTS:?set RESULTS to a directory}"; mkdir -p "${RESULTS:?}"
[ -z "$(git status --porcelain)" ] || { echo "working tree is not clean: qualify a COMMITTED revision"; exit 1; }
git rev-parse HEAD > "$RESULTS/revision.txt"
FAIL=0
run() { local name="$1"; shift; echo ">>> $name"; if "$@" >"$RESULTS/$name.txt" 2>&1; then echo "    ok"; else echo "    FAILED (see $RESULTS/$name.txt)"; FAIL=1; fi; }
run 01-lint npx eslint .
run 02-typecheck-backend npm --prefix backend run typecheck
run 03-typecheck-frontend npm --prefix frontend run typecheck
run 04-build-backend npm --prefix backend run build
run 05-build-frontend npm --prefix frontend run build
run 06-build-agent npm --prefix agent run build
run 07-vitest npx vitest run
run migration-beta2 npx vitest run tests/update-from-beta2.test.ts
run 08-playwright env CHROMIUM_PATH="${CHROMIUM_PATH:-/opt/pw-browsers/chromium}" npx playwright test --trace off
run bootstrap-guards bash scripts/qualify/bootstrap-guards.sh
run protection-agent-real node scripts/qualify/protection-agent-real.mjs
echo "revision $(cat "$RESULTS/revision.txt")  failures: $FAIL"
exit "$FAIL"
