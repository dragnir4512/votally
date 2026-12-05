# VOTALLY — Phase 1 : architecture multi-événements

Date : 5 décembre 2026 · Base étudiée : branche `claude/epic-gates-5cwi1l` (migrations 001 → 023)
Statut : **document de conception, aucune ligne de code ni migration modifiée.**

---

## 0. Résumé en une page

1. **Un « concours » devient un cas particulier d'« événement ».** La table `contests` reste la table des événements : on ne la renomme pas (voir §3.1). On lui ajoute un type, des modules activables et un champ de données propres au type.
2. **Socle commun + modules.** Le socle (identité, dates, statut, équipe, mini-site, finances) est identique pour tous les événements. Les fonctionnalités (vote, billetterie, participants, programme, résultats, galerie…) sont des **modules** activés événement par événement.
3. **Les types d'événements sont des données, pas du code.** Un type (`event_types`) décrit : les modules proposés par défaut, le vocabulaire (« candidates », « artistes », « équipes »…) et le **schéma du formulaire** de création. Ajouter un type = insérer une ligne. Ajouter une *fonctionnalité* nouvelle = écrire un module.
4. **On réutilise ce qui existe.** `candidates` devient la table des participants (personnes, équipes, artistes, projets), `vote_orders`/`votes` restent le moteur de vote, `ticket_*` reste la billetterie, `payments`/`ticket_payments`/`ledger_*` restent la finance. Dix tables sont nouvelles, aucune n'est supprimée.
5. **Migration par expansion puis contraction.** Les migrations 024 → 031 sont **additives** : elles ajoutent, remplissent et n'enlèvent rien. Chaque migration a son script de retour arrière. Les anciens concours deviennent des événements de type « Concours » avec un module Vote, sans changement visible pour les votants.

---

## 1. Ce que l'existant fait déjà (constat)

| Besoin de la phase 1 | Déjà présent | Où |
|---|---|---|
| Comptes, sessions, rôles globaux | ✅ | `users`, `user_sessions`, `otp_codes` (rôle `creator`/`admin`) |
| Identité légale de l'organisateur | ✅ | `creator_kyc` (individu ou organisation, RCCM, NIU, compte de retrait) |
| Équipe par événement | ✅ | `contest_members` (`owner`/`manager`/`viewer`) |
| Événement (nom, slug, dates, statut, visibilité) | ✅ (concours) | `contests` + `contest_status_history` |
| Catégorie de l'événement | ⚠ texte libre | `contests.category` |
| Participants / candidats | ✅ (personnes) | `candidates` (numéro, nom, description, photo, ordre, actif) |
| Règles de vote | ✅ mais 1 seul vote par concours | colonnes `contests.vote_type`, `vote_price_xaf`, `max_choices_per_vote`, `free_votes_*`, `results_display` + `vote_packs` |
| Votes | ✅ immuables, comptés | `vote_orders`, `vote_order_choices`, `votes`, `candidate_vote_counts` |
| Paiements | ✅ deux flux séparés volontairement | `payments` (votes), `ticket_payments` (billets), `webhook_events` |
| Comptabilité | ✅ grand livre équilibré | `ledger_accounts`, `ledger_transactions`, `ledger_entries` |
| Billetterie | ✅ | `ticket_types`, `ticket_orders`, `ticket_order_items`, `tickets` (migration 023) |
| Mini-site | ⚠ en JSON dans le concours | `contests.theme` (couleur, gabarit `editorial`/`spotlight`/`minimal`, `logoKey`), `contests.site_content` (accroche, concept, lieu, contacts, réseaux), `banner_key` ; pages fixes `/[slug]`, `/a-propos`, `/candidats`, `/classement`, `/reglement` |
| Fichiers | ✅ | `uploads` (clé aléatoire, public/privé, `purpose`) |

**Ce qui bloque aujourd'hui un événement non-concours** (règles codées en dur, à rendre conditionnelles) :

- `contests_guard_update()` exige à l'activation un **règlement** et **au moins 2 candidats actifs** : un festival qui ne vend que des billets ne peut pas être publié.
- `status = 'active'` signifie à la fois « site publié », « votes ouverts » et « billets en vente » (`vote_orders_before_insert`, `routes/ticketing.ts`). On ne peut pas publier le site avant d'ouvrir les votes.
- Un seul jeu de règles de vote par événement : impossible d'avoir « Prix du public » + « vote par catégorie », ou deux tours.
- Les champs du formulaire sont figés (`ContestForm.tsx`, schéma zod `contestShape` de `routes/contests.ts`).
- Le contenu du mini-site est une liste fixe de clés (`site_content`), et les pages publiques sont fixes.

---

## 2. Architecture fonctionnelle

### 2.1 Les trois couches

```
┌──────────────────────────────────────────────────────────────────────┐
│ TYPES D'ÉVÉNEMENTS (données)                                         │
│ concours de beauté · talents · élection · musique · sport · festival │
│ cérémonie · associatif · étudiant · personnalisé · concours (ancien) │
│  → vocabulaire, modules par défaut, schéma du formulaire, gabarit    │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ configure
┌───────────────────────────────▼──────────────────────────────────────┐
│ MODULES (code, activables par événement)                             │
│ participants · catégories · vote · billetterie · programme ·         │
│ résultats · galerie · mini-site · (plus tard : sponsors, inscriptions│
│ en ligne, jury, accréditations…)                                     │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ s'appuient sur
┌───────────────────────────────▼──────────────────────────────────────┐
│ SOCLE COMMUN (inchangé dans ses principes)                           │
│ comptes · KYC · équipe et droits · événement (statut, dates, slug)   │
│ paiements Notch Pay · grand livre · retraits · fichiers · audit      │
└──────────────────────────────────────────────────────────────────────┘
```

**Règle d'extensibilité** : un nouveau *type* ne demande aucun déploiement (insertion dans `event_types`, éventuellement depuis l'administration). Un nouveau *module* demande du code, mais ne touche ni au socle ni aux autres modules.

### 2.2 Les modules

| Code | Rôle | S'appuie sur | Vérifications avant publication |
|---|---|---|---|
| `participants` | Candidats, artistes, équipes, projets, listes | `candidates` (étendue) | ≥ 1 participant actif (≥ 2 si le module `vote` est actif) |
| `categories` | Catégories internes (Miss/Mister, genres musicaux, poules…) | `event_categories` | — |
| `voting` | Une ou plusieurs sessions de vote | `voting_sessions`, `vote_*`, `votes` | règlement renseigné, ≥ 2 participants par session, dates cohérentes |
| `ticketing` | Billets, stock, QR, contrôle d'entrée | `ticket_*` (023) | ≥ 1 type de billet actif ; KYC conseillé |
| `schedule` | Programme (horaires, scènes, matchs) | `event_schedule_items` | — |
| `results` | Résultats officiels (sport, palmarès, jury) | `event_schedule_items.result` + `event_results` | — |
| `gallery` | Photos et vidéos de l'événement ou des participants | `event_media` + `uploads` | — |
| `website` | Mini-site (toujours actif) | `event_websites`, `website_sections` | une section d'accueil |

Côté code, chaque module est un dossier `api/src/modules/<code>/` exposant le même contrat :

```ts
interface EventModule {
  code: string;                                  // 'voting', 'ticketing'…
  settingsSchema: ZodType;                       // réglages du module pour un événement
  publishChecks(eventId): Promise<Check[]>;      // alimente la liste de contrôle « avant publication »
  router?: Router;                               // routes /events/:id/<module>/…
  publicSections?: SectionKind[];                // sections de mini-site qu'il fournit
}
```

L'espace organisateur affiche ses onglets à partir des modules actifs (aujourd'hui `ContestAdmin.tsx` a une liste fixe : Vue d'ensemble, Candidats, Votes, Billetterie, Configuration, Équipe).

### 2.3 Types d'événements proposés (données initiales)

| Code | Libellé | Participants appelés | Modules par défaut | Modules proposés |
|---|---|---|---|---|
| `contest` | Concours (historique) | Candidats | participants, voting, website | ticketing, gallery |
| `beauty_pageant` | Concours de beauté | Candidates / candidats | participants, categories, voting, gallery, website | ticketing, schedule |
| `talent_show` | Concours de talents | Talents | participants, categories, voting, gallery, website | ticketing, schedule, results |
| `election` | Élection / compétition | Candidats / listes | participants, voting, website | categories, results |
| `music` | Événement musical | Artistes / groupes | participants, schedule, gallery, website | categories, voting, ticketing |
| `sport` | Compétition sportive | Équipes / athlètes | participants, categories, schedule, results, website | voting, ticketing, gallery |
| `festival` | Festival | Artistes / exposants | schedule, ticketing, gallery, website | participants, voting |
| `awards` | Cérémonie, récompenses | Nommés | participants, categories, voting, website | ticketing, results |
| `association` | Événement associatif | Intervenants | schedule, website | participants, ticketing, voting |
| `student` | Événement étudiant | Participants | participants, website | categories, voting, ticketing, schedule |
| `custom` | Autre événement | Participants | website | tous |

`contest` est le type attribué automatiquement aux concours existants (§5). Il reproduit exactement le comportement actuel.

### 2.4 Formulaires conditionnels : un seul moteur, des schémas par type

Le principe du formulaire actuel est conservé (sections, validation côté serveur, verrouillage des champs sensibles après publication). Ce qui change : la liste des champs vient du type.

Chaque type porte un `form_schema` (JSON) en étapes et champs :

```json
{
  "version": 1,
  "steps": [
    { "key": "identity", "title": {"fr": "Informations", "en": "Details"},
      "fields": [
        { "key": "name",        "target": "core",    "required": true,
          "label": {"fr": "Nom du concours"} },
        { "key": "description", "target": "core",    "widget": "richtext",
          "label": {"fr": "Présentation"} },
        { "key": "rules",       "target": "core",    "requiredIfModule": "voting",
          "label": {"fr": "Règlement"} },
        { "key": "discipline",  "target": "details", "widget": "select",
          "options": ["football", "basketball", "athlétisme", "autre"],
          "label": {"fr": "Discipline"}, "onlyForTypes": ["sport"] }
      ] }
  ]
}
```

- `target: "core"` : colonne existante de `contests` (nom, description, règlement, dates, organisateur…). Le moteur sait l'écrire, la valider et la verrouiller comme aujourd'hui.
- `target: "details"` : clé de la nouvelle colonne `contests.details` (JSONB), propre au type (discipline, genre musical, lieu de la finale…).
- Types de champs (`widget`) limités à une liste connue : texte, texte long, nombre, date, sélection, multi-sélection, booléen, URL, téléphone, image. Le serveur **génère le schéma zod** depuis le JSON : aucune donnée non décrite n'est acceptée, et la taille de `details` est bornée (16 Ko).
- Les listes (candidats, artistes, catégories, programme, photos) ne sont **pas** des champs du formulaire : ce sont les écrans des modules, enchaînés dans l'assistant.
- **Versionnement** : `contests.event_type_version` garde la version du schéma utilisée. Changer un schéma ne casse jamais un événement existant ; les anciens événements s'affichent avec leur version.

Exemples de champs `details` par type :

| Type | Champs propres (`details`) |
|---|---|
| Beauté | édition, titre décerné, critères d'éligibilité (âge, taille…), lieu de la finale |
| Musique | genres musicaux, lieu / salle, scènes, organisateur technique |
| Sport | discipline, format (championnat, élimination, poules), nombre de manches, règlement sportif |
| Élection | instance concernée, corps électoral, mode de scrutin (vote unique, plusieurs choix) |
| Festival | thème, lieux, nombre de jours |

### 2.5 Statuts : séparer publication, vote et vente

Aujourd'hui un seul statut pilote tout. **Décision validée par Dorcas (5/12/2026)** : la publication de l'événement et l'ouverture des votes sont distinctes ; un organisateur peut publier son site et lancer les votes plus tard.

- **Statut de l'événement** (`contests.status`, inchangé : `draft → active → paused → closed → archived`) = visibilité du mini-site et cycle de vie global. `active` signifie « publié ».
- **Statut de chaque session de vote** (`voting_sessions.status` : `scheduled`, `open`, `paused`, `closed`) = ouverture des votes, avec ses propres dates.
- **Billetterie** : déjà pilotée par `ticket_types.sales_start_at/sales_end_at/is_active`.

Pour les concours existants, la session de vote unique suit le statut du concours (synchronisation automatique, §5.3) : le comportement reste identique.

---

## 3. Modèle de données

### 3.1 Décision : on garde le nom `contests` dans la base

Renommer `contests` en `events` toucherait 96 occurrences rien que dans `routes/contests.ts`, une vingtaine de fonctions PL/pgSQL (votes, paiements, grand livre, billetterie, retraits), les index et les contraintes nommées, et les identifiants comptables `contest_id`. Le bénéfice est uniquement cosmétique et le risque porte sur l'argent.

Donc :
- **Base** : la table reste `contests`, la colonne reste `contest_id`. Une **vue `events`** en lecture seule est ajoutée pour les nouveaux développements et les rapports.
- **API** : nouvelles routes `/events/...` ; les routes `/contests/...` restent des alias stables (même code).
- **Interface** : on parle d'« événement » partout ; « concours » ne reste que pour les événements de type concours.

Un renommage physique pourra être réexaminé plus tard, isolément, quand tout le code passera par la couche « events ».

### 3.2 Correspondance entre les entités demandées et le schéma réel

| Entité demandée | Décision | Table réelle |
|---|---|---|
| Users | **Existe** | `users` |
| Organizers | **Pas de nouvelle table pour l'instant.** Un organisateur = un `user` (rôle `creator`) + son dossier `creator_kyc`. Le nom affiché reste `contests.organizer_name`. Une table `organizer_profiles` (logo, bio, page publique de l'organisateur, organisation à plusieurs) est prévue en phase ultérieure si on veut une page « tous les événements de X ». | `users`, `creator_kyc`, `contest_members` |
| Events | **Existe** (étendue) | `contests` + vue `events` |
| EventTypes | **Nouvelle** | `event_types` |
| EventCategories | **Nouvelle.** Attention, deux notions : la *catégorie de l'événement* (« Beauté », « Sport ») est remplacée par le type ; `contests.category` reste un libellé libre facultatif. Les *catégories internes* (Miss / Mister, Rap / Afro, U17 / Seniors) vont dans `event_categories`. | `event_categories` |
| EventParticipants | **Existe** (étendue) : `candidates` devient la table des participants, avec un `kind`. | `candidates` |
| EventTeams | **Pas de table séparée** : une équipe est un participant `kind = 'team'`. Ses membres (joueurs, musiciens), si besoin, vont dans `participant_members`. | `candidates` + `participant_members` |
| EventCandidates | **Pas de table séparée** : un candidat est un participant `kind = 'person'`. Créer trois tables obligerait les votes à pointer vers trois cibles. | `candidates` |
| VotingSessions | **Nouvelle** | `voting_sessions` |
| VotingRules | **Pas de table séparée** : les règles sont des colonnes de `voting_sessions` (mêmes colonnes qu'aujourd'hui dans `contests`), contrôlées par contraintes SQL. Une table clé/valeur perdrait ces contrôles. | `voting_sessions` |
| Votes | **Existe** (+ `voting_session_id`) | `vote_orders`, `vote_order_choices`, `votes`, `candidate_vote_counts` |
| PaymentTransactions | **Existe**, deux tables volontairement séparées (cf. `docs/TICKETING.md`). Ajout d'une **vue** `payment_transactions` (UNION des deux) pour l'administration et les rapports. | `payments`, `ticket_payments`, `ledger_*` |
| Tickets / TicketTypes | **Existent** (023), rien à changer | `tickets`, `ticket_types`, `ticket_orders`, `ticket_order_items` |
| EventWebsites | **Nouvelle** (1 par événement), remplace à terme `theme` + `site_content` | `event_websites` |
| WebsiteThemes | **Nouvelle** (catalogue : les 3 gabarits actuels `editorial`, `spotlight`, `minimal` + futurs) | `website_themes` |
| WebsiteSections | **Nouvelle** | `website_sections` |
| WebsiteAssets | **Pas de nouvelle table de fichiers** : `uploads` reste le registre unique (sécurité, quotas, clés aléatoires). On élargit ses `purpose` et on ajoute `event_media` pour l'usage (galerie, vidéos). | `uploads` + `event_media` |
| *(non demandé, nécessaire)* Programme | **Nouvelle** | `event_schedule_items` |
| *(non demandé, nécessaire)* Modules actifs | **Nouvelle** | `event_modules` |

Bilan : **10 nouvelles tables** (`event_types`, `event_modules`, `event_categories`, `participant_members`, `voting_sessions`, `event_media`, `event_websites`, `website_themes`, `website_sections`, `event_schedule_items`), **2 vues**, des colonnes ajoutées à 6 tables existantes. Aucune table supprimée.

### 3.3 Schéma

```mermaid
erDiagram
  users ||--o{ contests : "possède"
  users ||--o{ contest_members : ""
  users ||--o| creator_kyc : ""
  event_types ||--o{ contests : "type"
  contests ||--o{ contest_members : "équipe"
  contests ||--o{ event_modules : "modules actifs"
  contests ||--o{ event_categories : ""
  contests ||--o{ candidates : "participants"
  event_categories ||--o{ candidates : ""
  candidates ||--o{ participant_members : "membres d'équipe"
  contests ||--o{ voting_sessions : ""
  voting_sessions ||--o{ vote_packs : ""
  voting_sessions ||--o{ vote_orders : ""
  vote_orders ||--o{ votes : ""
  vote_orders ||--o{ payments : ""
  contests ||--o{ ticket_types : ""
  ticket_types ||--o{ tickets : ""
  ticket_orders ||--o{ ticket_payments : ""
  contests ||--|| event_websites : "mini-site"
  website_themes ||--o{ event_websites : ""
  event_websites ||--o{ website_sections : ""
  contests ||--o{ event_media : ""
  uploads ||--o{ event_media : ""
  contests ||--o{ event_schedule_items : "programme"
```

### 3.4 Détail des tables nouvelles et des colonnes ajoutées

Conventions reprises de l'existant : UUID, `created_at/updated_at` + `set_updated_at()`, contraintes `CHECK` en base, messages d'erreur en français, suppression douce (`is_active`) dès qu'une donnée est référencée.

**`event_types`**
```
code               text PRIMARY KEY            -- 'beauty_pageant', 'music'…  (format ^[a-z][a-z0-9_]{2,39}$)
label              jsonb NOT NULL              -- {"fr": "...", "en": "..."}
description        jsonb
icon               text
vocabulary         jsonb NOT NULL DEFAULT '{}' -- {"participant": {"fr":"Artiste","fr_pl":"Artistes"}, "vote": {...}}
default_modules    text[] NOT NULL             -- activés à la création
allowed_modules    text[] NOT NULL             -- proposés
form_schema        jsonb NOT NULL              -- §2.4
form_version       integer NOT NULL DEFAULT 1
default_theme      text REFERENCES website_themes(code)
sort_order         integer NOT NULL DEFAULT 0
is_active          boolean NOT NULL DEFAULT true   -- masqué du choix, jamais supprimé
```
Historique des schémas : `event_type_versions(type_code, version, form_schema, created_at)`, immuable (`block_mutation`), pour relire un événement créé avec une ancienne version. *(Table technique, comptée avec `event_types`.)*

**`contests`** — colonnes ajoutées
```
event_type          text NOT NULL DEFAULT 'contest' REFERENCES event_types(code)
event_type_version  integer NOT NULL DEFAULT 1
details             jsonb NOT NULL DEFAULT '{}'  CHECK (jsonb_typeof = 'object' AND taille ≤ 16 Ko)
published_at        timestamptz                  -- première publication du site
venue               jsonb                        -- {name, city, address, mapUrl} : sort de site_content.location
```
Verrou : `event_type` modifiable uniquement en brouillon (ajout dans `contests_guard_update`).

**`event_modules`**
```
contest_id   uuid REFERENCES contests(id) ON DELETE CASCADE
module       text CHECK (module IN ('participants','categories','voting','ticketing','schedule','results','gallery','website'))
enabled      boolean NOT NULL DEFAULT true
settings     jsonb NOT NULL DEFAULT '{}'
PRIMARY KEY (contest_id, module)
```
Un module désactivé n'est jamais supprimé s'il porte des données (votes, billets vendus) : la désactivation est refusée en base dès qu'un vote ou un billet confirmé existe.

**`event_categories`**
```
id, contest_id, name, description, sort_order, is_active
UNIQUE (contest_id, name), UNIQUE (id, contest_id)
```

**`candidates`** — colonnes ajoutées (la table garde son nom)
```
kind          text NOT NULL DEFAULT 'person' CHECK (kind IN ('person','team','group','artist','project','list','item'))
category_id   uuid  -- FK composite (category_id, contest_id) → event_categories(id, contest_id)
profile       jsonb NOT NULL DEFAULT '{}'   -- champs propres au type : âge, ville, instrument, club…
```
Le `number` (numéro de passage, utilisé dans les URL `/c/<numéro>`) reste unique par événement.

**`participant_members`** (membres d'une équipe ou d'un groupe)
```
id, participant_id → candidates(id) ON DELETE CASCADE, name, role, image_key, sort_order
```

**`voting_sessions`** (porte les « VotingRules »)
```
id                     uuid PK
contest_id             uuid NOT NULL REFERENCES contests(id)
name                   text NOT NULL                  -- « Vote du public », « Prix Révélation », « 1er tour »
category_id            uuid NULL                      -- session limitée à une catégorie
status                 text CHECK (IN ('scheduled','open','paused','closed'))
is_primary             boolean NOT NULL DEFAULT false -- une seule par événement ; celle des anciens concours
vote_type              text CHECK (IN ('free','paid','mixed'))       -- mêmes règles qu'aujourd'hui
vote_price_xaf         integer
max_choices_per_vote   smallint
free_votes_per_period  smallint
free_vote_period_hours integer
results_display        text CHECK (IN ('realtime','on_close','hidden'))
starts_at, ends_at, opened_at, closed_at
sort_order
UNIQUE (id, contest_id)
CONSTRAINT price_matches_type  -- copie de contests_price_matches_type
UNIQUE INDEX (contest_id) WHERE is_primary
```
Les mêmes verrous qu'aujourd'hui s'appliquent : prix et type de vote figés dès l'ouverture de la session.

**Tables de vote existantes** — colonne ajoutée `voting_session_id`
- `vote_packs.voting_session_id` (packs propres à une session)
- `vote_orders.voting_session_id` (+ FK composite `(voting_session_id, contest_id)`)
- `votes.voting_session_id` (dénormalisé, comme `contest_id`, pour les classements)
- `candidate_vote_counts` : clé primaire actuelle `candidate_id` → devient `(voting_session_id, candidate_id)`. C'est le seul changement de clé du plan, traité en deux temps (§5.2, phase de contraction).

Le grand livre **ne change pas** : il est indexé par `contest_id`, et l'argent d'un événement reste l'argent d'un événement, quelle que soit la session.

**`event_websites`** (1 par événement)
```
contest_id      uuid PK REFERENCES contests(id) ON DELETE CASCADE
theme_code      text NOT NULL REFERENCES website_themes(code)
settings        jsonb NOT NULL DEFAULT '{}'  -- couleurs, polices, logoKey, bannerKey, favicon, réseaux sociaux
draft_version   integer NOT NULL DEFAULT 1
published_version integer                    -- version visible du public
published_at    timestamptz
custom_domain   citext UNIQUE                -- plus tard
```

**`website_themes`** (catalogue)
```
code text PK ('editorial','spotlight','minimal'…), label jsonb, preview_key, supported_sections text[], is_active
```

**`website_sections`**
```
id, contest_id, kind, position, is_visible, content jsonb, version (brouillon/publiée)
kind IN ('hero','about','participants','ranking','rules','schedule','results','tickets','gallery','sponsors','faq','contact','custom_text')
```
Chaque `kind` a un schéma de `content` validé par l'API. Les sections « dynamiques » (participants, classement, billets, programme) n'ont presque pas de contenu : elles affichent les données du module correspondant. Les pages actuelles `/a-propos`, `/candidats`, `/classement`, `/reglement` deviennent des sections ; leurs URL restent valides.

**Prévisualisation** : l'organisateur modifie la version brouillon des sections ; `/[slug]?preview=<jeton signé>` affiche le brouillon (jeton court, réservé aux membres). « Publier » copie le brouillon vers la version publiée.

**`event_media`** (galeries, vidéos)
```
id, contest_id, participant_id NULL, kind CHECK (IN ('photo','video')),
upload_key NULL REFERENCES uploads(key),     -- photo hébergée chez nous
video_url  NULL                              -- vidéo : lien YouTube / Facebook / TikTok (liste blanche de domaines)
caption, sort_order, is_active
CHECK ((kind='photo' AND upload_key IS NOT NULL) OR (kind='video' AND video_url IS NOT NULL))
```
Les vidéos sont des **liens**, pas des fichiers hébergés : coût de stockage et de bande passante trop élevé pour l'instant. `uploads.purpose` reçoit `event_media`, `participant_media`, `site_asset`.

**`event_schedule_items`** (programme, matchs)
```
id, contest_id, title, description, starts_at, ends_at, location, category_id NULL,
participant_ids uuid[]           -- artistes d'un créneau, équipes d'un match
result jsonb                     -- score, classement d'une manche (module results)
sort_order
```
Les résultats « officiels » (palmarès final, décision du jury) sont saisis par l'organisateur et publiés séparément du classement des votes.

**Vues**
- `events` : `SELECT … FROM contests JOIN event_types …` (lecture seule).
- `payment_transactions` : `payments` (source `vote`) UNION ALL `ticket_payments` (source `ticket`), colonnes communes (provider, méthode, statut, montant, frais, dates, référence).

### 3.5 Règles en base qui deviennent conditionnelles

| Règle actuelle | Nouvelle règle |
|---|---|
| Activation : règlement obligatoire | Obligatoire si le module `voting` est actif |
| Activation : ≥ 2 candidats actifs | ≥ 2 si `voting` actif ; ≥ 1 si seulement `participants` ; aucune sinon |
| Vote accepté si `contests.status = 'active'` + dates du concours | Événement `active` **et** session `open` + dates de la session |
| Prix / type de vote verrouillés après lancement du concours | Verrouillés après ouverture de la session |
| Billets vendus si `contests.status = 'active'` | Inchangé + module `ticketing` actif |

---

## 4. Parcours organisateur

### 4.1 Vue d'ensemble

```
Inscription / connexion
   ↓
/espace  « Mes événements »  (cartes : type, statut, votes, billets vendus, solde)
   ↓  [Créer un événement]
/espace/nouveau  — assistant en étapes, brouillon enregistré dès l'étape 3
   1. Type d'événement        (cartes illustrées, « Autre » toujours présent)
   2. (fusionné avec 1)        choix du type = choix du formulaire
   3. Informations             formulaire généré depuis le type → crée le brouillon
   4. (fusionné avec 3)        les champs « details » sont dans les mêmes étapes
   5. Fonctionnalités          modules proposés par le type, cochables
   6. Participants             candidats / artistes / équipes, catégories, import par liste collée, photos
   7. Votes                    si module vote : sessions, gratuit/payant, prix, packs, quotas, affichage des résultats
   8. Billetterie              si module billetterie : types de billets, prix, stock, dates de vente
   9. Mini-site                thème, couleurs, logo, bannière, sections (ordre, visibilité, contenu)
  10. Aperçu et publication    liste de contrôle générée par les modules, aperçu, « Publier »
   ↓
/espace/<id>  — tableau de bord de l'événement (onglets = modules actifs)
```

Points de conception :

- **Brouillon tôt** : le brouillon est créé dès que le nom est saisi (étape 3), comme aujourd'hui. Les étapes suivantes sont accessibles à tout moment depuis le tableau de bord : l'assistant est un raccourci, pas un tunnel obligatoire.
- **Liste de contrôle** : chaque module fournit ses vérifications (§2.2). Le bouton « Publier » n'est actif que si tout est vert ; les points facultatifs (KYC pour encaisser, photos manquantes) sont signalés sans bloquer.
- **Publication ≠ ouverture des votes** : on peut publier le site (présentation des candidats, vente de billets) et ouvrir les votes plus tard, automatiquement aux dates de la session ou manuellement.
- **Vocabulaire** : tous les libellés de l'interface organisateur et du mini-site viennent de `event_types.vocabulary` (« Ajouter un artiste », « Classement des équipes »).
- **Mobile d'abord** : une étape = un écran ; enregistrement automatique ; reprise là où l'on s'est arrêté.

### 4.2 Écrans de l'espace organisateur

| Écran | Aujourd'hui | Demain |
|---|---|---|
| `/espace` | Liste de mes concours | Liste de mes événements, filtrée par statut / type |
| `/espace/nouveau` | Formulaire unique | Assistant en étapes (ci-dessus) |
| `/espace/<id>` onglets | 6 onglets fixes | Vue d'ensemble · un onglet par module actif · Mini-site · Configuration · Équipe |
| `/espace/<id>/apercu` | — | Aperçu du brouillon du mini-site |
| `/espace/compte` | KYC, retraits | Inchangé |

### 4.3 Droits

La matrice de `docs/permissions.md` est conservée et étendue :

| Action | owner | manager | viewer |
|---|:-:|:-:|:-:|
| Changer le type (brouillon seulement) | ✅ | ❌ | ❌ |
| Activer / désactiver un module | ✅ | ❌ | ❌ |
| Créer une session de vote, fixer les prix | ✅ | ❌ | ❌ |
| Ouvrir / fermer une session de vote | ✅ | ❌ | ❌ |
| Gérer participants, catégories, programme, galerie | ✅ | ✅ | ❌ |
| Modifier le mini-site (brouillon) | ✅ | ✅ | ❌ |
| Publier le mini-site | ✅ | ❌ | ❌ |
| Saisir les résultats officiels | ✅ | ✅ | ❌ |

---

## 5. Stratégie de migration

### 5.1 Principes

1. **Expansion puis contraction.** Les migrations de la phase 2 ne font qu'ajouter (tables, colonnes nullables ou avec défaut, vues). Aucune colonne existante n'est supprimée ni renommée tant que le nouveau code n'a pas tourné en production.
2. **Une migration = un sujet, avec son retour arrière.** Le runner actuel (`scripts/migrate.js`) ne sait qu'appliquer. On ajoute :
   - un fichier `db/migrations/down/NNN_nom.down.sql` par migration ;
   - une commande `npm run db:migrate -- down NNN` qui exécute le `.down.sql` dans une transaction et retire la ligne de `schema_migrations`.
3. **Retour arrière sûr par construction** : chaque script `down` commence par vérifier qu'aucune donnée *nouvelle et irréversible* n'existe (ex. un vote rattaché à une session secondaire, un événement d'un type autre que `contest` déjà publié). S'il en trouve, il **refuse** avec un message clair plutôt que de perdre des données.
4. **Remplissage idempotent** : chaque reprise de données (`backfill`) peut être relancée sans effet de bord (`INSERT … ON CONFLICT DO NOTHING`, `UPDATE … WHERE nouvelle_colonne IS NULL`).
5. **Les principes financiers ne bougent pas** : montants recalculés côté serveur, tables de votes, paiements et grand livre immuables, webhooks vérifiés auprès du prestataire. Aucune migration ne modifie une ligne de `votes`, `payments`, `ticket_payments` ou `ledger_*` en dehors d'ajouts de colonnes.
6. **Code compatible avec les deux schémas** pendant la transition : le code de la phase 2 lit les nouvelles tables si elles sont remplies, sinon les anciennes colonnes.
7. **Sauvegarde vérifiée** (dump + restauration testée) avant chaque migration en production.

### 5.2 Plan des migrations

> **Mise à jour phase 2 (5/12/2026)** : le moteur de vote (lots C et D) a été livré en premier, sous les numéros 024 (éléments votables, catégories), 025 (sessions de vote) et 026 (moteur sur les sessions). Les migrations ci-dessous non encore écrites (types, modules, mini-site, programme) prendront les numéros 027 et suivants. Détail : `docs/VOTING_ENGINE.md`.

| N° | Contenu | Remplissage des données existantes | Retour arrière (`down`) |
|---|---|---|---|
| 024 | `website_themes`, `event_types`, `event_type_versions` ; seed des 11 types et 3 thèmes | — | `DROP` des 3 tables (refusé si une colonne y fait référence : 025 doit être annulée d'abord) |
| 025 | `contests.event_type` (défaut `'contest'`), `event_type_version`, `details`, `published_at`, `venue` ; vue `events` | `event_type = 'contest'` pour tous ; `published_at = activated_at` ; `venue` depuis `site_content.location` (copie, l'original reste) | Refusé si un événement d'un autre type existe ; sinon `DROP COLUMN` |
| 026 | `event_modules` + garde « module porteur de données » | Chaque concours : `participants`, `voting`, `website` ; + `ticketing` s'il a des `ticket_types` | `DROP TABLE` |
| 027 | `event_categories`, `participant_members` ; `candidates.kind`, `category_id`, `profile` | `kind = 'person'` (défaut) | Refusé si catégories ou membres existent ; sinon `DROP` |
| 028 | `voting_sessions` ; `voting_session_id` **nullable** sur `vote_packs`, `vote_orders`, `votes` | Une session `is_primary` par concours, règles copiées depuis `contests` ; rattachement de toutes les commandes, votes et packs existants à cette session (par lots, hors heures de pointe : `votes` est la plus grosse table) | Refusé si une session non principale porte des commandes ; sinon `DROP COLUMN` + `DROP TABLE` |
| 029 | Synchronisation : trigger qui recopie les règles de vote de `contests` vers la session principale (et inversement) ; `vote_orders_before_insert` lit la session si `voting_session_id` est fourni, sinon le concours | — | Restaure les fonctions d'origine (texte de 004 conservé dans le `down`) |
| 030 | `event_websites`, `website_sections`, `event_media` ; `uploads.purpose` élargi | Un site par concours : `theme_code` = `theme.template` (défaut `editorial`), `settings` = `theme` ; sections créées depuis `site_content` + pages fixes actuelles ; `theme` et `site_content` **conservés** | `DROP` des tables ; contrainte `purpose` restaurée (refusé si des fichiers utilisent les nouveaux usages) |
| 031 | `event_schedule_items` ; vue `payment_transactions` ; règles d'activation conditionnelles (§3.5) | — | Restaure `contests_guard_update` d'origine (refusé si un événement publié n'a pas de module `voting`) |

**Phase de contraction (plus tard, non réversible, décision séparée)** : après au moins un cycle complet en production (un concours créé, voté, clos, payé, retiré dans le nouveau modèle) :
- `voting_session_id` passe `NOT NULL` ; la clé de `candidate_vote_counts` devient `(voting_session_id, candidate_id)` ;
- les colonnes de vote de `contests` deviennent de simples copies de la session principale (on ne les supprime pas tant que des exports ou rapports les lisent) ;
- `contests.theme` et `site_content` cessent d'être écrits.

Chaque étape de contraction est précédée d'une sauvegarde testée et validée par Dorcas.

### 5.3 Ce que vivent les concours existants

- **Votants** : aucune différence. Même adresse (`<slug>.votally.com`, `/c/<numéro>`), mêmes pages, mêmes prix, même paiement.
- **Organisateurs** : leur concours apparaît comme un événement de type « Concours », avec ses onglets habituels. Les champs qu'ils connaissent sont au même endroit.
- **Concours en cours de vote au moment de la migration** : la migration 028 n'interrompt pas les votes (ajout de colonne nullable, remplissage par lots). Les commandes créées pendant le remplissage sont rattachées par le dernier lot ; le trigger de 029 rattache automatiquement les nouvelles commandes à la session principale.
- **Résultats et argent** : `candidate_vote_counts` et le grand livre ne sont pas recalculés. Un contrôle `reconcile_vote_counts()` est lancé après 028 pour vérifier que les totaux par session égalent les totaux par concours.

### 5.4 Tests de migration (à automatiser en CI)

1. Base vide : `up` 001 → 031, puis `down` 031 → 024, puis `up` à nouveau : schéma identique (comparaison `pg_dump --schema-only`).
2. Base peuplée par `scripts/seed-demo.mjs` + données de test (concours gratuit, payant, mixte, avec billetterie, clos avec retrait) : après `up`, les 57 tests API et 34 tests web actuels passent sans modification ; `db/tests/invariants.sql` passe.
3. Mêmes tests après `down` complet.
4. Les scripts `down` refusent bien quand une donnée nouvelle existe.
5. Mesure de la durée du remplissage de 028 sur une copie de la base de production.

---

## 6. Découpage proposé pour la phase 2 (implémentation)

| Lot | Contenu | Dépend de |
|---|---|---|
| A | Runner `down` + migrations 024-026 + vue `events` + routes `/events` alias | — |
| B | Moteur de formulaire (schéma → zod côté API, rendu côté web) + assistant de création | A |
| C | Participants étendus, catégories, membres d'équipe (027) | A |
| D | Sessions de vote (028-029) | A, C |
| E | Mini-site par sections + aperçu + publication (030) | A |
| F | Programme, résultats, galerie, règles d'activation conditionnelles (031) | A, C |

Chaque lot est livrable seul, testé, et sans effet visible pour les concours existants.

---

## 7. Décisions (validées par Dorcas le 5 décembre 2026)

1. **Nom de la table** : on garde `contests` en base, avec une vue `events` (§3.1).
2. **Sessions de vote** : le modèle en permet plusieurs (`voting_sessions`), mais l'interface n'en gère qu'une au départ, la session principale. L'interface multi-sessions viendra plus tard sans changement de schéma.
3. **Vidéos** : liens externes uniquement (YouTube, Facebook, TikTok…), pas d'hébergement chez VOTALLY.
4. **Publication et ouverture des votes séparées** : un organisateur peut publier son site et lancer les votes plus tard (§2.5).
5. **Commission** : mêmes taux pour tous les types d'événements, soit 8 % sur les votes et 5 % sur les billets. Aucun taux par type dans `event_types` pour l'instant.
6. **Nouveaux types d'événements** : ajoutés par migration par l'équipe technique pour commencer. Une interface d'administration viendra plus tard.

> **Mise à jour phase 3 (5/12/2026)** : le mini-site par sections est livré sous le numéro **027** (et non 030). Détail : `docs/MINI_SITES.md`.
