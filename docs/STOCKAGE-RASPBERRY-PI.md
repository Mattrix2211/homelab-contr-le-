# Raspberry Pi : « /etc/hosts » et « /tmp » à 87,4 % — ce qui est établi, ce qui ne l'est pas

Observé en lecture seule sur l'installation réelle (`GET /api/capacity`, V3 déployée, 23/12/2026 00:34 UTC).

| | `/etc/hosts` | `/tmp` |
|---|---|---|
| Périphérique | `/dev/mmcblk0p7` (partition de carte SD / eMMC) | `/dev/zram2` (bloc compressé en mémoire) |
| Système de fichiers | ext4 | ext4 |
| Autres points de montage du même périphérique | `/etc/hostname`, `/etc/sysctl.d`, `/etc/modprobe.d`, `/etc/modules-load.d` | aucun |
| Utilisation | 87,4 % | 87,4 % |
| Historique analysé | 30 j, 609 points | 30 j, 609 points |
| Pente / j, R², prévision | 0,089 %/j, 0,77, plein dans 141,7 j (120–163) | **strictement identiques** |
| Source | node_exporter via Prometheus (`node_filesystem_*`) | idem |
| Taille en octets | non exposée par la V3 | non exposée par la V3 |

## Conclusion
- **Établi** : la saturation est réelle pour la partition `mmcblk0p7` : 87,4 %, en hausse lente et régulière (≈ 0,09 point par jour).
- **Non établi, et même peu crédible** : que `/tmp` soit un second espace distinct. Deux supports physiquement différents (carte SD et mémoire compressée) n'ont pas, sur 30 jours et 609 points, la même pente, le même R² et la même prévision. Le plus probable est que la **même mesure soit vue deux fois** (point de montage lié, ou libellé de périphérique erroné d'une des deux séries). Mon affirmation de la veille (« deux véritables partitions ») était trop forte : elle reposait sur les seuls libellés, pas sur les tailles.
- **Ce que corrige la V4** : les tailles/octets libres sont lus (`node_filesystem_size_bytes`, `…_avail_bytes`). Deux systèmes de fichiers de même type, même taille et même espace libre sont fusionnés en une ligne (l'autre point de montage est conservé dans « aussi monté sur »). Si les tailles diffèrent, ils restent **deux lignes** : aucune saturation réelle n'est masquée, et un seuil dépassé par l'un reste alerté.
- **À vérifier après mise à jour** (rien à faire avant) : *Supervision › Capacité › Raspberry Pi* doit montrer soit une seule ligne « partition système mmcblk0p7 » avec « aussi monté sur /tmp », soit deux lignes de tailles différentes. Dans les deux cas, l'alerte à 87 % sur `mmcblk0p7` subsiste (seuil 80 %).
- **Côté Raspberry Pi** (je n'y ai pas touché) : 87 % d'une partition de données HAOS appelle une vérification (sauvegardes locales, médias, journaux, base de l'enregistreur).
