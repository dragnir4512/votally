# VOTALLY — Procédures de sauvegarde et de restauration

Ce qui doit pouvoir être reconstruit après un incident, par ordre d'importance :

| Élément | Pourquoi c'est critique | Où |
|---|---|---|
| **Base PostgreSQL** | Votes, paiements, grand livre, billets, retraits, journal d'audit. Tout l'argent dû aux organisateurs y est tracé. | Serveur de base |
| **`PHONE_HASH_PEPPER`** | Les numéros des votants ne sont stockés que hachés avec ce poivre. Perdu ou changé : quotas de vote gratuit et anti-fraude ne reconnaissent plus personne. **Il ne se régénère pas.** | `.env` de l'API |
| Autres secrets (`JWT_SECRET`, clés Mercy Pay, Resend, SmsPro, S3) | Remplaçables chez chaque fournisseur, mais indispensables pour redémarrer vite. | `.env` de l'API |
| Bucket S3 | Photos, bannières, logos (publics) et pièces d'identité KYC (privées). | Stockage objet |
| Code | Reconstruit depuis GitHub (tag ou commit déployé). | GitHub |

## 1. Base de données

### Sauvegarde quotidienne (minimum)

```bash
# Format « custom » : compressé, restaurable table par table. Testé en phase 8 (voir §4).
pg_dump --format=custom --no-owner --file=/backups/votally-$(date +%F).dump "$DATABASE_URL"
# Conserver 14 quotidiennes + 8 hebdomadaires + 12 mensuelles, sur un stockage DISTINCT du serveur de base
# (autre fournisseur ou autre région), chiffré au repos.
find /backups -name 'votally-*.dump' -mtime +14 -delete     # après copie hors site des hebdomadaires / mensuelles
```

Exemple de tâche cron (02:30, heure de Douala) :
```
30 2 * * * votally pg_dump --format=custom --no-owner --file=/backups/votally-$(date +\%F).dump "$DATABASE_URL" && rclone copy /backups remote:votally-backups
```

### Recommandé dès l'ouverture des paiements réels

- **Restauration à un instant précis (PITR)** : archivage continu des WAL (offre « point-in-time recovery » de l'hébergeur de
  base, ou `pgBackRest` / `wal-g`). Objectif : perdre au plus quelques minutes de votes et de paiements.
- Toujours une sauvegarde manuelle **avant chaque migration** (voir [DEPLOIEMENT](DEPLOIEMENT.md) §6).

### Ce que la sauvegarde contient de sensible

Emails, téléphones des organisateurs, noms d'acheteurs, hachés des téléphones des votants, références des pièces KYC.
Les sauvegardes sont donc **chiffrées** et leur accès est limité aux personnes de l'équipe qui en ont besoin.

## 2. Secrets

- Un exemplaire chiffré du `.env` de production dans un gestionnaire de mots de passe (ou coffre de secrets) **hors du serveur**.
- `PHONE_HASH_PEPPER` y figure obligatoirement. À chaque rotation d'un autre secret, mettre à jour cet exemplaire.

## 3. Stockage S3

- Activer le **versionnage** du bucket (protection contre l'écrasement et la suppression accidentelle).
- Réplication vers une autre région ou une copie quotidienne (`rclone sync`) vers un second fournisseur.
- Le bucket reste privé ; les copies aussi.

## 4. Restauration

```bash
createdb votally_restore
pg_restore --no-owner --dbname=votally_restore /backups/votally-AAAA-MM-JJ.dump
DATABASE_URL=postgres://…/votally_restore node scripts/migrate.js status     # toutes les migrations « appliquée »
# Contrôles d'intégrité en lecture seule :
psql "postgres://…/votally_restore" -c "SELECT sum(CASE direction WHEN 'debit' THEN amount_xaf ELSE -amount_xaf END) FROM ledger_entries"   # doit valoir 0
```

Puis repointer `DATABASE_URL` de l'API vers la base restaurée, redémarrer, et relancer le rapprochement des paiements
(`npm --prefix api run payments:reconcile`) : les paiements confirmés chez Mercy Pay pendant l'incident sont rattrapés.

**Test réalisé en phase 8** (base de test locale) : `pg_dump` (376 Ko) puis `pg_restore` dans une base neuve ;
mêmes nombres d'événements, votes, billets, écritures comptables, lignes d'audit et migrations (32/32) que la base d'origine.

## 5. Exercice de restauration

Une fois par trimestre, restaurer la dernière sauvegarde sur une base jetable, exécuter les contrôles du §4, noter la durée.
Une sauvegarde jamais restaurée n'est pas une sauvegarde vérifiée.
