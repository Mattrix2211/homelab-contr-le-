# shellcheck shell=bash
# Tiny API helper for the CI installation qualification (sourced). Only fictional data.
#   api_login URL EMAIL PASSWORD     -> sets API_URL, JAR, CSRF
#   api METHOD PATH [JSON]           -> prints body; returns non-zero on HTTP >= 400 (status in API_CODE)
api_login() {
  API_URL="$1"; JAR="$(mktemp)"
  local r; r="$(curl -sS -k -c "$JAR" -H 'content-type: application/json' -d "{\"email\":\"$2\",\"password\":\"$3\"}" "$API_URL/api/auth/login")"
  CSRF="$(echo "$r" | python3 -c 'import json,sys; print(json.load(sys.stdin)["csrfToken"])')"
}
api() {
  local m="$1" p="$2" b="${3:-}" out
  out="$(mktemp)"
  if [ -n "$b" ]; then API_CODE="$(curl -sS -k -o "$out" -w '%{http_code}' -X "$m" -b "$JAR" -H "x-csrf-token: $CSRF" -H 'content-type: application/json' -d "$b" "$API_URL/api$p")"
  else API_CODE="$(curl -sS -k -o "$out" -w '%{http_code}' -X "$m" -b "$JAR" -H "x-csrf-token: $CSRF" "$API_URL/api$p")"; fi
  cat "$out"; rm -f "$out"; [ "$API_CODE" -lt 400 ]
}
jget() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }
