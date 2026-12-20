#!/usr/bin/env bash
# Guard rails of scripts/bootstrap-update.sh and scripts/preflight.sh, from a checkout at beta 2 (20b2a94), WITHOUT starting any stack.
# Every refusal must leave the checkout and the env file untouched. Needs a Docker daemon (read-only calls) and the beta 2 commit in the history.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/../.." && pwd)"; BETA2="${BETA2_REV:-20b2a94}"; TARGET="$(git -C "$SRC" rev-parse HEAD)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
git clone -q --bare "$SRC" "$W/origin.git" && git clone -q "$W/origin.git" "$W/work" && cd "$W/work"
git -c advice.detachedHead=false checkout -q -b beta "$BETA2"; git branch -q --set-upstream-to=origin/HEAD beta 2>/dev/null || true
printf 'JWT_SECRET=fictional-jwt-secret-not-real-0123456789\nADMIN_PASSWORD=fictional-admin-pass\nCOMPOSE_PROJECT_NAME=mdguards\n' > .env.beta; chmod 600 .env.beta
SUM="$(sha256sum .env.beta)"; B2="$(git rev-parse HEAD)"; P=0; F=0
ok() { echo "  PASS $*"; P=$((P+1)); }; ko() { echo "  FAIL $*"; F=$((F+1)); }
unchanged() { [ "$(git rev-parse HEAD)" = "$B2" ] && [ "$(sha256sum .env.beta)" = "$SUM" ]; }
run() { git show "$TARGET:scripts/bootstrap-update.sh" | bash -s -- "$@"; }
# the beta 2 update.sh really does not know --rev
if scripts/update.sh --env-file .env.beta --rev "$TARGET" >/dev/null 2>&1; then ko "beta 2 update.sh accepted --rev (premise of the bootstrap is wrong)"; else ok "beta 2 update.sh refuses --rev (hence the bootstrap)"; fi
unchanged && ok "…and changed nothing" || ko "beta 2 update.sh changed something"
if run --env-file .env.beta >/dev/null 2>&1; then ko "no --rev accepted"; else ok "refused without --rev"; fi
if run --env-file .env.beta --rev 0000000000000000000000000000000000000001 >/dev/null 2>&1; then ko "unknown revision accepted"; else ok "unknown revision refused"; fi
unchanged && ok "checkout untouched after those refusals" || ko "checkout moved"
if run --env-file .env.absent --rev "$TARGET" >/dev/null 2>&1; then ko "missing env file accepted"; else ok "missing env file refused"; fi
echo x >> README.md
if run --env-file .env.beta --rev "$TARGET" --check-only >/dev/null 2>&1; then ko "dirty tree accepted"; else ok "dirty tracked file refused"; fi
git checkout -q README.md
# a revision that is NOT a fast-forward (a sibling commit)
git -c user.name=t -c user.email=t@t.invalid commit -q --allow-empty -m local-only; LOCAL="$(git rev-parse HEAD)"
if run --env-file .env.beta --rev "$TARGET" --check-only >/dev/null 2>&1; then ko "non fast-forward accepted"; else ok "non fast-forward refused"; fi
git reset -q --hard "$B2"
# checks only: preflight from the TARGET runs against the beta 2 checkout and changes nothing
OUT="$(run --env-file .env.beta --rev "$TARGET" --check-only 2>&1)" && ok "--check-only passes on a healthy host" || { ko "--check-only failed: $(echo "$OUT" | grep -E 'FAIL|ERROR' | head -3 | tr '\n' ' ')"; }
echo "$OUT" | grep -q "Docker Compose" && ok "preflight ran (Docker/Compose versions reported)" || ko "preflight output missing"
echo "$OUT" | grep -q "secrets are never regenerated" && ok "env file declared untouched" || ko "env message missing"
unchanged && ok "--check-only changed nothing" || ko "--check-only changed something"
# real run with NO stack running: the update stops at 'current installation is not healthy', BEFORE any backup → the checkout must be restored
if run --env-file .env.beta --rev "$TARGET" --skip-preflight >"$W/run.log" 2>&1; then ko "update succeeded without a running stack?!"; else ok "update refused without a healthy stack"; fi
unchanged && ok "checkout restored to beta 2 after the early stop" || ko "checkout NOT restored ($(git rev-parse --short HEAD))"
grep -q "restored to" "$W/run.log" && ok "the restore is announced" || ko "restore message missing"
# preflight blocking cases
OUT="$(SQUALE_ROOT="$PWD" PREFLIGHT_MIN_DISK_MB=99999999 git -C "$SRC" show "$TARGET:scripts/preflight.sh" >"$W/pf.sh"; SQUALE_ROOT="$PWD" PREFLIGHT_MIN_DISK_MB=99999999 bash -c "cp scripts/lib.sh $W/lib.sh; bash $W/pf.sh --env-file .env.beta" 2>&1 || true)"
echo "$OUT" | grep -q "FAIL  only .* MB free for Docker" && ok "preflight blocks when disk is short" || ko "disk check did not block"
OUT="$(SQUALE_ROOT="$PWD" PREFLIGHT_MIN_RAM_MB=99999999 bash "$W/pf.sh" --env-file .env.beta 2>&1 || true)"
echo "$OUT" | grep -q "FAIL  only .* MB of memory" && ok "preflight blocks when memory is short" || ko "memory check did not block"
printf 'JWT_SECRET=\nADMIN_PASSWORD=x\nPROXY_NETWORK=npm_proxy_absent_for_test\n' > .env.bad
OUT="$(SQUALE_ROOT="$PWD" bash "$W/pf.sh" --env-file .env.bad 2>&1 || true)"
echo "$OUT" | grep -q "JWT_SECRET is empty" && ok "empty secret reported" || ko "empty JWT_SECRET not reported"
echo "$OUT" | grep -q "external network 'npm_proxy_absent_for_test' not found" && ok "missing external proxy network blocks" || ko "network check missing"
# regression (found by the real beta 2 update): with the Docker agent enabled, update.sh must expect the agent at the FIRST smoke check too
[ "$(grep -c -- "--expect-agent" "$SRC/scripts/update.sh")" -ge 2 ] && ok "update.sh expects the agent in both smoke checks" || ko "update.sh does not pass --expect-agent to the initial smoke check"
echo "== $P passed, $F failed"; [ "$F" = 0 ]
