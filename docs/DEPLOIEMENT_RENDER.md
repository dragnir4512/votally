# VOTALLY — Mise en production sur Render, pas à pas

> **Pas encore de budget ni de nom de domaine ?** Commencer par [GUIDE_DEMARRAGE_GRATUIT.md](GUIDE_DEMARRAGE_GRATUIT.md) (version de démonstration gratuite).

> Ce guide suit l'infrastructure retenue : **Render** (site, API, PostgreSQL, sauvegardes), **Cloudflare** (DNS et
> stockage R2), **Mercy Pay**, **SMSPro**, **Resend**, **Sentry**. Le fichier [`render.production.yaml`](../render.production.yaml) décrit
> tout ce que Render doit créer ; ce guide dit où trouver chaque valeur et où la mettre.
>
> **Ce qui n'a pas encore été fait pour de vrai :** aucun service Render n'a été créé ; `render.production.yaml` n'a pas pu être
> validé contre le schéma officiel de Render depuis l'environnement de développement (Render le vérifie à l'import,
> étape 3). Les étapes de vérification (§7) servent justement à contrôler chaque point au premier déploiement.

## 0. Ce que Render va créer

| Service Render | Rôle | Adresse publique |
|---|---|---|
| `votally-web` | le site (Next.js) : pages, espace organisateur, mini-sites | `votally.com`, `www.votally.com` (redirigé), `*.votally.com` |
| `votally-api` | l'API : votes, paiements, comptes, tâches de fond | `api.votally.com` (uniquement pour les webhooks Mercy Pay) |
| `votally-db` | PostgreSQL 16, privé (aucun accès depuis Internet), sauvegardes automatiques | aucune |

Le navigateur ne parle qu'au site ; le site parle à l'API par le **réseau privé** de Render. Les deux services sont en
région **Francfort** (la plus proche du Cameroun parmi celles de Render).

**Plans** : l'API et la base doivent être sur des plans **payants** (les migrations automatiques avant chaque mise en
ligne et la réception sur le réseau privé ne sont pas disponibles en gratuit). Les tarifs sont affichés par Render au
moment de valider le Blueprint. L'offre « Hobby » de Render inclut un nombre limité de domaines personnalisés ; chaque
domaine supplémentaire est facturé quelques centimes par mois (`votally.com`, `*.votally.com`, `api.votally.com`).

## 1. Avant de commencer : les comptes

| Compte | Pour quoi | Ce qu'il faut en sortir |
|---|---|---|
| GitHub | Render lit le code de `main` | accès de Render au dépôt `votally` |
| Render | héberger | compte + carte de paiement |
| Cloudflare | DNS de `votally.com` + stockage R2 | domaine actif sur Cloudflare, un bucket R2 |
| Mercy Pay | paiements et retraits | clé **live** `mp_live_…`, secret de webhook |
| Resend | emails (codes, récupération de compte) | clé API, domaine `votally.com` vérifié |
| SMSPro | SMS (codes) | clé API, Sender ID **approuvé** (11 caractères max) |
| Sentry | suivi des erreurs | deux projets : `votally-api` (Node.js) et `votally-web` (Next.js) |

## 2. Préparer les valeurs (avant d'ouvrir Render)

Garde-les dans un gestionnaire de mots de passe, jamais dans un email ni dans le dépôt.

| Valeur | Où la trouver |
|---|---|
| Clé Mercy Pay live | Tableau de bord Mercy Pay → Développeurs → Clés API → clé **live** (`mp_live_…`) |
| Secret de webhook Mercy Pay | se crée à l'étape 6 (il faut d'abord l'adresse de l'API) ; on peut mettre une valeur provisoire à l'étape 3 |
| Clé Resend | resend.com → API Keys → *Create API Key* (droit « Sending access ») |
| Expéditeur des emails | une adresse du domaine vérifié dans Resend → Domains, ex. `VOTALLY <no-reply@votally.com>` |
| Clé SMSPro + Sender ID | espace client SMSPro ; le Sender ID doit être approuvé avant le lancement |
| R2 : endpoint | Cloudflare → R2 → *Overview* → « S3 API » : `https://<identifiant de compte>.r2.cloudflarestorage.com` (sans le nom du bucket à la fin) |
| R2 : bucket | Cloudflare → R2 → *Create bucket* → nom, ex. `votally-media` ; **ne pas** activer l'accès public |
| R2 : clés | Cloudflare → R2 → *Manage R2 API Tokens* → *Create API token* → droit « Object Read & Write », limité au bucket → copier *Access Key ID* et *Secret Access Key* (affichée une seule fois) |
| DSN Sentry (API) | Sentry → projet `votally-api` → Settings → Client Keys (DSN) |
| DSN Sentry (site) | Sentry → projet `votally-web` → Settings → Client Keys (DSN) |

## 3. Créer les services avec le Blueprint

1. Render → **New** → **Blueprint**.
2. Choisir le dépôt `dragnir4512/votally`, branche **`main`** ; dans « Blueprint Path », écrire `render.production.yaml`. Render lit ce fichier et affiche les 3 éléments.
   *Si Render signale une erreur dans le fichier, copie-moi le message exact : je corrige `render.production.yaml`.*
3. Render demande les valeurs marquées `sync: false`. Remplis-les avec le tableau du §4 (colonne « Valeur »).
4. Valider (*Apply*). Render crée la base, construit l'API, **applique les migrations** (`preDeployCommand`), démarre
   l'API, puis construit et démarre le site. Compter 10 à 15 minutes la première fois.
5. Après création, ouvre `votally-api` → **Environment** et **copie `PHONE_HASH_PEPPER`** dans ton gestionnaire de mots
   de passe. Il est généré une seule fois ; s'il était perdu ou changé, les limites de votes par numéro ne
   fonctionneraient plus pour les votes déjà enregistrés.

## 4. Où mettre chaque variable du `.env.example`

**Légende** — *Blueprint* : déjà rempli par `render.production.yaml`, rien à faire. *Demandée* : Render la demande à l'étape 3.
*Générée* : Render crée une valeur aléatoire. *Inutile* : ne pas créer en production.

### Service `votally-api` (Render → votally-api → Environment)

| Variable | Valeur en production | Statut |
|---|---|---|
| `NODE_ENV` | `production` | Blueprint |
| `PORT` | fourni par Render | Inutile |
| `TRUST_PROXY_HOPS` | `1` (à confirmer au §7) | Blueprint |
| `CORS_ORIGINS` | `https://votally.com` | **Demandée** |
| `ROOT_DOMAIN` | `votally.com` | **Demandée** |
| `DATABASE_URL` | adresse interne de `votally-db` | Blueprint |
| `DB_POOL_MAX`, `DB_CONNECTION_TIMEOUT_MS`, `DB_IDLE_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS` | valeurs par défaut | Inutile |
| `JWT_SECRET` | aléatoire | Générée |
| `PHONE_HASH_PEPPER` | aléatoire — **à sauvegarder** (§3.5) | Générée |
| `BCRYPT_COST` | `12` | Blueprint |
| `PAYMENT_PROVIDER` | `mercypay` | Blueprint |
| `MERCYPAY_API_KEY` | `mp_live_…` | **Demandée** |
| `MERCYPAY_WEBHOOK_SECRET` | secret du webhook (§6) | **Demandée** |
| `MERCYPAY_API_BASE_URL`, `MERCYPAY_TIMEOUT_MS`, `MERCYPAY_RETRY_BASE_MS` | valeurs par défaut | Inutile |
| `FEE_RATE_BPS` | défaut `250` (2,5 % affichés au votant) ; à ajouter seulement pour changer le barème | Inutile |
| `PAYOUT_PROVIDER` | vide = Mercy Pay | Inutile |
| `MERCYPAY_PAYOUT_FEE_BPS` | défaut `230` ; à ajuster quand la commission réelle de retrait sera connue | Inutile |
| `MOCK_WEBHOOK_SECRET` | aléatoire (simulateur inutilisé, mais l'API refuse de démarrer avec la valeur d'exemple) | Générée |
| `RESEND_API_KEY` | `re_…` | **Demandée** |
| `EMAIL_FROM` | `VOTALLY <no-reply@votally.com>` | **Demandée** |
| `SMS_PROVIDER` | `smspro` | Blueprint |
| `SMSPRO_API_BASE_URL` | défaut `https://v2.smspro.cm` | Inutile |
| `SMSPRO_API_KEY` | clé SMSPro | **Demandée** |
| `SMSPRO_SENDER_ID` | Sender ID approuvé | **Demandée** |
| `STORAGE_DRIVER` | `s3` | Blueprint |
| `UPLOAD_DIR` | stockage local de développement | Inutile |
| `S3_ENDPOINT` | `https://<identifiant>.r2.cloudflarestorage.com` | **Demandée** |
| `S3_REGION` | `auto` | Blueprint |
| `S3_BUCKET` | `votally-media` | **Demandée** |
| `S3_ACCESS_KEY_ID` | clé R2 | **Demandée** |
| `S3_SECRET_ACCESS_KEY` | clé secrète R2 | **Demandée** |
| `S3_SESSION_TOKEN` | identifiants temporaires seulement | Inutile |
| `SENTRY_DSN` | DSN du projet `votally-api` | **Demandée** |
| `SENTRY_ENVIRONMENT` | `production` | Blueprint |
| `NODE_VERSION` | `24` (même version que la CI) | Blueprint |

### Service `votally-web` (Render → votally-web → Environment)

| Variable | Valeur en production | Statut |
|---|---|---|
| `API_URL` | **ne pas créer** : le site utilise `API_HOSTPORT` | Inutile |
| `API_HOSTPORT` | adresse interne de `votally-api` | Blueprint |
| `NEXT_PUBLIC_ROOT_DOMAIN` | `votally.com` | **Demandée** |
| `NEXT_PUBLIC_DEV_MOCK` | `0` | Blueprint |
| `NEXT_PUBLIC_MEDIA_URL` | vide (images servies par `/api/media`) | Inutile |
| `NEXT_PUBLIC_SENTRY_DSN` | DSN du projet `votally-web` | **Demandée** |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | `production` | Blueprint |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | facultatif, à ajouter plus tard pour des piles d'appels lisibles | Inutile au départ |
| `NODE_VERSION` | `24` | Blueprint |

Les variables `NEXT_PUBLIC_…` sont figées au **build** : après les avoir changées, faire *Manual Deploy → Clear build
cache & deploy* sur `votally-web`.

## 5. DNS Cloudflare

Render → `votally-web` → **Settings → Custom Domains** affiche l'adresse `…onrender.com` du site et les enregistrements
exacts à créer. Dans Cloudflare → DNS → Records, **supprimer d'abord tout enregistrement AAAA** sur ces noms, puis :

| Type | Nom | Cible | Proxy |
|---|---|---|---|
| CNAME | `@` | `votally-web-xxxx.onrender.com` | **DNS only** (nuage gris) |
| CNAME | `www` | `votally-web-xxxx.onrender.com` | DNS only |
| CNAME | `*` | `votally-web-xxxx.onrender.com` | DNS only |
| CNAME | `_acme-challenge` | `votally-web-xxxx.verify.renderdns.com` | DNS only |
| CNAME | `_cf-custom-hostname` | `votally-web-xxxx.hostname.renderdns.com` | DNS only |
| CNAME | `api` | `votally-api-xxxx.onrender.com` | DNS only |

Recopie les cibles exactes affichées par Render (les `xxxx` changent). Dans Cloudflare → SSL/TLS → Overview, choisir
**Full**. Render crée et renouvelle seul les certificats HTTPS (y compris pour `*.votally.com`) et redirige HTTP vers
HTTPS. **Garder « DNS only »** : avec le proxy Cloudflare activé, l'API ne verrait plus l'adresse réelle des visiteurs
(il faudrait alors passer `TRUST_PROXY_HOPS` à 2 et revérifier le §7).

Dans Render → Custom Domains, attendre que chaque domaine passe en **Verified** et que le certificat soit émis.

## 6. Webhook Mercy Pay

1. Mercy Pay → Développeurs → Webhooks → **Ajouter un endpoint** :
   `https://api.votally.com/webhooks/payments/mercypay`
   événements : `payment.succeeded`, `payment.failed`, `payout.paid`, `payout.failed`, `payout.canceled`.
2. Copier le **secret de signature** affiché, le coller dans Render → `votally-api` → Environment →
   `MERCYPAY_WEBHOOK_SECRET` → *Save* (Render redémarre l'API).
3. Mercy Pay → endpoint → **Envoyer un test** : attendu `200`. Détails : [MERCYPAY.md §8](MERCYPAY.md).

## 7. Vérifications après la première mise en ligne

| # | Contrôle | Comment | Attendu |
|---|---|---|---|
| 1 | API en ligne | ouvrir `https://api.votally.com/health` | `{"ok":true}` |
| 2 | Migrations | Render → votally-api → *Events* → dernier déploiement → journal du *pre-deploy* | « 032_audit_hardening » appliquée ou « à jour » |
| 3 | Simulateur absent | `https://api.votally.com/dev/mock-pay/x` | page introuvable (404) |
| 4 | Site | `https://votally.com`, `https://www.votally.com` | page d'accueil ; `www` redirige vers `votally.com` |
| 5 | Inscription | créer ton compte sur `https://votally.com/inscription` | code reçu par **email réel** (Resend) |
| 6 | SMS | ajouter ton numéro dans Espace → Mon compte | code reçu par **SMS réel** (SMSPro) |
| 7 | Adresse IP | Espace → **Sécurité** → appareils connectés | l'adresse IP affichée est **la tienne** (comparer avec un site « quelle est mon adresse IP »). Si c'est une adresse de Render, ajuster `TRUST_PROXY_HOPS` (2), redéployer, recontrôler. Indispensable : les limites anti-abus en dépendent. Vérifier aussi qu'une adresse inventée est ignorée : `curl -H "X-Forwarded-For: 1.2.3.4"` sur la connexion ne doit pas donner de nouveaux essais. |
| 8 | Administrateur | Render → votally-api → **Shell** → `node scripts/make-admin.mjs ton@email.com` | « … est maintenant administrateur » ; `/admin` accessible |
| 9 | Photo | créer un événement de test, ajouter une photo | la photo s'affiche (R2) ; le bucket n'est pas public |
| 10 | Mini-site | publier l'événement de test, ouvrir `https://<son-adresse>.votally.com` | le mini-site s'affiche ; **un vote gratuit y est accepté** |
| 11 | Paiement réel | voter 100 FCFA avec ton numéro | votes confirmés ; ligne « réussie » dans `/admin`, rubrique Transactions ; webhook reçu |
| 12 | Retrait réel | petit retrait vers un numéro de l'équipe | statut « payé » ; noter la commission réelle (voir MERCYPAY.md §7 bis) |
| 13 | Sentry | Sentry → projets `votally-api` et `votally-web` → Issues | aucune erreur inattendue ; les erreurs ne contiennent ni email, ni numéro, ni cookie |
| 14 | Sauvegardes | Render → votally-db → **Recovery** | sauvegardes quotidiennes listées |

Une fois ces contrôles passés, l'événement de test peut être archivé (rien n'est supprimé).

## 8. Sauvegardes et test de restauration

- Render sauvegarde la base automatiquement (Render → `votally-db` → *Recovery*). La durée de conservation et la
  restauration à un instant précis dépendent du plan de la base.
- **Test de restauration (à faire une fois avant le lancement, puis chaque trimestre)** : *Recovery* → choisir un
  instant → *Restore* crée une **nouvelle** base (l'originale n'est pas touchée). Vérifier dans son *Shell* :
  `SELECT count(*) FROM users; SELECT count(*) FROM votes;` puis supprimer cette base de test.
- Copie hors de Render (recommandée avant chaque grosse mise à jour) : voir [SAUVEGARDES.md](SAUVEGARDES.md)
  (`pg_dump` avec l'adresse **externe** de la base, à autoriser temporairement dans *Access Control*).

## 9. Mises à jour et retour en arrière

- Chaque fusion sur `main` déclenche la CI GitHub ; **Render ne déploie que si elle est verte** (`checksPass`).
  Les migrations s'appliquent avant la mise en ligne ; si l'une échoue, l'ancienne version reste en ligne.
- Retour en arrière : Render → service → *Events* → déploiement précédent → **Rollback**. Les migrations sont additives :
  l'ancien code fonctionne avec la nouvelle base. Ne jamais lancer de migration « down » en production sans sauvegarde.

## 10. Limites connues

- **Domaines personnalisés des organisateurs** (ex. `missyaounde.cm`) : VOTALLY vérifie le DNS, mais chaque domaine
  doit aussi être ajouté à la main dans Render → `votally-web` → Custom Domains (certificat HTTPS). Pas encore automatisé.
- **Limites anti-abus par adresse IP** : plusieurs abonnés d'un même opérateur mobile peuvent partager une adresse.
  À surveiller après le lancement (réponses « Trop de requêtes » dans Sentry et les journaux).
- **Webhooks Mercy Pay réels** et **premier retrait réel** : jamais vérifiés hors sandbox (§7, lignes 11 et 12).
