#!/usr/bin/env bash
# Qualification de la PROTECTION DE SQUALE sur une vraie installation Docker, ISOLÉE ET JETABLE (projets pq*, ports 1809x, conteneurs fictifs pqfree-*).
# Ne touche à rien d'autre : ni socket d'une autre pile, ni conteneur hors du motif pq*. À lancer sur un hôte de test / un runner CI, JAMAIS sur le Homelab.
#
# Pour ne PAS dépendre des motifs de noms de l'agent (*backend*, *docker-agent*), ils sont neutralisés (AGENT_PROTECTED_CONTAINERS) :
# ce sont l'identité du conteneur, l'étiquette com.squale.role et la pile Compose qui doivent protéger Squale.
#   Variante 1 : installation standard (nom d'hôte = identifiant du conteneur)
#   Variante 2 : nom d'hôte personnalisé (hostname: du Compose)
#   Variante 3 : nom d'hôte personnalisé ET étiquettes retirées (ancien fichier Compose) : reste la pile / l'agent
set -uo pipefail
cd "$(dirname "$0")/../.."
. scripts/qualify/ci-api.sh
FAILS=0; TOTAL=0
ok() { TOTAL=$((TOTAL+1)); if [ "$1" = 0 ]; then echo "PASS  $2"; else FAILS=$((FAILS+1)); echo "FAIL  $2"; fi; }
running() { [ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null)" = true ]; }
started() { docker inspect -f '{{.State.StartedAt}}' "$1" 2>/dev/null; }
cleanup() { for p in pqp pqh pqn; do docker ps -aq --filter "label=com.docker.compose.project=$p" | xargs -r docker rm -f >/dev/null 2>&1; docker volume ls -q --filter "label=com.docker.compose.project=$p" | xargs -r docker volume rm >/dev/null 2>&1; docker network rm "${p}_hcc-net" >/dev/null 2>&1; done; docker rm -f pqfree-a pqfree-b >/dev/null 2>&1; rm -f .env.pqp .env.pqh .env.pqn pq-override-*.yml; }
trap cleanup EXIT
cleanup

for n in pqfree-a pqfree-b; do docker run -d --name "$n" alpine:3.20 sleep 3600 >/dev/null; done

agent_act() {   # <backend container> <ref> <action> -> "<status> <body>", through the REAL agent protocol (signed), from inside the backend container
  docker exec "$1" node -e '
const c=require("node:crypto");const [ref,action]=process.argv.slice(1);
const path=`/v1/containers/${encodeURIComponent(ref)}/actions`;const body=JSON.stringify({action});
const ts=String(Date.now()),nonce=c.randomBytes(8).toString("hex");
const sig=c.createHmac("sha256",process.env.DOCKER_AGENT_KEY).update(["POST",path,ts,nonce,c.createHash("sha256").update(body).digest("hex")].join("\n")).digest("hex");
fetch(process.env.DOCKER_AGENT_URL+path,{method:"POST",headers:{"x-agent-ts":ts,"x-agent-nonce":nonce,"x-agent-sig":sig,"content-type":"application/json"},body}).then(async r=>console.log(r.status,await r.text())).catch(e=>console.log("ERR",e.message))' "$2" "$3"
}

variant() {   # <label> <project> <port> <override-file|-> 
  local label="$1" P="$2" PORT="$3" OV="$4" ENVF=".env.$2" CF=(-f docker-compose.yml)
  [ "$OV" = "-" ] || CF+=(-f "$OV")
  echo; echo "=== $label (projet $P) ==="
  if [ "$OV" = "-" ]; then
    scripts/install.sh --docker-agent --agent-scope "$P-*,pqfree-*" --project "$P" --port "$PORT" --env-file "$ENVF" >/dev/null 2>&1 || { echo "install failed"; docker compose --env-file "$ENVF" -p "$P" logs --tail 30 2>&1 | tail -30; ok 1 "installation $label"; return; }
    echo "AGENT_PROTECTED_CONTAINERS=zz-matches-nothing" >> "$ENVF"
    docker compose --env-file "$ENVF" -p "$P" up -d >/dev/null 2>&1
  else
    cp .env.pqp "$ENVF"; sed -i "s/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=$P/; s/^WEB_PORT=.*/WEB_PORT=$PORT/; s/^AGENT_ALLOWED_CONTAINERS=.*/AGENT_ALLOWED_CONTAINERS=$P-*,pqfree-*/" "$ENVF"
    docker compose --env-file "$ENVF" -p "$P" "${CF[@]}" --profile docker-agent up -d >/dev/null 2>&1 || { ok 1 "démarrage $label"; return; }
  fi
  local B="$P-backend-1" F="$P-frontend-1" A="$P-docker-agent-1"
  for i in $(seq 1 60); do running "$B" && docker exec "$B" node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null && break; sleep 2; done
  ok $(running "$B" && echo 0 || echo 1) "$label : la pile est démarrée"
  local EMAIL PW; EMAIL="$(grep ^ADMIN_EMAIL= "$ENVF" | cut -d= -f2-)"; PW="$(grep ^ADMIN_PASSWORD= "$ENVF" | cut -d= -f2-)"
  api_login "http://127.0.0.1:$PORT" "$EMAIL" "$PW"
  sleep 14   # première collecte Docker (boucle 10 s) puis mise à jour des gardes
  local LIST; LIST="$(api GET /containers)"
  local STATUS; STATUS="$(api GET /administration/protections | jget 'd["identity"]["status"]')"
  echo "  reconnaissance de Squale : $STATUS"
  ok $([ "$STATUS" = identified ] || [ "$STATUS" = stack ] && echo 0 || echo 1) "$label : Squale se reconnaît ($STATUS)"
  for n in "$B" "$F" "$A"; do
    local g; g="$(echo "$LIST" | python3 -c "import json,sys; d=json.load(sys.stdin)['containers']; print(next((c.get('guard',{}).get('kind','') for c in d if c['name']=='$n'),'absent'))")"
    ok $([ "$g" = protected ] && echo 0 || echo 1) "$label : l'interface reçoit « protégé » pour $n ($g)"
  done
  # 1) API directe, sous toutes les formes de référence : nom, identifiant court, identifiant complet, préfixe
  for n in "$B" "$F" "$A"; do
    local S0; S0="$(started "$n")"; local full; full="$(docker inspect -f '{{.Id}}' "$n")"
    for ref in "$n" "$(echo "$n" | tr a-z A-Z)" "${full:0:12}" "$full" "${full:0:20}"; do
      for act in stop restart pause; do
        api POST "/containers/$ref/actions" "{\"action\":\"$act\"}" >/dev/null 2>&1; code="$API_CODE"
        if [ "$code" = 409 ] || [ "$code" = 404 ]; then :; else ok 1 "$label : $act $n via $ref a été ACCEPTÉ ($code)"; fi
      done
    done
    ok $(running "$n" && [ "$S0" = "$(started "$n")" ] && echo 0 || echo 1) "$label : $n est resté démarré, sans redémarrage, après 15 tentatives d'API"
  done
  # 2) agent Docker, protocole réel signé (ce que ferait un backend compromis ou une version future)
  for n in "$B" "$F" "$A"; do
    for act in stop restart pause; do
      out="$(agent_act "$B" "$n" "$act")"; case "$out" in 403*) ;; *) ok 1 "$label : l'AGENT a accepté $act sur $n ($out)";; esac
    done
    ok $(running "$n" && echo 0 || echo 1) "$label : $n toujours démarré après les appels directs à l'agent"
  done
  # 3) un conteneur jetable ordinaire reste pilotable, et le démarrage n'est jamais bloqué
  local FA; FA="$(echo "$LIST" | python3 -c "import json,sys; d=json.load(sys.stdin)['containers']; print(next((c['id'] for c in d if c['name']=='pqfree-a'),''))")"
  ok $([ -n "$FA" ] && echo 0 || echo 1) "$label : le conteneur jetable est dans l'inventaire"
  api POST "/containers/$FA/actions" '{"action":"stop"}' >/dev/null 2>&1; ok $([ "$API_CODE" = 200 ] && ! running pqfree-a && echo 0 || echo 1) "$label : arrêt d'un conteneur jetable ordinaire accepté et effectif"
  api POST "/containers/$FA/actions" '{"action":"start"}' >/dev/null 2>&1; ok $([ "$API_CODE" = 200 ] && running pqfree-a && echo 0 || echo 1) "$label : redémarrage (start) du conteneur jetable"
  # 4) automatisation / action rapide : refusées dès la création
  api POST /quick-actions "{\"label\":\"x\",\"actionKey\":\"container.restart\",\"target\":\"$F\"}" >/dev/null 2>&1; ok $([ "$API_CODE" = 409 ] && echo 0 || echo 1) "$label : action rapide sur $F refusée à la création ($API_CODE)"
  # 5) recréation du conteneur : nouvel identifiant, même protection
  local OLD; OLD="$(docker inspect -f '{{.Id}}' "$F")"
  docker compose --env-file "$ENVF" -p "$P" "${CF[@]}" --profile docker-agent up -d --force-recreate frontend >/dev/null 2>&1
  sleep 14; LIST="$(api GET /containers)"
  NEWID="$(docker inspect -f '{{.Id}}' "$F")"; ok $([ "$NEWID" != "$OLD" ] && echo 0 || echo 1) "$label : le frontend a bien été recréé (nouvel identifiant)"
  g="$(echo "$LIST" | python3 -c "import json,sys; d=json.load(sys.stdin)['containers']; print(next((c.get('guard',{}).get('kind','') for c in d if c['name']=='$F'),'absent'))")"
  ok $([ "$g" = protected ] && echo 0 || echo 1) "$label : après recréation le frontend reste protégé ($g)"
  api POST "/containers/${OLD:0:12}/actions" '{"action":"stop"}' >/dev/null 2>&1; ok $([ "$API_CODE" = 409 ] || [ "$API_CODE" = 404 ] && running "$F" && echo 0 || echo 1) "$label : l'ancien identifiant périmé est refusé ($API_CODE)"
  # 6) agent indisponible quelques secondes : la protection tient (dernier inventaire connu), puis reprise
  docker stop "$A" >/dev/null 2>&1; sleep 12
  api POST "/containers/$F/actions" '{"action":"stop"}' >/dev/null 2>&1; ok $([ "$API_CODE" != 200 ] && running "$F" && echo 0 || echo 1) "$label : agent indisponible : aucun arrêt possible du frontend ($API_CODE)"
  docker start "$A" >/dev/null 2>&1; sleep 14
  ok $(running "$B" && running "$F" && running "$A" && echo 0 || echo 1) "$label : toute la pile Squale est restée active du début à la fin"
}

variant "Variante 1, installation standard" pqp 18095 -
cat > pq-override-host.yml <<'YML'
services:
  backend:
    hostname: nom-hote-personnalise
  frontend:
    hostname: web-perso
YML
variant "Variante 2, nom d'hôte personnalisé" pqh 18096 pq-override-host.yml
cat > pq-override-nolabel.yml <<'YML'
services:
  backend:
    hostname: nom-hote-personnalise
    labels:
      com.squale.role: ""
  frontend:
    labels:
      com.squale.role: ""
  docker-agent:
    labels:
      com.squale.role: ""
YML
variant "Variante 3, nom d'hôte personnalisé et sans étiquettes (ancien Compose)" pqn 18097 pq-override-nolabel.yml
echo; echo "Bilan : $((TOTAL-FAILS))/$TOTAL contrôles réussis"
[ "$FAILS" = 0 ]
