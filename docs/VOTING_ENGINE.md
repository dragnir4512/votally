# VOTALLY — Moteur de vote commun (phase 2)

Date : 5 décembre 2026 · Suite de `docs/ARCHITECTURE_PHASE1.md` (lots C et D, partie « vote »).

Objectif : garder le moteur de vote existant (il fonctionne et protège l'argent) et le rendre utilisable par
tous les types d'événements. **Rien ne change pour les votants des concours existants** : mêmes adresses,
mêmes pages, mêmes prix, même paiement.

## 1. Ce qui est conservé tel quel

Sélection d'un ou plusieurs éléments, choix du nombre de votes ou d'un pack, devis serveur (prix + frais),
paiement Mobile Money, confirmation uniquement après vérification serveur du paiement
(`confirm_payment_and_votes`), votes immuables, compteurs, classement, grand livre comptable, remboursements,
historique (`vote_orders`, `votes`, `audit_logs`). L'intégration du prestataire de paiement n'est pas
modifiée : elle reste derrière `api/src/payments/payment.service.ts` et l'interface `PaymentProvider`, donc
remplaçable en phase 3 sans toucher au moteur.

## 2. Ce qui est nouveau

### 2.1 Éléments votables (migration 024)

`candidates` garde son nom mais devient la table générique de tout ce qui peut recevoir des votes :

| `kind` | Exemple |
|---|---|
| `person` | une personne |
| `candidate` | une candidate de concours (valeur des concours existants) |
| `team` | une équipe |
| `group` | un groupe |
| `artist` | un artiste |
| `project` | un projet |
| `artwork` | une œuvre |
| `participant` | un participant |
| `list` | une liste (élection) |
| `other` | autre élément, avec un libellé libre obligatoire `kind_label` (« Plat », « Startup »…) |

Autres colonnes : `category_id` (catégorie de l'événement), `profile` (champs propres au type : ville, club,
instrument… ; objet JSON ≤ 8 Ko). Nouvelle table `event_categories` (Miss / Mister, Seniors / Juniors…).

### 2.2 Sessions de vote = règles de vote (migrations 025 et 026)

Une **session de vote** (`voting_sessions`) porte toutes les règles choisies par l'organisateur :

| Règle | Colonne |
|---|---|
| Gratuit, payant ou mixte | `vote_type` |
| Prix par vote | `vote_price_xaf` ; packs : `vote_packs.voting_session_id` |
| Nombre d'éléments par vote | `max_choices_per_vote` |
| Nombre de votes par commande | `max_votes_per_order` |
| Nombre de votes par votant (numéro) sur la session | `max_votes_per_voter` |
| Quota gratuit par numéro et par période | `free_votes_per_period`, `free_vote_period_hours` |
| Dates d'ouverture et de fermeture | `starts_at`, `ends_at` |
| Catégorie de vote | `category_id` (vide = tous les éléments) |
| Conditions de participation | `participation_conditions` (texte affiché) |
| Règles propres à l'événement | `specific_rules` (texte) + `settings` (réglages libres, ≤ 30 clés) |
| Affichage des résultats | `results_display` (`realtime`, `on_close`, `hidden`), `show_vote_counts` |
| Publication du classement | `results_published_at` (action « publier le classement ») |

Le modèle permet plusieurs sessions par événement ; l'interface n'en proposera qu'une au départ, la
**session principale** (décision du 5/12). Chaque concours existant a reçu sa session principale, avec ses
règles actuelles, et toutes ses commandes, ses votes et ses packs y ont été rattachés.

**Limites VOTALLY** (`platform_settings`, contrôlées par la base) : prix minimum (100 FCFA) et maximum
(100 000 FCFA) d'un vote, 100 000 votes maximum par commande, 50 éléments maximum par vote, quota gratuit
maximum de 100 votes par période.

### 2.3 Publication et ouverture des votes séparées

- Statut de l'événement (`contests.status`) = site publié ou non.
- Statut de la session (`scheduled` → `open` ⇄ `paused` → `closed`) = votes ouverts ou non.
- `follows_event_status` (API : `opensWithEvent`) : si vrai, la session s'ouvre à la publication et se met en
  pause avec l'événement (comportement historique, valeur des concours existants). Si faux, l'organisateur
  ouvre les votes quand il le décide (`actions/open`).
- Ouvrir une session exige : événement publié, au moins 2 éléments actifs (dans la catégorie de la session),
  date de fermeture non dépassée. Clore l'événement ferme toujours toutes ses sessions.
- Après la première ouverture, type de vote, prix, nombre de choix et catégorie sont verrouillés.

### 2.4 Résultats

Compteurs par session (`voting_session_counts`, tenus à jour par trigger) et vue `voting_session_results` :
rang global et **rang dans la catégorie**. L'API renvoie le classement global, la répartition par catégorie
(total, pourcentages), et masque les nombres de votes si `show_vote_counts = false`. Contrôle de cohérence :
la vue `voting_counts_integrity` doit toujours être vide (totaux par session = totaux par concours) ;
`reconcile_session_vote_counts(session)` recalcule une session depuis les votes.

### 2.5 Sécurité (ce que la base revérifie, même si l'API se trompe)

- Commande acceptée seulement si l'événement est publié **et** la session ouverte, dans ses dates.
- Type de vote, prix unitaire, sous-total, pack **de la même session**, plafond par commande.
- Quota gratuit et plafond par votant **par session**, sous verrou (pas de contournement par requêtes simultanées).
- Choix : élément actif, du même événement, de la catégorie de la session.
- Nombre d'éléments choisis ≤ maximum de la session (au moment de la confirmation).
- Aucun vote sans commande confirmée ; aucune commande payante confirmée sans paiement réussi du montant exact
  (inchangé) ; votes, commandes, paiements et grand livre immuables (inchangé).
- La session d'une commande ou d'un vote ne peut plus changer.

## 3. API

Toutes les routes `/contests/...` existent aussi sous `/events/...` (et `/public/contests/...` sous
`/public/events/...`), même code et mêmes droits.

**Organisateur** (droits : propriétaire = P, co-organisateur = M, observateur = O)

| Route | Droits |
|---|---|
| `GET /contests/:id/categories` | P M O |
| `POST /contests/:id/categories` (une ou une liste) · `PATCH`/`DELETE …/categories/:catId` | P M |
| `POST /contests/:id/candidates` : + `kind`, `kindLabel`, `categoryId`, `profile` | P M |
| `GET /contests/:id/voting-sessions` · `GET …/voting-sessions/:sid` (avec ses packs) | P M O |
| `POST /contests/:id/voting-sessions` · `DELETE …/:sid` (ni principale, ni déjà ouverte) | P |
| `PATCH …/voting-sessions/:sid` : règles = P ; textes (`name`, `description`, `participationConditions`, `specificRules`, `sortOrder`) = P M | P / M |
| `POST …/voting-sessions/:sid/actions/{open,pause,resume,close,publish-results,unpublish-results}` | P |
| `GET …/voting-sessions/:sid/results` : global + par catégorie, votes payants / gratuits | P M O |
| `GET …/voting-sessions/:sid/history?bucket=hour\|day` : chronologie + dernières opérations | P M (montants : P) |
| `POST /contests/:id/packs` : + `votingSessionId` (principale par défaut) | P |

Les routes historiques (`PATCH /contests/:id` pour les règles de vote, `/results`, `/results.csv`,
`/dashboard`, `/orders`) restent valables : elles agissent sur la session principale, gardée synchronisée.

**Public**

- `GET /public/contests/:slug` : en plus des champs historiques, `votingSessions` (règles publiques, statut,
  `isOpenNow`, `resultsVisible`, packs), `categories`, et pour chaque élément `kind`, `kindLabel`,
  `categoryId`, `profile`.
- `POST …/votes/free`, `…/quote`, `…/orders` : `votingSessionId` facultatif (session principale par défaut).
- `GET …/results?session=<id>` : `results` (rang, rang dans la catégorie, votes et pourcentages si visibles)
  et `byCategory`.

Nouveaux codes d'erreur : `voting_session_not_found`, `voting_paused`, `too_many_votes`, `voter_limit_reached`.

## 4. Migrations et retour arrière

| N° | Contenu | Retour arrière |
|---|---|---|
| 024 | `event_categories` ; `candidates.kind`, `kind_label`, `category_id`, `profile` | refusé si catégories, types ou profils utilisés |
| 025 | `voting_sessions`, `voting_session_counts`, vue `voting_session_results`, `voting_session_id` (nullable) sur packs, commandes, votes ; reprise des données | refusé si session secondaire ou règle nouvelle utilisée |
| 026 | moteur : règles lues dans la session, synchronisation concours ↔ session principale, contrôles, compteurs par session | rétablit les fonctions d'origine (004, 008) ; refusé si session secondaire ou règle nouvelle |

```bash
npm run db:migrate                       # applique 024 → 026
node scripts/migrate.js down 026         # annule la dernière migration (puis 025, puis 024)
```

Vérifié : `up` → `down 026, 025, 024` → `up` redonne un schéma identique ; après `down` complet le schéma est
celui de la migration 023 ; la CI rejoue ce cycle et les tests d'intégrité de la base à chaque PR.

Numérotation : le plan de la phase 1 réservait 024-026 aux types d'événements et aux modules (lot A). Le
moteur de vote a été livré d'abord ; les types, modules, mini-site et programme prendront les numéros 027 et
suivants.

## 5. Reste à faire (hors de ce lot)

- Écrans de l'espace organisateur pour les catégories, le type des éléments et les réglages de la session
  (l'API est prête) ; affichage des catégories et du « vous votez pour … » sur la page publique.
- Contraction (plus tard, décision séparée) : `voting_session_id` obligatoire, colonnes de vote de `contests`
  réduites à une copie.
- Packs : l'unicité `(événement, nombre de votes)` est conservée pour l'instant ; deux sessions ne peuvent pas
  avoir un pack de même taille. À assouplir lors de l'interface multi-sessions.
