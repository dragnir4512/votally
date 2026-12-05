# VOTALLY — Procédure de déploiement

> **Production retenue : Render.** Suivre [DEPLOIEMENT_RENDER.md](DEPLOIEMENT_RENDER.md) et [`render.production.yaml`](../render.production.yaml).
> La procédure ci-dessous (serveur classique) reste valable pour une préproduction ou un autre hébergeur.

> Rien n'a encore été déployé en production réelle. Cette procédure a été suivie de bout en bout sur un serveur de test
> (base PostgreSQL 16 neuve, API en mode développement, site en build de production) lors de la phase 8.
> Les étapes marquées **(prod)** n'ont pas pu être exécutées : elles demandent les comptes réels (domaine, Mercy Pay live,
> Resend, SmsPro, S3).

## 1. Architecture cible

```
Internet ──HTTPS──► Reverse proxy (Caddy / Nginx, certificat *.votally.com + votally.com)
                      ├── votally.com, www, *.votally.com, domaines personnalisés ──► Site Next.js  :3001
                      └── api.votally.com (webhooks Mercy Pay uniquement)          ──► API Node.js   :3000
Site Next.js ──/api/... (réseau privé)──► API ──► PostgreSQL 16 (pgcrypto)
                                         ├──► Stockage S3 privé (photos, pièces KYC)
                                         ├──► Mercy Pay (paiements, retraits)   ├──► Resend (emails)   └──► SmsPro (SMS)
```

- Le navigateur ne parle qu'au site : `/api/...` est réécrit vers `API_URL` côté serveur. L'API n'a besoin d'être publique
  **que pour `/webhooks/payments/mercypay`** (on peut restreindre le reste au réseau privé).
- `TRUST_PROXY_HOPS` = nombre de proxys réellement devant l'API (ex. Cloudflare + Nginx = 2).
- Tâches de fond intégrées à l'API (une seule instance suffit à les porter) : expiration des commandes en attente (1 min),
  rapprochement des paiements Mercy Pay (3 min), suivi des retraits (1 min).

## 2. Prérequis

| Élément | Version / remarque |
|---|---|
| Node.js | 22 LTS ou 24 (CI : 24). API : ≥ 20.6 ; site : ≥ 18.18. |
| PostgreSQL | 16, extensions `citext` et `pgcrypto` (créées par les migrations 001 et 023 : l’utilisateur doit pouvoir les créer, ou un administrateur les crée avant). |
| DNS | `votally.com`, `www`, enregistrement **wildcard** `*.votally.com`, `api.votally.com`. |
| TLS | Certificat wildcard (validation DNS) ou Caddy « on-demand TLS » pour les domaines personnalisés vérifiés. |
| Comptes | Mercy Pay (clé **live** + webhook), Resend (domaine vérifié), SmsPro (Sender ID approuvé), stockage S3 (bucket privé). |

## 3. Première installation

```bash
git clone https://github.com/dragnir4512/votally.git && cd votally
git checkout <tag ou commit validé>

# 1. Configuration (voir docs/ENVIRONNEMENT.md)
cp .env.example .env && chmod 600 .env          # remplir toutes les lignes [SECRET], NODE_ENV=production
cp web/.env.example web/.env.local               # NEXT_PUBLIC_DEV_MOCK=0, NEXT_PUBLIC_ROOT_DOMAIN=votally.com

# 2. Dépendances (versions figées par les package-lock.json)
npm ci && npm ci --prefix api && npm ci --prefix web

# 3. Base de données
node scripts/migrate.js up                       # applique 001 → 032 dans l'ordre ; idempotent
node scripts/migrate.js status
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/invariants.sql   # À FAIRE SUR UNE BASE DE TEST UNIQUEMENT (crée des données)

# 4. Vérifications avant mise en ligne (sur une base de test, jamais sur la production)
npm --prefix api run typecheck && npm --prefix api test
npm --prefix web run typecheck && npm --prefix web test

# 5. Build du site (NEXT_PUBLIC_* figées à ce moment)
npm --prefix web run build

# 6. Premier administrateur
DATABASE_URL=... node scripts/make-admin.mjs <email>   # compte déjà inscrit ; devient super_admin
```

### Services (exemple systemd)

```ini
# /etc/systemd/system/votally-api.service
[Service]
WorkingDirectory=/srv/votally/api
ExecStart=/usr/bin/npm start                 # tsx --env-file=../.env src/server.ts
Restart=always
User=votally
[Install]
WantedBy=multi-user.target

# /etc/systemd/system/votally-web.service
[Service]
WorkingDirectory=/srv/votally/web
EnvironmentFile=/srv/votally/web/.env.local
ExecStart=/usr/bin/npm start                 # next start -p 3001
Restart=always
User=votally
```

L'API refuse de démarrer si la configuration de production est incomplète (message « Configuration invalide » listant chaque
variable fautive dans le journal du service).

## 4. Configuration Mercy Pay **(prod)**

Sur Render : [DEPLOIEMENT_RENDER.md](DEPLOIEMENT_RENDER.md). Voir aussi [MERCYPAY.md §8](MERCYPAY.md#8-configuration-pas-à-pas-préproduction-puis-production).

## 5. Contrôles après déploiement

| Contrôle | Commande / action | Attendu |
|---|---|---|
| API en ligne | `curl https://api.votally.com/health` | `{"ok":true}` |
| Simulateur absent | `curl -X POST https://api.votally.com/dev/mock-pay/x` | `404` |
| Site | ouvrir `https://votally.com`, `https://votally.com/evenements` | pages affichées, pas de bouton « Simuler le paiement » |
| Sous-domaine | `https://<slug>.votally.com` | mini-site de l'événement |
| Inscription | créer un compte | code reçu par email / SMS réel |
| Webhook | tableau de bord Mercy Pay → endpoint → « Envoyer un test » | `200`, ligne dans `webhook_events` |
| Premier paiement réel | voter 100 FCFA sur un événement de test | votes confirmés, ligne `succeeded` dans `/admin/transactions` |
| Premier retrait réel | petit montant vers un numéro de l'équipe | statut `paid`, commission réelle relevée (voir [MERCYPAY](MERCYPAY.md) §7 bis) |
| Navigateur | `node scripts/e2e/phase8-browser.mjs` contre une **préproduction** | 19/19 |

## 6. Mise à jour

```bash
# 1. Sauvegarde AVANT toute migration (docs/SAUVEGARDES.md)
pg_dump --format=custom --file=avant-maj-$(date +%F-%H%M).dump "$DATABASE_URL"
# 2. Code
git fetch && git checkout <nouvelle version>
npm ci && npm ci --prefix api && npm ci --prefix web
# 3. Migrations (additives ; aucune ne supprime de donnée)
node scripts/migrate.js up
# 4. Build et redémarrage
npm --prefix web run build
sudo systemctl restart votally-api votally-web
```

Le build du site doit être refait à chaque version : un ancien serveur Next encore en marche sert des pages qui pointent
vers des fichiers CSS disparus (constaté pendant les tests). Arrêter l'ancien processus avant de démarrer le nouveau.

## 7. Retour arrière

1. Revenir au commit précédent, `npm ci`, rebuild, redémarrage.
2. Migrations 024 → 032 : `node scripts/migrate.js down NNN` annule **la dernière** migration appliquée, dans une transaction.
   Chaque script `down` refuse de s'exécuter s'il ferait perdre des données créées depuis (ex. 030 refuse dès qu'un retrait porte une
   trace Mercy Pay). Dans ce cas : restaurer la sauvegarde prise avant la mise à jour (docs/SAUVEGARDES.md).
3. La migration 032 se retire sans perte : les lignes de journal déjà écrites restent.

## 8. Ce qui n'est pas fourni par le dépôt

- Pas d'image Docker pour l'API et le site (seul `docker-compose.yml` lance une base PostgreSQL de développement).
- Pas de supervision intégrée : brancher les journaux des services (`[erreur]`, `[paiement]`, `[retraits]`, `[rapprochement]`,
  `[webhook] signature refusée`) sur une alerte.
- L'API tourne avec `tsx` (TypeScript à la volée) : simple et testé, mais un build JavaScript compilé serait un peu plus rapide au démarrage.
