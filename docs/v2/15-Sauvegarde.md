# Master Dashboard — sauvegarde et restauration

Source opérationnelle CORE-07/NFR-05/07. L'essai L0-B porte sur une base SQLite fictive seulement ; aucun dispositif complet n'est livré.

Périmètre futur : base SQLite cohérente (API backup, pas copie aveugle du seul .db en WAL), paramètres et manifestes, pièces jointes ciblées, versions applicatives/migrations, secrets chiffrés, clés versionnées protégées séparément, correspondances/cursors/journal réception. Sauvegardes propres à Actual, Grocy, Mealie et HA coordonnées selon leurs contrats. Ne pas considérer un snapshot ZFS ou un appel accepté comme preuve de restauration.

Protocole proposé :
1. Choisir destination hors hôte, chiffrement, rétention, responsables et RPO/RTO avec PO ; aucune valeur arbitraire engagée.
2. Créer archive cohérente ; manifeste versions/hashes, identifiant de point de reprise et journal des opérations externes.
3. Vérifier intégrité de l'archive, accès contrôlé, disponibilité des clés de secours et absence de secrets dans les logs.
4. Restaurer dans instance vierge isolée, sorties réseau désactivées, automatisations suspendues et sessions révoquées.
5. Exécuter integrity_check, foreign_key_check, comptages, droits privés/communs et validation des références externes.
6. Tester rotation : anciennes données déchiffrables avec ancienne clé, nouvelles avec nouvelle version, restauration après perte simulée de la clé active avec procédure de secours. Ne jamais supprimer une ancienne clé tant que des sauvegardes retenues en dépendent.
7. Rapprocher les opérations déjà exécutées chez les moteurs avant reprise ; les états incertains vont à needs_review.
8. Mesurer durée et perte de données, comparer au RPO/RTO validé ; journaliser résultat et approbation de reprise.

Résultat L0-B : API backup better-sqlite3 sur base fictive ouverte en WAL ; modification après sauvegarde ; fermeture ; lecture dans un nouveau processus ; restauration dans un autre fichier ; intégrité, clés étrangères et état antérieur corrects. Preuve dans preuves/qualification-results.json. Cela ne couvre ni chiffrement, ni clés, ni moteurs externes, ni restauration complète du service.
