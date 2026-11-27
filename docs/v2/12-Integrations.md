# Master Dashboard — catalogue des intégrations

Contrat cible unique : validateConfig, testConnection, capabilities, getHealth, sync(cursor), execute(action,idempotencyKey). Version, modes lecture/écriture, dernière réussite et erreurs visibles. Secret jamais retourné ; validation SSRF commune ; délais/concurrence bornés. Écriture seulement si capacité prouvée. Aucun connecteur ci-dessous n'est qualifié sur une instance réelle par L0-B.

| Intégration | Existant Homelab / état | Configuration GUI cible | Qualification nécessaire |
|---|---|---|---|
| Docker | dockerode + socket direct | Agent, identité, cibles/actions autorisées | Aucun socket métier ; refus actions hors liste |
| Proxmox | REST, token, TLS configurable | URL, CA, token, node, cibles | Versions, statut, droits VM/LXC ; TLS valide |
| TrueNAS | REST v2 présumé | URL, CA, secret, datasets autorisés | Contrat de la version installée ; pas présumer pérennité REST |
| Prometheus | query/query_range | URL, labels, requêtes autorisées | Charge, limites séries/plage ; éviter requêtes libres au membre |
| AdGuard | Statistiques/protection | URL, identité protégée, action accordée | Session, erreur, contrôle DNS |
| NPM | Proxy hosts/certificats | URL et identité protégée | Compatibilité et expiration |
| WireGuard | Adaptateur wg-easy | URL/version/secret | Pas compatible automatiquement avec wg-quick |
| HA | État, résumé entités, actions | URL, token, entités, commandes | Énergie, choix entités, permissions ; aucune commande générique libre |
| Frigate | Config/stats/events | URL/identité selon version | Confidentialité événements/caméras |
| Zigbee2MQTT | HTTP best-effort | Capacité/version | API réellement exposée, état inconnu explicite |
| Uptime Kuma | Metrics Prometheus | URL/API key | Format métriques de la version cible |
| Docker Hub | Digests | Activation/fréquence | Quotas ; autres registries non promis |
| Discord/HA notify | Présents | Destination masquée, test, suspension | res.ok, erreurs remontées, destinations autorisées |
| Actual | À qualifier | Instance/budget/secret/portée | POC-FIN |
| Grocy | À intégrer | Instance/API key/unités/emplacements | POC-FOOD ; lots et journal |
| Mealie | À intégrer | Instance/API key/household | POC-FOOD ; versions routes et listes |
| Apple CalDAV | À qualifier | Compte délégué/calendriers/mode | POC-CAL ; lecture d'abord |

Bootstrap peut demander des variables techniques initiales. Toute reconnexion, changement de fréquence, de module, de portée ou d'entité relève ensuite de l'interface graphique (NFR-02). Installer des services depuis le portail est hors L1/L2 ; connecter les services existants suffit.
