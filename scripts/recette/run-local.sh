#!/usr/bin/env bash
# Builds a throw-away recette environment (simulators, backend, Vite dev server, SYNTHETIC seed) and produces the visual archive.
# Used locally and by the CI workflow `recette-visuelle`.  Usage: scripts/recette/run-local.sh [label]   (CHROMIUM_PATH optional)
set -euo pipefail
cd "$(dirname "$0")/../.."
LABEL="${1:-beta3}"
WORK="$(mktemp -d)"
PIDS=()
# every service runs in its own session (setsid): killing the whole process group leaves no orphan backend / vite / worker behind
cleanup() { for p in "${PIDS[@]:-}"; do kill -- "-$p" 2>/dev/null || kill "$p" 2>/dev/null || true; done; rm -rf "$WORK"; }
trap cleanup EXIT
[ -f finance-worker/dist/index.js ] || (cd finance-worker && npm run build >/dev/null)
# RECETTE_SYNTHETIC=1: the backend serves SYNTHETIC infrastructure data through its real routes and filtering (scripts/recette/backend-synthetic.ts)
# + a Prometheus simulator for the history sparklines; nothing is injected in the browser.
SYN_ENV=(); BACKEND_CMD=(npx tsx src/index.ts)
if [ "${RECETTE_SYNTHETIC:-}" = "infra" ]; then
  export FAKE_HA_EXTRA=1   # B3-05e: a synthetic Zigbee fleet (unreachable, unknown, orphaned) for the Home Assistant entity-health recette
  # B3-05: realistic synthetic infrastructure; Proxmox API (3110), Docker agent (3111) and Prometheus (3109) are simulated INSIDE the backend process
  SYN_ENV=(PROMETHEUS_ENABLED=true PROMETHEUS_URL=http://127.0.0.1:3109 PROXMOX_ENABLED=true PROXMOX_URL=http://127.0.0.1:3110 PROXMOX_TOKEN_ID=synthetic@pve!recette PROXMOX_TOKEN_SECRET=synthetic
    DOCKER_ENABLED=true DOCKER_AGENT_URL=http://127.0.0.1:3111 DOCKER_AGENT_KEY=synthetic-agent-key-synthetic
    UPTIME_KUMA_ENABLED=true UPTIME_KUMA_URL=http://127.0.0.1:3112 UPTIME_KUMA_API_KEY=synthetic-kuma-key UPTIME_KUMA_LABEL="Kuma LXC" UPTIME_KUMA_VANTAGE=internal
    UPTIME_KUMA_2_ENABLED=true UPTIME_KUMA_2_URL=http://127.0.0.1:3113 UPTIME_KUMA_2_API_KEY=synthetic-kuma-key UPTIME_KUMA_2_LABEL="Kuma HAOS" UPTIME_KUMA_2_VANTAGE=independent RECETTE_INFRA="${RECETTE_INFRA:-}"); BACKEND_CMD=(npx tsx ../scripts/recette/backend-synthetic-infra.ts)
elif [ -n "${RECETTE_SYNTHETIC:-}" ]; then
  setsid node scripts/demo/fake-prom.mjs 3109 >"$WORK/fake-prom.log" 2>&1 & PIDS+=($!)
  SYN_ENV=(PROMETHEUS_ENABLED=true PROMETHEUS_URL=http://127.0.0.1:3109); BACKEND_CMD=(npx tsx ../scripts/recette/backend-synthetic.ts)
fi
for f in fake-food fake-caldav fake-ha; do setsid node "scripts/demo/$f.mjs" >"$WORK/$f.log" 2>&1 & PIDS+=($!); done
(cd backend && exec setsid env DB_PATH="$WORK/app.db" PORT=4000 API_RATE_LIMIT_PER_MIN=100000 FINANCE_WORKER_PATH="$PWD/../finance-worker/dist/index.js" \
  JWT_SECRET=recette-secret-recette-secret-recette ADMIN_EMAIL=admin@example.invalid ADMIN_PASSWORD=admin-pass-123 \
  GROCY_ENABLED=true GROCY_URL=http://127.0.0.1:3101 GROCY_API_KEY=grocy-key MEALIE_ENABLED=true MEALIE_URL=http://127.0.0.1:3102 MEALIE_API_TOKEN=mealie-token \
  HOMEASSISTANT_ENABLED=true HOMEASSISTANT_URL=http://127.0.0.1:3103 "${SYN_ENV[@]}" "${BACKEND_CMD[@]}" >"$WORK/backend.log" 2>&1) & PIDS+=($!)
(cd frontend && exec setsid npx vite --port 5173 >"$WORK/vite.log" 2>&1) & PIDS+=($!)
for i in $(seq 1 60); do curl -fsS http://127.0.0.1:4000/api/health >/dev/null 2>&1 && curl -fsS http://127.0.0.1:5173/ >/dev/null 2>&1 && break; sleep 2; done
BASE_URL=http://127.0.0.1:4000 ADMIN_EMAIL=admin@example.invalid ADMIN_PASSWORD=admin-pass-123 node scripts/demo/seed.mjs >"$WORK/seed.log" 2>&1 || { cat "$WORK/seed.log"; exit 1; }
export RECETTE_SESSION_CACHE="$WORK/sessions.json"
export BASE_URL=http://127.0.0.1:5173 ADMIN_EMAIL=admin@example.invalid ADMIN_PASSWORD=admin-pass-123
# RECETTE_CMD: run another command against the seeded instance (e.g. the B3-02 prototypes) instead of the full archive.
if [ -n "${RECETTE_CMD:-}" ]; then bash -c "$RECETTE_CMD"; else node scripts/recette/capture.mjs --label "$LABEL"; fi
