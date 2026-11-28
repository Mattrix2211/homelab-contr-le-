# shellcheck shell=bash
# Shared helpers for install.sh / update.sh / rollback.sh / smoke.sh (sourced, never executed).
ENVF=".env"; PROJECT=""

die() { echo "ERROR: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "missing command: $1"; }
envget() { [ -f "$ENVF" ] && grep -E "^$1=" "$ENVF" | tail -1 | cut -d= -f2- || true; }

# Resolve project/profiles from the env file, then expose dc() = docker compose bound to THIS installation.
init_compose() {
  [ -f "$ENVF" ] || die "$ENVF not found (run scripts/install.sh first)"
  PROJECT="$(envget COMPOSE_PROJECT_NAME)"; PROJECT="${PROJECT:-master-dashboard}"
  PROFILE_ARGS=""; FILE_ARGS=""
  # Optional overlay: attach the web container to the network of an existing reverse proxy (NPM in Docker)
  [ -z "$(envget PROXY_NETWORK)" ] || FILE_ARGS="-f docker-compose.yml -f docker-compose.proxy-network.yml"
  for p in $(echo "$(envget COMPOSE_PROFILES)" | tr ',' ' '); do PROFILE_ARGS="$PROFILE_ARGS --profile $p"; done
}
# shellcheck disable=SC2086
dc() { docker compose --env-file "$ENVF" $FILE_ARGS -p "$PROJECT" $PROFILE_ARGS "$@"; }

public_url() {
  local u; u="$(envget PUBLIC_URL)"
  if [ -n "$u" ]; then echo "$u"; return; fi
  echo "http://127.0.0.1:$(envget WEB_PORT || echo 8080)" | sed 's/:$/:8080/'
}

# The passphrase protecting backup archives lives OUTSIDE backups/ and outside git (secrets/ is ignored, mode 600).
pass_file() { echo "secrets/backup-passphrase.${PROJECT}"; }
ensure_passphrase() {
  local f; f="$(pass_file)"
  mkdir -p secrets; chmod 700 secrets
  if [ ! -s "$f" ]; then
    ( umask 077; if command -v openssl >/dev/null 2>&1; then openssl rand -hex 24; else head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; fi > "$f" )
    echo "Backup passphrase created: $f  (keep a copy OUTSIDE this machine: archives cannot be opened without it)" >&2
  fi
  chmod 600 "$f"
}
# Run the backup CLI inside the backend container; the passphrase goes through stdin only.
backup_cli() { local f; f="$(pass_file)"; dc exec -T backend sh -c "node dist/cli/backup.js $*" < "$f"; }
backup_cli_nopass() { dc exec -T backend node dist/cli/backup.js "$@"; }

wait_services_healthy() {
  local tries="${1:-80}" i out bad
  for i in $(seq 1 "$tries"); do
    out="$(dc ps --format '{{.Service}} {{.State}} {{.Health}}' 2>/dev/null || true)"
    bad="$(echo "$out" | awk 'NF>=2 && !($2=="running" && ($3=="healthy" || $3=="")) {print $1"="$2"/"$3}')"
    [ -n "$out" ] && [ -z "$bad" ] && return 0
    sleep 3
  done
  echo "Services not healthy: ${bad:-none listed}" >&2; return 1
}
