# Master Dashboard — licences et dépendances

Registre d'audit, non avis juridique ni inventaire exhaustif des transitives. Avant incorporation : enregistrer version, URL, licence, attribution et modifications ; produire le SBOM depuis les lockfiles qualifiés. Les licences doivent être revérifiées sur la version effectivement embarquée.

| Composant | Référence / licence repérée | Réutilisation et limite |
|---|---|---|
| Homelab | Commit a1a9ae87c689ee7fd372c90b2542006665bca77e ; pas de LICENSE repéré | Dépôt privé du PO ; ne pas présumer une autorisation publique de redistribution |
| BonApp amont | [LICENSE](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/LICENSE), MIT ; commit 032600d | Reprendre logique/tests en conservant notice et copyright ; pas de garantie sur fork privé |
| Grocy | [Licence officielle](https://github.com/grocy/grocy/blob/master/LICENSE), MIT | Moteur séparé conservé ; version déployée inconnue |
| Mealie | [Licence officielle](https://github.com/mealie-recipes/mealie/blob/mealie-next/LICENSE), AGPL-3.0 | Préférer API séparée ; modifications/distribution et accès réseau à examiner avant incorporation de code |
| Actual | [Licence officielle](https://github.com/actualbudget/actual/blob/master/LICENSE.txt), MIT | Candidat SDK/moteur ; figer versions du POC |
| React, Express, better-sqlite3, Vite, TanStack Query | Licences déclarées MIT dans écosystème/manifestes | Lockfile + notices à inventorier avant distribution |
| SQLite | Domaine public amont | Distinguer moteur SQLite du binding better-sqlite3 MIT |
| Home Assistant Core | Apache-2.0 amont | Intégration API ; ne pas embarquer son UI |
| Code stock / Grocy-Mealie personnalisé | URL, version et licence inconnues | Aucun code repris ; point PO-11 |

Stack Homelab déclarée : Node >=20, React ^18.3.1, Router ^6.26.1, Express ^4.19.2, TypeScript ^5.5.4, Vite ^5.4.1, better-sqlite3 ^11.3.0 (résolu 11.10.0). Vite installé 5.4.21. Dépendances backend : dockerode, undici, ws, zod, bcryptjs, cookie-parser, rate-limit, dotenv ; pino présent ne prouve pas une journalisation effective. Les valeurs avec ^ sont des plages, pas des versions réellement déployées.

BonApp package 1.6.7 déclare React 19.3.1, Router 7.18.4, Tailwind 4, Vite 8.2, TypeScript ~6 et Radix. Installation/exécution non réalisées. Ne pas ajouter cette stack graphique au socle React 18 pour importer une page : extraire domaine/adaptateur, réécrire la présentation avec les composants communs.

Pas de scan CVE complet exécuté ni de conformité globale attestée. La maintenance de Node et la compatibilité native sont analysées dans 20. Le changement de nom du produit ne change ni auteurs ni notices des éléments réutilisés.
