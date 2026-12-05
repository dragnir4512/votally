# Phase 7 — Refonte UX/UI globale et cohérence visuelle

Objectif : une plateforme professionnelle, moderne et cohérente pour les visiteurs comme pour les organisateurs,
sur la base de la nouvelle architecture (types d'événements, sessions de vote, mini-sites, billetterie, Mercy Pay, tableaux de bord).

## 1. Identité visuelle : rouge, blanc, noir

| Jeton | Valeur | Usage |
|---|---|---|
| `--vt-red` | `#D71920` | Rouge VOTALLY (le même que l'ancienne version) : action principale, accent, état « en direct » |
| `--vt-black` | `#111114` | Fonds forts (en-têtes, héros, barres), état « terminé », succès |
| blanc | `#FFFFFF` | Fond des pages et des cartes |
| gris (`--vt-ink`, `--vt-muted`, `--vt-line`…) | tirés du noir | Textes secondaires, bordures, fonds discrets |

* Fichiers : `web/app/ui.css` (jetons, boutons, états, pages publiques), `web/app/event.css` (pages d'un événement, feuilles de vote et de billetterie),
  `web/app/organizer.css` (authentification, espace organisateur). Ils sont chargés après `globals.css` et réalignent les anciens jetons (`--primary`, `--muted`…).
* Les verts, jaunes, bleus et navy de l'interface ont été remplacés par des gris et le noir (statuts, succès, avertissements, classement, compte, billetterie, éditeur).
  Seuls restent les couleurs de marque tierces reconnaissables : MTN (jaune), Orange Money (orange), WhatsApp (vert).
* Les **thèmes des mini-sites** (phase 3) ne sont pas modifiés : ils restent un choix de l'organisateur. La couleur principale d'un événement sans mini-site
  sert d'accent sur sa page (rouge VOTALLY par défaut).
* États communs (`web/components/ui/States.tsx`) : `Spinner`, `Skeleton`, `SkeletonCards`, `Notice` (info, succès, avertissement, erreur — les erreurs sont annoncées
  avec `role="alert"`), `EmptyState`, `Brand`.
* Accessibilité : contraste AA des textes, focus visible rouge, liens d'évitement, `aria-current` dans les navigations, menus mobiles accessibles
  (le menu public fonctionne sans JavaScript), animations coupées avec `prefers-reduced-motion`.

## 2. Interfaces publiques (7.1)

| Page | Adresse | Contenu (données réelles de l'API) |
|---|---|---|
| Accueil | `/` | Événement à la une, chiffres réels (événements publiés, votes ouverts, participants), votes en cours, catégories, parcours organisateur |
| Présentation | `/presentation` | Fonctionnalités, types d'événements, **tarifs lus dans l'API** (commission votes 8 %, billets 5 %), questions fréquentes |
| Découverte | `/evenements` | Recherche (nom, organisateur, ville), filtres catégorie / type / état (votes ouverts, bientôt, terminés), tri, pagination. Fonctionne sans JavaScript (formulaire GET). |
| Catégories | `/categories`, `/categories/<code>` | Catégories de la plateforme avec nombre d'événements, puis liste filtrable de la catégorie |
| Page d'événement | `/<slug>` (+ `/candidats`, `/classement`, `/reglement`, `/a-propos`) | Refonte complète de la page sans mini-site : état du vote, compte à rebours, vocabulaire du type (Candidates, Nommés, Équipes…), participants, classement, informations pratiques, partage. Mêmes comportements qu'avant (sélection, feuille de vote, billets, FR/EN). |
| Profil participant | `/<slug>/c/<n>` | Photo, présentation, vote direct, partage, autres participants |
| Vote et paiement | feuilles existantes | Restylées (champ actif, choix de paiement, totaux, attente, succès, échec). Le montant reste calculé par le serveur. |
| Billetterie | feuille existante + `/paiement/billets/<ref>` | Restylées ; confirmation en noir et blanc |

Un événement avec un mini-site publié affiche toujours son mini-site (phase 3).

## 3. Interfaces organisateur (7.2)

* **Inscription / connexion / mot de passe oublié** : écran partagé (panneau de marque noir + formulaire), étapes indiquées (« Étape 1 sur 2 »).
  Après la vérification du compte, l'organisateur arrive sur le démarrage.
* **Démarrage** `/espace/bienvenue` : progression calculée sur les données réelles (compte vérifié, premier événement, au moins deux participants,
  publication, identité vérifiée pour les retraits ; mini-site facultatif). Bandeau « Continuer le démarrage » sur le tableau de bord tant que ce n'est pas fini.
* **Création** `/espace/nouveau` en trois étapes : 1. choix du type (cartes avec rubriques incluses et optionnelles, depuis le catalogue),
  2. configuration (brouillon), 3. participants avec le vocabulaire du type.
* **Configuration** : nouvelle option « Afficher dans Découvrir » (propriétaire seulement).
* **Tableau de bord, gestion d'événement, participants, votes, billetterie, mini-site, finances, administration** : même structure fonctionnelle,
  palette réalignée, filtres de statut sur une ligne, accès direct à la page publique et à l'éditeur depuis l'en-tête de l'événement,
  textes « concours » remplacés par « événement » là où ils visent tous les types.

## 4. API et base de données

* Migration **031** (additive, script `down` fourni) : `contests.listed_in_discovery boolean NOT NULL DEFAULT true` + index partiel ;
  slugs réservés `evenements`, `categories`, `presentation`, `organisateurs`, `decouvrir` (avertissement si un événement existant les porte déjà).
* `GET /public/events` — liste publique. Filtres `q`, `category`, `type`, `status` (`live` | `upcoming` | `ended`), `sort` (`popular` | `recent` | `ending`), `page`, `limit` (≤ 48).
  Ne renvoie que les événements publiés (actifs, en pause, terminés), publics, non masqués par la modération et listés. Le nombre de votes n'est donné que si
  le classement de la session principale est public et affiche les votes. Aucune donnée privée (identifiants internes, recettes, propriétaire).
* `GET /public/catalog` — catégories et types actifs avec nombre d'événements listés, totaux, commissions en vigueur.
* `GET /public/categories/:code` — libellé d'une catégorie active.
* `GET /public/contests/:slug` renvoie en plus `eventType` (vocabulaire) et `platformCategory`.
* `PATCH /contests/:id` accepte `listedInDiscovery` (réservé au propriétaire, comme la visibilité).
* Limite de débit propre aux adresses de découverte (120 / min / IP), sans changer celle des pages d'événements.

Cache : les pages publiques sont régénérées toutes les 30 s (accueil, découverte) ou 60 s (catégories, présentation). Un événement publié apparaît donc
dans « Découvrir » au plus tard 30 s après sa publication.

## 5. Tests

* Web : `npm run web:test` — 75 tests, dont `test/phase7.test.tsx` (libellés, carte d'événement, états, démarrage, option Découvrir).
* API : `npm run api:test` — 113 tests, dont `test/discovery-phase7.test.ts` (filtrage brouillons / privés / masqués / retirés, filtres, pagination,
  catalogue, vocabulaire, slugs réservés, droits du gestionnaire).
* `npm run db:test`, `tsc --noEmit` (API et web) et `next build` passent.
* Parcours vérifiés dans un vrai navigateur (Chromium, ordinateur et iPhone 13) sur le build de production avec l'API réelle et un jeu de données créé
  par l'API (`node scripts/seed-showcase.mjs`) : découverte et recherche, vote payant (simulateur de paiement, total passé de 126 à 127),
  achat de billets jusqu'à la confirmation, inscription → démarrage → choix du type → configuration → participants → publication → apparition dans « Découvrir ».
  Aucune erreur JavaScript. Captures : fichiers du projet, dossier `phase7/`.

## 6. Limites connues

* La police reste celle du système (Inter si installée) : aucune police n'est téléchargée depuis un service externe.
* Les feuilles de vote et de billetterie gardent leur structure (phases 2 à 5) ; seule leur apparence change.
* Les textes « candidat » de la feuille de vote restent génériques (le vocabulaire du type est appliqué aux pages, pas encore aux messages de la feuille).
* L'anglais couvre les pages d'événement ; l'interface organisateur et les pages de la plateforme sont en français.
