# VOTALLY — Documentation de l'API

API REST JSON (Express + TypeScript), servie par `api/` sur le port `PORT` (3000 par défaut).
Le site Next.js n'appelle jamais l'API directement depuis le navigateur : il passe par `/api/...` (même origine),
réécrit vers `API_URL` côté serveur. L'adresse réelle de l'API reste privée.

Cette page liste **toutes** les routes (relevé du code au 5/12/2026, phase 8). Le détail des règles métier est dans
les documents de phase : [VOTING_ENGINE](VOTING_ENGINE.md), [MINI_SITES](MINI_SITES.md), [TICKETING](TICKETING.md),
[MERCYPAY](MERCYPAY.md), [MANAGEMENT_ADMIN](MANAGEMENT_ADMIN.md), [UX_UI_PHASE7](UX_UI_PHASE7.md).

## 1. Conventions

| Sujet | Règle |
|---|---|
| Format | Requêtes et réponses en JSON (`Content-Type: application/json`), corps limité à 100 Ko. Fichiers : corps brut `image/*` ou `application/pdf`, 8 Mo maximum. |
| Authentification | Cookies `httpOnly` posés par `/auth/verify`, `/auth/login` et `/auth/login/verify` : jeton d'accès court et jeton de rafraîchissement (`votally_refresh`, renouvelé par `/auth/refresh`). Sessions révocables (`/auth/sessions`). |
| Origine | Toute requête de modification venant d'une origine absente de `CORS_ORIGINS` est refusée (`403 origin_not_allowed`). |
| Identifiants | UUID. Un identifiant mal formé renvoie `400`, un objet inexistant ou d'un autre organisateur `404` (on ne révèle pas son existence). |
| Alias | `/events/...` = `/contests/...` et `/public/events/<slug>/...` = `/public/contests/<slug>/...`. |
| Montants | Entiers en FCFA (`…Xaf`). Le navigateur n'envoie jamais de prix : le serveur calcule devis et commandes. |
| Limites de débit | Par IP (empreinte HMAC), stockées en base (`api_rate_limits`), en-têtes `RateLimit-*`. Ex. : connexion 5 / 15 min, inscription 5 / h, commandes publiques 20 / min, contrôle des billets 120 / min. Désactivées en `NODE_ENV=test`. |
| Idempotence | Commandes publiques : en-tête `Idempotency-Key` accepté. Paiements Mercy Pay : clé dérivée de la référence de commande. |

### Erreurs

```json
{ "error": { "code": "validation", "message": "Données invalides : …", "details": [{ "path": "votePriceXaf", "message": "…" }] } }
```

| Statut | Codes fréquents |
|---|---|
| 400 | `validation`, `bad_json`, `empty_patch`, `invalid_invitation` |
| 401 | `unauthorized`, `bad_signature` (webhook) |
| 403 | `forbidden`, `origin_not_allowed`, `results_hidden` |
| 404 | `not_found`, `ticketing_disabled`, `ticket_not_found` |
| 409 | `conflict`, `no_ticket_types`, `ticket_already_checked_in`, `ticket_unpaid`, `slug_taken` |
| 410 | `provider_retired` (ancien agrégateur Notch Pay) |
| 413 | `too_large` |
| 422 | `business_rule` (règle vérifiée par la base, ex. quota de votes gratuits), `constraint`, `invalid_vote_price` |
| 429 | `rate_limited`, `upload_quota` |
| 500 | `internal` (message masqué en production) |

## 2. Rôles

- **Organisateur** (compte vérifié). Sur chaque événement : `owner` (propriétaire : tout, dont argent, publication, clôture),
  `manager` (gestionnaire : participants, réglages, billetterie, contrôle des entrées ; pas d'argent), `viewer` (lecture seule).
- **Équipe VOTALLY** (`users.staff_role`) : `super_admin`, `finance`, `moderator`, `support`. Matrice dans `api/src/permissions.ts`,
  vérifiée par chaque route `/admin/*` (colonne « Permission » ci-dessous).

## 3. Routes publiques (sans compte)

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/health` | Disponibilité de l'API. |
| GET | `/public/events` | Découverte : recherche `q`, `category`, `type`, `status` (`live`, `upcoming`, `ended`), `format` (`votes` = avec vote, `billetterie` = billetterie seule ou ouverte), `sort`, `page`, `limit` ≤ 48. Chaque carte porte `mode` (`voting` / `ticketing_only`) et, en billetterie seule, `eventDate` (date, heure, ville). Événements publics, publiés, non masqués, listés par l'organisateur. |
| GET | `/public/catalog` | Types d'événements et catégories avec nombre d'événements. |
| GET | `/public/categories/:code` | Une catégorie et ses événements. |
| GET | `/public/contests/:slug` | Événement, participants, catégories, sessions de vote, packs, type. Jamais de donnée personnelle ni de hash. |
| GET | `/public/contests/:slug/site` | Mini-site **publié** (`site: null` tant que rien n'est publié), médias, offres de billets publiques (vide si billetterie désactivée). |
| GET | `/public/domains/:host` | Domaine personnalisé vérifié → slug (utilisé par le middleware du site). |
| GET | `/public/contests/:slug/results` | Classement global et par catégorie, selon la visibilité choisie (`403 results_hidden` sinon). `?session=<id>`. |
| POST | `/public/contests/:slug/votes/free` | Vote gratuit : `{ phone, choices: [{ candidateId, quantity }] }`. Quota par numéro et par période, vérifié en base. |
| POST | `/public/contests/:slug/quote` | Devis d'un vote payant (prix, frais) calculé par le serveur. |
| POST | `/public/contests/:slug/orders` | Commande de votes payants : `{ method: mtn_momo|orange_money, phone, email?, choices | packId }` → `reference` `VT-…`, paiement initié chez l'agrégateur. |
| GET | `/public/orders/:reference` | Statut d'une commande de votes (sans donnée personnelle) et `confirmation` : écran « Vote enregistré », `null` tant que le paiement n'est pas confirmé (voir docs/VOTING_ENGINE.md §6). |
| POST | `/public/orders/:reference/verify` | Re-vérifie le paiement auprès de l'agrégateur (serveur à serveur). Renvoie aussi `confirmation`. |
| GET | `/public/contests/:slug/ticket-types` | Offres en vente (`404 ticketing_disabled` si désactivée). Offres « sur code » via `?code=`. |
| POST | `/public/contests/:slug/ticket-quote` | Devis billets. |
| POST | `/public/contests/:slug/ticket-orders` | Achat : `{ buyerName, phone, email?, method, items: [{ ticketTypeId, quantity }], accessCode? }` → `reference` `TK-` + 128 bits aléatoires. Capacité et limites vérifiées en base (pas de survente, testé à 40 achats simultanés). |
| GET | `/public/ticket-orders/:reference` | Commande et billets numériques (`qrPayload` uniquement une fois le paiement confirmé). La référence fait office de secret : ne la partager qu'avec l'acheteur. |
| GET | `/public/ticket-orders/:reference/pdf` | Billets en PDF avec QR codes. |
| POST | `/public/ticket-orders/:reference/verify` | Re-vérifie le paiement des billets. |
| GET | `/media/:key` | Images publiques uniquement (les pièces KYC ne passent jamais par ici). |
| POST | `/webhooks/payments/:provider` | Webhooks de paiement et de retrait. `mercypay` : signature `MercyPay-Signature: t=…,v1=…` (HMAC-SHA256, 5 min de tolérance), anti-rejeu par `evt_…`, puis **relecture du paiement chez Mercy Pay** avant toute écriture. `notchpay` : `410`. |

Routes de développement (absentes en production, et sans effet sur un paiement Mercy Pay) : `POST /dev/mock-pay/:ref`,
`/dev/mock-pay/orders/:reference`, `/dev/mock-pay/ticket-orders/:reference`.

## 4. Compte et authentification

| Méthode | Route | Rôle |
|---|---|---|
| POST | `/auth/register` | `{ email | phone, password (≥ 10 car.), fullName, acceptTerms }` → code de vérification (renvoyé en `devCode` hors production). |
| POST | `/auth/verify` | Valide le code (6 chiffres) et ouvre la session. |
| POST | `/auth/resend-code` | Renvoie le code. |
| POST | `/auth/login` | Email/téléphone + mot de passe. |
| POST | `/auth/login/send-code`, `/auth/login/verify` | Connexion par code à usage unique. |
| POST | `/auth/password/forgot`, `/auth/password/reset` | Récupération du compte (email via Resend, SMS via SmsPro). |
| POST | `/auth/refresh`, `/auth/logout` | Rotation du jeton, déconnexion. |
| GET | `/auth/me` | Utilisateur courant. |
| GET / DELETE / POST | `/auth/sessions`, `/auth/sessions/:id`, `/auth/sessions/revoke-others`, `/auth/sessions/revoke-all` | Appareils connectés. |
| GET / PATCH | `/me/profile` | Profil (nom, langue). Les champs de rôle sont ignorés. |
| GET / POST | `/me/contacts`, `/me/contacts/challenge`, `/me/contacts/verify` | Ajout d'un email ou téléphone vérifié. |
| POST / GET | `/me/kyc/documents`, `/me/kyc` | Vérification d'identité (pièces stockées en privé). |
| GET | `/me/balance` | Solde de l'organisateur. |
| GET | `/payouts`, `/payouts/quote?amountXaf=` | Retraits et commission annoncée. |
| POST | `/payouts/otp`, `/payouts` | Code de confirmation lié au montant, puis demande de retrait (KYC validé, événement clos depuis le délai de sécurité). |

## 5. Espace organisateur (compte requis + rôle sur l'événement)

| Méthode | Route | Rôle minimal |
|---|---|---|
| POST / GET | `/contests` | Créer (brouillon) / lister mes événements (recettes visibles du seul propriétaire). |
| GET / PATCH / DELETE | `/contests/:id` | viewer / owner·manager / owner (brouillon uniquement). |
| POST | `/contests/:id/actions/:action` | owner — `activate` (publier), `pause`, `resume`, `close`, `archive`. Exige 2 participants actifs. |
| GET / POST / PATCH / DELETE | `/contests/:id/candidates[/:cid]` | viewer / manager. Suppression possible avant le lancement seulement (refusée par la base ensuite) : désactiver à la place. |
| POST | `/contests/:id/candidates/:cid/image`, `/contests/:id/banner`, `/contests/:id/logo` | manager — images (ré-encodées, métadonnées retirées). |
| GET / POST / DELETE | `/contests/:id/packs[/:pid]` | Packs de votes (`{ name, votesCount, priceXaf }`), retrait = désactivation. |
| POST | `/contests/:id/members/invite` | owner — lien d'invitation (seul le haché est conservé, 7 jours). |
| POST | `/contests/invitations/accept` | Tout compte connecté porteur du lien. |
| GET / PATCH / DELETE | `/contests/:id/members[/:mid]` | owner — rôles, révocation. |
| GET | `/contests/:id/dashboard`, `/contests/:id/stats` | viewer — volumes ; montants pour le seul propriétaire. |
| GET | `/contests/:id/results`, `/contests/:id/results.csv`, `/contests/:id/orders` | viewer — téléphones toujours masqués. |
| GET / POST / PATCH / DELETE | `/contests/:id/categories[/:catId]` | manager. |
| GET / POST / PATCH / DELETE | `/contests/:id/voting-sessions[/:sid]` | manager (champs éditoriaux) / owner (prix, type, dates). |
| POST | `/contests/:id/voting-sessions/:sid/actions/:action` | owner — `open`, `pause`, `resume`, `close`, `publish-results`, `unpublish-results`. |
| GET | `/contests/:id/voting-sessions/:sid/results`, `…/history` | viewer / manager. |
| GET / PUT | `/contests/:id/website` | Éditeur du mini-site : brouillon versionné (`409` si une autre fenêtre a enregistré entre-temps). |
| POST | `/contests/:id/website/publish`, `…/unpublish` | owner. |
| POST | `/contests/:id/website/assets`, `/contests/:id/media/photos`, `/contests/:id/media/videos` | manager — images et liens vidéo (YouTube, Vimeo, TikTok, Instagram, Facebook). |
| PATCH / DELETE | `/contests/:id/media/:mid` | manager. |
| PUT / POST | `/contests/:id/website/domain`, `…/domain/verify` | owner — domaine personnalisé (vérification DNS TXT). |
| GET / PATCH | `/contests/:id/ticketing` | manager — `{ enabled }`. Exige une offre active. À l'ouverture, ajoute la section « Billets » au mini-site s'il n'en a aucune (phase 8). |
| GET / POST / PATCH | `/contests/:id/ticket-types[/:ticketTypeId]` | manager — prix, capacité, ventes, validité, visibilité publique / sur code, limites. |
| GET | `/contests/:id/ticket-orders`, `…/ticketing/summary`, `…/ticket-sales.csv` | viewer (montants pour le propriétaire). |
| POST | `/contests/:id/tickets/check-in` | manager — `{ qrToken }`. Le billet doit appartenir à CET événement ; un billet ne passe qu'une fois. |
| GET | `/contests/:id/tickets/check-ins` | manager — entrées récentes. |
| GET | `/finance/summary`, `/finance/history` | Propriétaire — recettes séparées votes / billets, commissions, soldes. |
| GET | `/finance/events/:id`, `/finance/events/:id/history` | owner. |
| GET | `/catalog/event-types`, `/catalog/categories` | Compte connecté. |

## 6. Administration VOTALLY (`/admin`, compte `role = admin` + permission)

| Méthode | Route | Permission |
|---|---|---|
| GET | `/admin/me` | — (renvoie le rôle et les permissions) |
| GET | `/admin/overview` | `overview.read` |
| GET | `/admin/users`, `/admin/organizers` | `users.read` |
| POST | `/admin/users/:id/suspend`, `…/disable`, `…/reactivate` | `users.manage` |
| PATCH | `/admin/users/:id/staff-role` | `staff.manage` |
| GET / POST | `/admin/kyc`, `/admin/kyc/:id`, `…/approve`, `…/reject`, `/admin/files/:key` | `kyc.review` (chaque consultation de pièce est journalisée) |
| GET | `/admin/refunds`, `/admin/payouts`, `/admin/transactions`, `/admin/commissions` | `finance.read` |
| POST | `/admin/payments/:id/refund`, `/admin/contests/:id/freeze`, `…/unfreeze`, `/admin/votes/:id/invalidate` | `finance.manage` |
| GET | `/admin/contests`, `/admin/events`, `/admin/websites`, `/admin/event-types`, `/admin/categories` | `events.read` |
| POST | `/admin/events/:id/hide`, `…/unhide` | `events.moderate` |
| POST / PATCH | `/admin/event-types[/:code]`, `/admin/categories[/:code]` | `catalog.manage` |
| GET / POST | `/admin/fraud`, `/admin/fraud/:id/review` | `fraud.review` |
| GET / POST / PATCH | `/admin/disputes[/:id]`, `/admin/disputes/:id/notes` | `disputes.read` / `disputes.manage` |
| GET / PATCH | `/admin/settings`, `/admin/settings/:key` | `settings.read` / `settings.manage` |

## 7. Exemple de parcours (vote payant)

```bash
# 1. Devis (le serveur calcule le prix et les frais)
curl -s -X POST https://api.example.cm/public/contests/miss-littoral/quote \
  -H 'content-type: application/json' -d '{"method":"mtn_momo","choices":[{"candidateId":"<uuid>","quantity":5}]}'
# 2. Commande : le client valide le paiement sur son téléphone (Mercy Pay)
curl -s -X POST https://api.example.cm/public/contests/miss-littoral/orders \
  -H 'content-type: application/json' -H 'Idempotency-Key: 7c0e…' \
  -d '{"method":"mtn_momo","phone":"670000000","email":"votant@exemple.cm","choices":[{"candidateId":"<uuid>","quantity":5}]}'
# 3. Mercy Pay envoie payment.succeeded → l'API relit le paiement, vérifie montant / devise / référence / environnement,
#    puis confirme les votes en une transaction (ledger équilibré, commission 8 %). Le client suit :
curl -s https://api.example.cm/public/orders/VT-1A2B3C4D5E6F
```
