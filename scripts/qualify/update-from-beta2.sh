#!/usr/bin/env bash
# REAL update path: a beta 2 installation (commit 20b2a94, built from that commit's own sources, its own install.sh, behind an external
# "npm_proxy"-style network, Docker agent on, FICTIONAL data) is updated to THIS revision with the one-command bootstrap, then rolled back.
# Needs the full git history and a Docker daemon. Only disposable containers/networks named mdb2-* / npm_proxy_ci are created and removed.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/../.." && pwd)"; BETA2="${BETA2_REV:-20b2a94}"; TARGET="$(git -C "$SRC" rev-parse HEAD)"
PROJ=mdb2; PORT=18090; NET=npm_proxy_ci; W="$(dirname "$SRC")/squale-beta2-$$"
cleanup() { docker ps -aq --filter "label=com.docker.compose.project=$PROJ" | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker volume ls -q --filter "label=com.docker.compose.project=$PROJ" | xargs -r docker volume rm >/dev/null 2>&1 || true
  docker rm -f mdb2-free >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true
  git -C "$SRC" worktree remove --force "$W" >/dev/null 2>&1 || true; }
trap cleanup EXIT
step() { echo; echo "=== $*"; }
ko() { echo "FAIL: $*" >&2; exit 1; }
. "$SRC/scripts/qualify/ci-api.sh"

step "beta 2 checkout ($BETA2) and install with ITS OWN scripts (agent on, external proxy network)"
git -C "$SRC" worktree add --detach "$W" "$BETA2" >/dev/null
docker network create "$NET" >/dev/null
docker run -d --name mdb2-free alpine:3.20 sleep 3600 >/dev/null
cd "$W"
grep -q -- "--rev" scripts/update.sh && ko "the beta 2 update.sh already knows --rev: nothing to bootstrap"
scripts/install.sh --proxy "http://127.0.0.1:$PORT" --proxy-network "$NET" --docker-agent --agent-scope 'mdb2-*' --project "$PROJ" --port "$PORT" --env-file .env.beta
EMAIL="$(grep ^ADMIN_EMAIL= .env.beta | cut -d= -f2-)"; PW="$(grep ^ADMIN_PASSWORD= .env.beta | cut -d= -f2-)"; URL="http://127.0.0.1:$PORT"
ENVSUM="$(sha256sum .env.beta | cut -d' ' -f1)"; PASSSUM="$(sha256sum "secrets/backup-passphrase.$PROJ" | cut -d' ' -f1)"; B2REV="$(git rev-parse HEAD)"

step "beta 2 data (fictional): a task, a cockpit layout, a second household member"
api_login "$URL" "$EMAIL" "$PW"
HH="$(api GET /households/me | jget 'd["households"][0]["id"]')"
api PUT "/households/$HH/modules/organization" '{"enabled":true}' >/dev/null
SPACE="$(api GET /org/spaces | jget '[s for s in d["spaces"] if s["kind"]=="common"][0]["spaceId"]')"
api POST "/org/$SPACE/tasks" '{"title":"T-BETA2-DATA"}' >/dev/null
api POST /preferences/cockpit-layout '{"layout":[{"id":"global-state","visible":true},{"id":"machines","visible":false}]}' >/dev/null
api GET /preferences/cockpit-layout | grep -q machines
! api GET /administration/protections >/dev/null 2>&1 || ko "beta 2 already has the protections endpoint"

step "pre-update checks from the target, read-only, then the ONE-COMMAND update"
git show "$TARGET:scripts/bootstrap-update.sh" | bash -s -- --env-file .env.beta --rev "$TARGET" --check-only
git show "$TARGET:scripts/bootstrap-update.sh" | bash -s -- --env-file .env.beta --rev "$TARGET"
[ "$(git rev-parse HEAD)" = "$TARGET" ] || ko "checkout is not at the target revision"

step "after the update: same credentials, same data, same secrets, new code"
api_login "$URL" "$EMAIL" "$PW"                                    # same admin password: nothing regenerated
api GET "/org/$SPACE/tasks" | grep -q T-BETA2-DATA || ko "task lost"
api GET /preferences/cockpit-layout | grep -q '"machines"' || ko "cockpit layout lost"
api GET /administration/protections >/dev/null || ko "target code is not running (protections endpoint missing)"
[ "$(sha256sum .env.beta | cut -d' ' -f1)" = "$ENVSUM" ] || ko ".env.beta was modified"
[ "$(sha256sum "secrets/backup-passphrase.$PROJ" | cut -d' ' -f1)" = "$PASSSUM" ] || ko "backup passphrase was modified"
grep -q "^PROXY_NETWORK=$NET" .env.beta || ko "proxy network setting lost"
docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$PROJ-frontend-1" | grep -q "$NET" || ko "web container left the external proxy network"
docker run --rm --network "$NET" curlimages/curl:8.10.1 -fsS "http://$PROJ-web/api/health" >/dev/null || ko "app not reachable by name from the proxy network"
docker ps --format '{{.Names}}' | grep -q "$PROJ-docker-agent-1" || ko "Docker agent not running after the update"
sleep 12; LIST="$(api GET /containers)"
echo "$LIST" | python3 -c "
import json,sys
d=json.load(sys.stdin)['containers']; b=[c for c in d if c['name'].lstrip('/').startswith('$PROJ-backend')]
assert b and b[0].get('guard',{}).get('kind')=='protected', 'backend not protected after update: %r' % b
a=[c for c in d if 'agent' in c['name']]; assert a and a[0].get('guard'), 'agent not protected'
" || ko "Squale's own containers are not protected after the update"
ARCH="$(ls backups/md-*.mdbak | head -1)"; [ "$(cat "$ARCH.rev")" = "$B2REV" ] || ko "the pre-update archive does not point at the beta 2 revision"
[ "$(stat -c %a "$ARCH")" = 600 ] || ko "archive permissions"
! grep -aq T-BETA2-DATA "$ARCH" || ko "archive is not encrypted"

step "work after the update, then ROLLBACK to the beta 2 archive (code and data)"
api POST "/org/$SPACE/tasks" '{"title":"T-AFTER-UPDATE"}' >/dev/null
scripts/rollback.sh --yes --env-file .env.beta "$ARCH"
[ "$(git rev-parse HEAD)" = "$B2REV" ] || ko "rollback did not return the code to beta 2"
api_login "$URL" "$EMAIL" "$PW"
T="$(api GET "/org/$SPACE/tasks")"; echo "$T" | grep -q T-BETA2-DATA || ko "beta 2 data missing after rollback"; ! echo "$T" | grep -q T-AFTER-UPDATE || ko "post-update data still present after rollback"
! api GET /administration/protections >/dev/null 2>&1 || ko "still running the target code after rollback"
[ "$(sha256sum .env.beta | cut -d' ' -f1)" = "$ENVSUM" ] || ko ".env.beta modified by the rollback"
ls backups/pre-rollback-md-*.mdbak >/dev/null

step "update again (resume path), pinned: the second bootstrap works from the rolled-back beta 2 checkout"
git show "$TARGET:scripts/bootstrap-update.sh" | bash -s -- --env-file .env.beta --rev "$TARGET"
api_login "$URL" "$EMAIL" "$PW"; api GET "/org/$SPACE/tasks" | grep -q T-BETA2-DATA || ko "data lost on the second update"
echo; echo "PASS: beta 2 -> $TARGET -> rollback -> update, data and secrets intact"
