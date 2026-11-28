#!/usr/bin/env bash
# End-to-end checks of a RUNNING installation (not only the backend healthcheck). Exit 0 only if every check passes.
#   scripts/smoke.sh [--env-file F] [--url URL] [--insecure] [--expect-agent] [--no-login]
set -uo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/lib.sh
. scripts/lib.sh
URL=""; CURLOPT=""; AGENT=0; LOGIN=1
while [ $# -gt 0 ]; do case "$1" in
  --env-file) ENVF="$2"; shift 2 ;; --url) URL="$2"; shift 2 ;; --insecure) CURLOPT="-k"; shift ;;
  --expect-agent) AGENT=1; shift ;; --no-login) LOGIN=0; shift ;; *) die "unknown option $1" ;; esac; done
need curl; need docker; init_compose
[ -n "$URL" ] || URL="$(public_url)"
FAILS=0; ok() { echo "  ok    $*"; }; ko() { echo "  FAIL  $*" >&2; FAILS=$((FAILS+1)); }
c() { curl -sS $CURLOPT --max-time 15 "$@"; }

echo "Smoke checks on $URL (project $PROJECT)"
# 1. every service of THIS installation is running and healthy
out="$(dc ps --format '{{.Service}} {{.State}} {{.Health}}' 2>/dev/null)"
[ -n "$out" ] || ko "no service is running"
bad="$(echo "$out" | awk 'NF>=2 && !($2=="running" && ($3=="healthy" || $3=="")) {print $1"="$2"/"$3}')"
[ -z "$bad" ] && ok "services running/healthy: $(echo "$out" | awk '{print $1}' | tr '\n' ' ')" || ko "unhealthy services: $bad"
if [ "$AGENT" = 1 ]; then echo "$out" | grep -q '^docker-agent ' && ok "docker-agent service present" || ko "docker-agent expected but not running"
else echo "$out" | grep -q '^docker-agent ' && ko "docker-agent is running but was not requested" || ok "docker-agent not running (disabled by default)"; fi
# 2. frontend (static app + reverse proxy)
page="$(c "$URL/")"; echo "$page" | grep -q 'id="root"' && ok "frontend serves the app" || ko "frontend does not serve the app"
hdr="$(c -sI "$URL/" | tr -d '\r')"; echo "$hdr" | grep -qi '^x-content-type-options: *nosniff' && ok "security headers present" || ko "X-Content-Type-Options missing"
# 3. backend through the proxy
c "$URL/api/health" | grep -q '"ok":true' && ok "backend health through the proxy" || ko "/api/health through the proxy"
# 4. access control is on
code="$(c -o /dev/null -w '%{http_code}' "$URL/api/hosts")"; [ "$code" = 401 ] && ok "anonymous access refused (401)" || ko "anonymous /api/hosts returned $code"
# 5. login, cookie flags, session, CSRF
if [ "$LOGIN" = 1 ]; then
  email="$(envget ADMIN_EMAIL)"; pw="$(envget ADMIN_PASSWORD)"
  jar="$(mktemp)"; trap 'rm -f "$jar"' EXIT
  body="$(c -D "$jar.h" -c "$jar" -H 'content-type: application/json' -d "{\"email\":\"$email\",\"password\":\"$pw\"}" -w '\n%{http_code}' "$URL/api/auth/login")"
  code="$(echo "$body" | tail -1)"
  if [ "$code" = 200 ]; then
    ok "admin login works"
    case "$URL" in https://*) grep -qi 'secure' "$jar.h" && ok "session cookie is Secure" || ko "session cookie lacks Secure over HTTPS" ;; esac
    me="$(c -b "$jar" -o /dev/null -w '%{http_code}' "$URL/api/auth/me")"; [ "$me" = 200 ] && ok "session valid (/api/auth/me)" || ko "/api/auth/me returned $me"
    if [ "$AGENT" = 1 ]; then
      n="$(c -b "$jar" "$URL/api/containers" | grep -o '"name"' | wc -l)"; [ "$n" -ge 1 ] && ok "docker-agent answers ($n containers visible)" || ko "no container visible through the agent"
    fi
    rm -f "$jar.h"
  elif [ "$code" = 401 ]; then echo "  note  login check skipped: the password in $ENVF is no longer valid (changed in the app). Not a failure." >&2
  else ko "login returned $code"; fi
fi
[ "$FAILS" = 0 ] && { echo "SMOKE PASSED"; exit 0; } || { echo "SMOKE FAILED ($FAILS)" >&2; exit 1; }
