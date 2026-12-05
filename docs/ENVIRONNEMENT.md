# VOTALLY — Variables d'environnement

Deux fichiers, jamais commités (`.gitignore`) :

| Fichier | Lu par | Modèle |
|---|---|---|
| `.env` (racine) | API (`api/`), migrations (`scripts/migrate.js`), scripts | [`.env.example`](../.env.example) |
| `web/.env.local` (ou variables du service web) | Site Next.js (`web/`) | [`web/.env.example`](../web/.env.example) |

L'API valide toute sa configuration au démarrage (`api/src/config.ts`) et **refuse de démarrer** si une règle n'est pas respectée.
Les secrets ne passent jamais par le site : aucune variable `NEXT_PUBLIC_…` ne contient de clé.

## 1. API

| Variable | Défaut | Production | Rôle |
|---|---|---|---|
| `NODE_ENV` | `development` | `production` | Active les contrôles de production ci-dessous et masque les messages d'erreur internes. |
| `PORT` | `3000` | au choix | Port d'écoute. |
| `TRUST_PROXY_HOPS` | `0` | nombre réel de proxys | Sinon l'IP des votants est fausse (limites, anti-fraude). |
| `CORS_ORIGINS` | `http://localhost:3001` | origines **HTTPS exactes**, sans chemin ni joker | Origines autorisées pour les requêtes de modification. |
| `ROOT_DOMAIN` | `localhost:3001` | **obligatoire** : `votally.com` | Domaine des mini-sites. Les actions venant de `<événement>.votally.com` et des domaines personnalisés vérifiés sont acceptées en plus de `CORS_ORIGINS`. |
| `SENTRY_DSN` | vide | DSN du projet Sentry de l'API | Suivi des erreurs ; vide = désactivé. Aucune donnée personnelle envoyée (voir `api/src/monitoring.ts`). |
| `BOOTSTRAP_ADMIN_EMAIL` | vide | vide (à retirer après usage) | Au démarrage, ce compte déjà inscrit et vérifié devient administrateur. Pour Render gratuit (pas de console). |
| `SENTRY_ENVIRONMENT` | vide (= `NODE_ENV`) | `production` | Nom de l'environnement dans Sentry. |
| `DATABASE_URL` | — (**obligatoire**) | avec `sslmode=require` si la base est distante | PostgreSQL 16 (extensions `citext`, `pgcrypto`). |
| `DB_POOL_MAX`, `DB_CONNECTION_TIMEOUT_MS`, `DB_IDLE_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS` | 20, 5 000, 30 000, 15 000 | à ajuster à la taille de la base | Pool de connexions. |
| `JWT_SECRET` 🔒 | — (**obligatoire**) | ≥ 32 caractères | Signature des sessions. Le changer déconnecte tout le monde. |
| `PHONE_HASH_PEPPER` 🔒 | — (**obligatoire**) | ≥ 32 caractères | Poivre des numéros. **Ne jamais le perdre ni le changer** (voir [SAUVEGARDES](SAUVEGARDES.md)). |
| `BCRYPT_COST` | `12` | ≥ 12 | Coût du hachage des mots de passe. |
| `PAYMENT_PROVIDER` | `mock` | `mercypay` (`mock` interdit) | Agrégateur des paiements entrants. |
| `MERCYPAY_API_KEY` 🔒 | — | `mp_live_…` obligatoire | Hors production, seule `mp_sandbox_…` est acceptée. |
| `MERCYPAY_WEBHOOK_SECRET` 🔒 | — | obligatoire avec Mercy Pay | Secret de l'endpoint webhook déclaré chez Mercy Pay. |
| `MERCYPAY_API_BASE_URL` | `https://mercy-pay.com` | HTTPS obligatoire | |
| `MERCYPAY_TIMEOUT_MS`, `MERCYPAY_RETRY_BASE_MS` | 15 000, 500 | | Délai par appel, attente entre deux nouvelles tentatives. |
| `FEE_RATE_BPS` | `250` | barème réel du compte | Frais affichés au payeur avant paiement. |
| `PAYOUT_PROVIDER` | vide | vide (= Mercy Pay) ; `mock` interdit | Retraits des organisateurs. |
| `MERCYPAY_PAYOUT_FEE_BPS` | `230` | taux réel à confirmer avec Mercy Pay | Commission annoncée avant un retrait. |
| `MOCK_WEBHOOK_SECRET` 🔒 | `mock-secret-change-me` | valeur par défaut refusée | Simulateur (développement). |
| `RESEND_API_KEY` 🔒, `EMAIL_FROM` | — | **obligatoires** | Emails (codes, récupération de compte). |
| `SMS_PROVIDER` | `console` | `smspro` obligatoire | En développement, les codes s'affichent dans la console. |
| `SMSPRO_API_BASE_URL`, `SMSPRO_API_KEY` 🔒, `SMSPRO_SENDER_ID` | | obligatoires avec SmsPro | Sender ID approuvé, 11 caractères maximum. |
| `STORAGE_DRIVER` | `local` | `s3` obligatoire | Photos et pièces KYC. |
| `UPLOAD_DIR` | `./uploads` | inutilisé | Stockage local (développement). |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` 🔒, `S3_SECRET_ACCESS_KEY` 🔒, `S3_SESSION_TOKEN` 🔒 | | tous obligatoires sauf le jeton ; endpoint HTTPS ; bucket **privé** | Stockage objet compatible S3. |

🔒 = secret : gestionnaire de secrets de l'hébergeur ou fichier `.env` en `chmod 600`, jamais dans Git, jamais dans un message.

## 2. Site web

| Variable | Moment | Production | Rôle |
|---|---|---|---|
| `API_URL` | **build** et exécution | adresse **privée** de l'API (ex. `http://127.0.0.1:3000`) ; sur Render : vide | Proxy `/api/...` côté serveur (la réécriture est figée au build). |
| `API_HOSTPORT` | build et exécution | fourni par Render (`render.yaml`) | Adresse interne `hôte:port` de l'API, utilisée si `API_URL` est vide. |
| `NEXT_PUBLIC_SENTRY_DSN` | **build** | DSN du projet Sentry du site | Suivi des erreurs du navigateur et du serveur Next ; vide = désactivé. |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | build | `production` | Nom de l'environnement dans Sentry. |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | build | facultatif | Envoi des cartes de code à Sentry pour des piles d'appels lisibles. |
| `NEXT_PUBLIC_ROOT_DOMAIN` | **build** | `votally.com` | Sous-domaines `<slug>.votally.com`. |
| `NEXT_PUBLIC_SUBDOMAINS` | **build** | vide (activé) ; `0` sans nom de domaine | `0` : pas d'adresses `<événement>.<domaine>` ni de domaines personnalisés ; les liens partagés utilisent `/<événement>`. |
| `NEXT_PUBLIC_DEV_MOCK` | **build** | `0` | `1` affiche « Simuler le paiement ». Fixé au build : reconstruire après changement. |
| `NEXT_PUBLIC_MEDIA_URL` | **build** | URL publique des images (CDN) ou vide | |

## 3. Scripts et CI

| Variable | Où | Rôle |
|---|---|---|
| `API_URL`, `WEB_URL`, `SHOWCASE_EMAIL` | `scripts/seed-showcase.mjs`, `scripts/e2e/phase8-browser.mjs` | Adresses des serveurs lancés, compte de démonstration. |
| `RECONCILE_OLDER_THAN_SECONDS` | `npm --prefix api run payments:reconcile` | Âge minimal d'un paiement en attente à re-vérifier. |
| `MERCYPAY_SANDBOX_API_KEY`, `MERCYPAY_SANDBOX_WEBHOOK_SECRET` | secrets GitHub Actions | Tests sandbox réels en CI ; toute clé non `mp_sandbox_` est refusée. |
