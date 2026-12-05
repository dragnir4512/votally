# Phase 6 — Tableaux de bord et administration

Objectif : adapter l'espace organisateur et l'administration VOTALLY à la plateforme multi-événements.
Tout est construit sur l'existant (aucune table supprimée, aucune donnée effacée) ; chaque chiffre affiché vient de l'API.

## 1. Base de données — migration 029 (`029_management_admin.sql`, retour arrière `down/029_…`)

| Élément | Rôle |
|---|---|
| `event_types` | Types d'événements (11 types initiaux), vocabulaire (« Candidates », « Artistes »…), rubriques par défaut / proposées. Jamais supprimés (trigger), code non modifiable, `contest` toujours actif. |
| `contests.event_type` | Type de l'événement ; `contest` pour tous les concours existants. Modifiable uniquement en brouillon ; seulement vers un type actif. |
| `platform_categories` + `contests.category_code` | Catégories de la plateforme (beauté, musique…). L'ancienne saisie libre `contests.category` est conservée et n'est plus écrasée. |
| `users.staff_role` | Rôle dans l'équipe VOTALLY : `super_admin`, `finance`, `moderator`, `support`. Les administrateurs existants deviennent `super_admin` ; `make-admin` donne `super_admin`. |
| `contests.moderation_*` | Masquage d'un événement par la modération. Trigger : plus aucune commande (votes ou billets) n'est acceptée, même par appel direct. Les billets déjà payés restent valides. |
| `disputes`, `dispute_notes` | Litiges liés à une transaction réelle (vote VT-, billet TK-, retrait ou autre), notes de suivi immuables, résolution obligatoire pour clore. |

Les modules possibles d'un type sont ceux qui existent dans le code : participants, catégories internes, votes, résultats, billetterie (le mini-site est toujours inclus). Programme, galerie, jury… seront ajoutés quand ils existeront.

## 2. Espace organisateur

**Tableau de bord** (`/espace`) : tous les événements dont l'utilisateur est membre, filtrables par statut. Pour chacun : nom, type, statut, dates, catégorie, nombre de participants (libellé du type), votes, résultats (meneur ou gagnant), billetterie activée ou non, billets vendus, recettes nettes **votes et billets séparées** (propriétaire uniquement) et lien « Personnaliser le mini-site » (pas pour l'observateur).

**Espace d'un événement** (`/espace/<id>`) : Vue d'ensemble, Informations générales, Participants, Votes (commandes + packs), Résultats (classement), Billetterie, Mini-site, Paiements, Statistiques, Paramètres (type, équipe, suppression du brouillon). Seules les rubriques pertinentes s'affichent : modules du type, billetterie si proposée ou déjà activée, Paiements pour le propriétaire d'un événement payant ou avec billetterie.

**Finances** (`/espace/finances`, API `/finance/*`) :

| Indicateur | Calcul (serveur) |
|---|---|
| Revenus des votes | commandes de votes payées confirmées : ventes, commission (taux figé sur chaque commande, 8 %), net |
| Revenus de billetterie | commandes de billets confirmées : ventes, commission (5 %), net |
| Solde total | grand livre : ce que VOTALLY doit à l'organisateur (revenus nets − remboursements − retraits versés) |
| Solde disponible | solde total − fonds gelés − retraits en cours |
| Solde retirable | `creator_withdrawable_xaf` : événements clos depuis le délai de sécurité, non gelés, moins les retraits en cours |
| Historique | vue `payment_transactions`, filtrée par nature (votes ou billets), paginée |

**Retraits** : branchés sur Mercy Pay (voir `docs/MERCYPAY.md` §7 bis, migration 030). L'API renvoie `payouts.mode` : `live` en production avec la clé live, `sandbox` avec une clé de test, `simulation` pour le simulateur hors production, `unavailable` si aucun agrégateur n'est configuré (aucun bouton de retrait dans ce cas). Le montant « reçu » affiché est celui réellement envoyé par Mercy Pay (commission annoncée : 2,3 %, constatée en sandbox). L'administration (module Retraits) montre la référence `po_…`, le statut Mercy Pay, le code d'échec et le nombre d'envois.

**Statistiques** (`GET /contests/:id/stats`) : volumes uniquement (votes payants / gratuits par jour, votants distincts, billets vendus par jour et par offre, entrées contrôlées, votes par catégorie). Aucun montant : ils sont dans Paiements.

## 3. Administration (`/admin`)

| Module | Ce qu'il fait | Permission |
|---|---|---|
| Vue d'ensemble | contrôles existants (KYC, remboursements, webhooks, grand livre) | `overview.read` |
| Utilisateurs | recherche, suspension / désactivation / réactivation, rôle dans l'équipe | `users.read`, `users.manage`, `staff.manage` |
| Organisateurs | propriétaires d'événements, KYC, solde dû | `users.read` |
| Identités | KYC (existant) | `kyc.review` |
| Événements | activité, ventes votes / billets, masquer / rétablir, geler / dégeler | `events.read`, `events.moderate`, `finance.manage` |
| Catégories, Types d'événements | création, modification, désactivation (jamais de suppression) | `events.read`, `catalog.manage` |
| Modération | événements masqués + alertes de fraude | `events.moderate`, `fraud.review` |
| Mini-sites | thème, version publiée, domaine, visibilité | `events.read` |
| Transactions | paiements VT- et TK- séparés, recherche, statut | `finance.read` |
| Commissions | lues dans le grand livre (comptes distincts votes / billets), par mois et par événement | `finance.read` |
| Remboursements, Retraits | existants | `finance.read`, `finance.manage` |
| Litiges | ouverture liée à une transaction réelle, assignation, notes, résolution | `disputes.read`, `disputes.manage` |
| Paramètres globaux | seuils et délais bornés ; commissions non modifiables (décision : 8 % / 5 %, tous types) | `settings.read`, `settings.manage` |

Matrice des rôles (`api/src/permissions.ts`) : `super_admin` a tout ; `finance` : finances, KYC, fraude, litiges ; `moderator` : événements, modération, fraude ; `support` : utilisateurs, litiges. L'interface lit `GET /admin/me`, mais chaque route vérifie elle-même la permission (les anciennes routes aussi). Un administrateur ne peut pas réduire ses propres droits ni retirer le dernier super administrateur actif. Changements de rôle, de types, de paramètres, de litiges et de modération sont journalisés (`audit_logs`).

## 4. Tests

- API : `api/test/management-phase6.test.ts` (14 tests) : tableau de bord, verrou du type, séparation et calcul des finances, droits propriétaire, statistiques, matrice des rôles, référentiels, paramètres, transactions, commissions, litiges, modération (y compris garde en base).
- Web : `web/test/phase6.test.tsx` (10 tests) : rubriques selon type et options, tableau de bord, finances, paiements filtrés, admin par rôle, création de litige.
- CI : retour arrière `down 029` ajouté au cycle de migration.
- Vérifié dans un vrai navigateur (Chromium) avec API et site réels ; captures dans les fichiers du projet (`phase6/`).

## 5. Limites connues

- Retraits : branchés sur Mercy Pay ; le premier retrait réel en production reste à vérifier (voir `docs/MERCYPAY.md` §7 bis).
- Pas de schéma de formulaire par type (les champs du formulaire restent communs) ; programme, galerie et jury n'existent pas encore comme rubriques.
- Le taux de commission billets reste fixé dans le code et la base (5 %), celui des votes dans `platform_settings` (8 %) ; aucun des deux n'est modifiable depuis l'administration.
- Correction au passage : les cellules numériques des tableaux (`.num`) s'affichaient comme des pastilles flottantes ; elles sont maintenant alignées à droite dans leur colonne.
