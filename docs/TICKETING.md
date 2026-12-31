# VOTALLY — Billetterie

> Phase 4 (billetterie facultative par événement) : voir la section « Phase 4 » en fin de document.

## Architecture retenue

La billetterie réutilise le même contrat de fournisseur de paiement que les votes (PaymentProvider) et le même endpoint de webhook (/webhooks/payments/:provider). Les paiements de votes et de billets restent toutefois dans des tables séparées :

- payments reste lié à vote_orders ; le flux historique de confirmation des votes n'est pas remplacé.
- ticket_payments est lié à ticket_orders et applique ses propres contrôles.
- reconcileProviderPayment() cherche d'abord une transaction de vote, puis une transaction de billetterie, et vérifie le montant auprès du même fournisseur avant confirmation.

Cette séparation évite de casser les contraintes SQL et les écritures du module de vote tout en mutualisant l'agrégateur (Mercy Pay depuis la phase 5, voir docs/MERCYPAY.md).

## Commissions et calculs

- Votes : commission VOTALLY existante à 8 % (inchangée).
- Billets : commission VOTALLY à 5 % du sous-total hors frais du fournisseur.
- Les frais de paiement sont calculés séparément par PaymentProvider.estimateFee().
- Le navigateur ne fournit jamais les montants de référence : prix, frais et commission sont recalculés côté API et contrôlés en base.

## API billetterie

### Public

- GET /public/contests/:slug/ticket-types — catalogue et disponibilité.
- POST /public/contests/:slug/ticket-quote — devis recalculé côté serveur.
- POST /public/contests/:slug/ticket-orders — création de commande et initialisation du paiement.
- GET /public/ticket-orders/:reference — statut et billets émis après paiement.
- POST /public/ticket-orders/:reference/verify — vérification directe du paiement auprès du fournisseur.

### Organisateur connecté

- GET /contests/:contestId/ticket-types
- POST /contests/:contestId/ticket-types
- PATCH /contests/:contestId/ticket-types/:ticketTypeId
- GET /contests/:contestId/ticket-orders (propriétaire)
- POST /contests/:contestId/tickets/check-in (propriétaire ou manager)

## Inventaire et contrôle d'entrée

- Le stock est réservé pendant la durée de vie de la commande (15 minutes par défaut).
- La réservation se fait sous verrou SQL sur le type de billet afin de prévenir les dépassements de capacité.
- Une réservation expirée reste bloquée pendant une grâce de 15 minutes pour absorber les confirmations de paiement tardives.
- Après cette période, si le paiement est confirmé, aucun billet n'est émis : le montant est comptabilisé comme dette de remboursement (unallocated / LIABILITY:REFUNDS_DUE).
- Chaque billet possède un code et un jeton QR aléatoire de 256 bits. Un PDF A4 multi-pages est généré avec un QR vectoriel par billet, sans service externe. Le check-in vérifie le hash du jeton, l'événement associé, le paiement confirmé et l'état du billet ; une seconde validation est refusée. Le champ de contrôle accepte un lecteur QR USB agissant comme clavier, ou un jeton collé manuellement.

## Mobile Money et e-mail

Mercy Pay encaisse le Mobile Money avec le seul numéro de téléphone (e-mail facultatif, `payer_email`). Les parcours API et l'interface de vote ont donc été rendus compatibles avec un e-mail facultatif. Les méthodes exposées actuellement sont MTN MoMo et Orange Money ; la carte reste désactivée.

## État et éléments restant à finaliser

Cette branche contient le socle SQL et API, les tests d'intégration, le traitement partagé des paiements, l'interface publique de vente, l'espace organisateur, le contrôle d'entrée et le PDF avec QR vectoriels. Avant toute fusion ou mise en production, il reste notamment à livrer :

1. parcours de remboursement effectif via un fournisseur de décaissement configuré ;
2. test de bout en bout avec la sandbox Mercy Pay (prêt : `npm --prefix api run mercypay:sandbox`, secret `MERCYPAY_SANDBOX_API_KEY`) et validation de la réception réelle des webhooks ;
3. vérification séparée des exigences de production, des secrets et de la politique de conservation des données.

Aucun paiement réel ni décaissement réel n'a été exécuté par cette branche.


---

# Phase 4 — Billetterie facultative par événement

Point de départ : le socle 023 ci-dessus (types de billets, commandes, paiements séparés, billets à jeton QR, PDF,
check-in). La phase 4 l'étend sans le refaire. Migration **028_ticketing_activation_offers** (additive, retour
arrière `node scripts/migrate.js down 028`, qui refuse s'il ferait perdre des réglages ou rouvrir une billetterie fermée).

## 4.1 Activation / désactivation

- `contests.ticketing_enabled` (faux par défaut) et `ticketing_enabled_at`. Rétrocompatibilité : un événement qui
  avait déjà une offre active au moment de la migration reste ouvert.
- `GET /contests/:id/ticketing` (tous les membres), `PATCH /contests/:id/ticketing { enabled }` (propriétaire ou
  gestionnaire, journalisé dans `audit_logs`). Activation refusée (409 `no_ticket_types`) tant qu'aucune offre active n'existe.
- Possible à tout moment après la création de l'événement, depuis l'onglet **Billetterie** du tableau de bord.
- Désactivée : `GET/POST /public/contests/:slug/ticket-*` répondent 404 `ticketing_disabled` ; `/public/contests/:slug/site`
  renvoie `ticketTypes: []` et `ticketingEnabled: false` ; la section Billetterie du mini-site et tous les boutons
  « Acheter un billet » disparaissent (aperçu de l'éditeur : simple rappel). Le vote n'est pas concerné.
- Les billets déjà vendus restent consultables (`/public/ticket-orders/:reference`, PDF) et contrôlables à l'entrée.

## 4.2 Offres (catégories libres, aucune liste imposée)

Nouveaux champs de `ticket_types` : `access_conditions`, `visibility` (`public` | `code`), `access_code`,
`min_per_order`, `max_per_order`, `max_per_buyer`, `access_starts_at` / `access_ends_at` (validité à l'entrée),
`sort_order`. Déjà présents : nom, description, prix, quantité (`capacity`), période de vente, `is_active`.

- Offre **réservée** (`code`) : jamais listée publiquement ni sur le mini-site ; visible et achetable avec le code
  (`?code=` dans l'adresse de l'événement ou saisie dans la fenêtre d'achat).
- Limites : par commande (API + base) et par acheteur (même numéro, commandes payées ou en cours) sous verrou dans
  `reserve_ticket_inventory_limited()`.
- Offre dont la vente n'a pas commencé : affichée « bientôt en vente », non achetable.
- Modifier une offre ne touche jamais les commandes passées (prix unitaire figé par ligne).

## 4.3 / 4.4 Achat et billet numérique

Parcours : catalogue → catégorie → quantité → nom, téléphone, e-mail facultatif (stocké dans `ticket_orders.buyer_email`)
→ paiement → confirmation → billets. Nouvelle page **`/paiement/billets/<référence>`** : un QR code SVG par billet,
identifiant unique, numéro, catégorie, titulaire, date d'achat, lieu (`site_content.location`), validité, conditions
d'accès, statut. Le PDF reprend ces informations.

QR sécurisé : jeton aléatoire de 256 bits, sans donnée personnelle ; la base ne compare que son empreinte SHA-256.

Statuts affichés (fonction SQL `ticket_display_status`) : `pending_payment` (En attente de paiement), `paid` (Payé),
`cancelled` (Annulé), `refunded` (Remboursé), `used` (Utilisé), `expired` (Expiré : commande expirée ou validité
d'accès dépassée). Les remboursements effectifs ne sont pas encore pris en charge (aucun décaissement vers l'acheteur) :
le statut existe, aucun bouton ne le déclenche ; le paiement tardif reste inscrit en dette de remboursement.

**Contrôle des entrées** (onglet Billetterie, propriétaire et gestionnaires) : scan par la caméra du téléphone
(bibliothèque `jsqr`), lecteur QR USB ou jeton collé. `check_in_ticket` refuse un billet déjà utilisé (avec l'heure du
premier passage), annulé, impayé, expiré ou pas encore valable. Liste des 50 dernières entrées.

## 4.5 Gestion organisateur

- `GET /contests/:id/ticketing/summary` : vendus, en cours de paiement, restants, entrées, acheteurs, par catégorie,
  par jour (60 jours). Montants (recettes, commission, net, frais) réservés au propriétaire.
- `GET /contests/:id/ticket-orders?status=&q=&ticketTypeId=` : historique et liste des acheteurs (propriétaire).
- `GET /contests/:id/ticket-sales.csv` : export, une ligne par billet (séparateur `;`, UTF-8 avec BOM, formules neutralisées).
- `GET /contests/:id/tickets/check-ins` : entrées récentes.

## 4.6 Séparation vote / billet

| | Vote | Billet |
|---|---|---|
| Référence | `VT-…` | `TK-…` |
| Tables | `vote_orders`, `payments` | `ticket_orders`, `ticket_payments` |
| Écriture comptable | `kind = payment` | `kind = ticket_payment` |
| Revenu | `REVENUE:COMMISSION` (réglage, 8 %) | `REVENUE:COMMISSION:TICKETING` (5 %, contrainte SQL) |

- Le contrat `PaymentProvider.initiate` reçoit `purpose: 'vote' | 'ticket'` (libellé distinct chez l'agrégateur).
- `transactionTypeOf(reference)`, `TICKET_COMMISSION_BPS`, `ACCOUNTING_RULES` dans `api/src/payments/payment.service.ts`.
- Vue SQL `payment_transactions` : vue unifiée lecture seule (type, référence, commission, compte de revenu).
- Le changement d'agrégateur (MercyPay, phase 5) ne touche que l'implémentation du fournisseur.

## Tests

- API : `api/test/ticketing-phase4.test.ts` (activation, vote non affecté, offres réservées, limites, ventes à venir,
  billet numérique, fenêtre d'accès, réutilisation, statistiques, CSV, séparation comptable). Les tests 023 activent
  désormais la billetterie avant de vendre.
- Web : `web/test/ticketing.test.tsx` (section du mini-site activée/désactivée, onglet organisateur, billets numériques).
- CI : aller-retour de migration étendu à 028. Captures : `/mnt/project-files/phase4/`.

## Limites connues

- Pas de rôle « contrôleur » dédié : le scan est ouvert au propriétaire et aux gestionnaires.
- Pas de remboursement effectif (dépend du décaissement de l'agrégateur, phase 5).
- Billets gratuits (migration 042) : prix 0 FCFA. Un panier dont le total est nul est confirmé tout de suite, sans agrégateur, sans commission et sans écriture comptable ; un panier mixte suit le paiement habituel. Sans limite choisie par l'organisateur : 10 billets gratuits par numéro. À l'annulation de l'événement, ils passent « annulés ».

---

# Événements « billetterie seule » (sans vote)

Pour les organisateurs qui veulent **uniquement vendre des billets** (concert, soirée, spectacle, conférence, salon…).
Tout repose sur la billetterie existante (offres, paiement Mercy Pay, billets numériques avec QR, contrôle d'entrée,
commissions de 5 %, retraits) : seul le module de vote est fermé.

## Base de données — migration 035 (additive, retour arrière `db/migrations/down/035_ticketing_only_events.down.sql`)

| Élément | Rôle |
|---|---|
| `contests.event_mode` | `voting` (défaut, tous les événements existants) ou `ticketing_only`. Choisi à la création, **jamais modifiable** ensuite. |
| Types `show` (« Spectacle, concert ou soirée ») et `conference` (« Conférence, salon ou formation ») | Types dédiés, billetterie incluse. Un événement billetterie seule ne peut prendre qu'un type qui propose la billetterie (`event_type_has_ticketing`) : « Élection » est refusée. |
| Publication (`contests_guard_update`) | Billetterie seule : au moins une offre active **et** billetterie ouverte. Règlement et candidats ne sont pas exigés. Événements avec vote : règles inchangées. |
| Vote fermé par la base | Insertion refusée dans `candidates`, `event_categories`, `vote_packs`, `vote_orders`, et aucune session de vote supplémentaire ni ouverture de session. La session principale créée automatiquement reste « programmée » et se ferme avec l'événement. |
| Date et lieu | Enregistrés dans `contests.ticket_settings.event` (migration 033) : date, début, ouverture des portes, lieu, ville, infos pratiques, consignes. Ils s'impriment sur les billets et s'affichent sur la page publique. |

Le retour arrière **refuse** de s'exécuter s'il existe un événement billetterie seule ou un événement des types `show` / `conference` (aucune perte silencieuse).

## API

- `POST /contests` : `eventMode: "ticketing_only"` (type par défaut `show`), `eventInfo` facultatif (`date` AAAA-MM-JJ, `startTime`, `doorsTime`, `venue`, `city`, `practicalInfo`, `instructions`). Aucun réglage de vote accepté.
- `PATCH /contests/:id` : réglages de vote refusés (`422 ticketing_only`) ; date et lieu se modifient par `PUT /contests/:id/ticket-settings`.
- `GET /contests/:id` : `eventMode`, `activeTicketTypes`, `eventInfo`.
- `GET /public/contests/:slug` : `contest.eventMode` et `eventInfo` (tous les événements).
- Votes (`/votes/free`, `/quote`, `/orders`) : `409 ticketing_only` ; classement (`/results`) : `404 ticketing_only`.
- `GET /public/events?format=billetterie|votes` : filtre de la découverte ; état « en cours » = billets en vente, « terminé » = événement clos ou date passée.
- Mini-site : premier brouillon avec la section Billets juste après l'accueil, sans participants ni classement ; bouton principal « Réserver mes billets ».

## Interface

- **Création** (`/espace/nouveau`) : 1) format « Événement avec vote » ou « Billetterie seule » puis type ; 2) date, horaires, lieu, présentation, contacts, accès ; 3) offres (nom, prix, quantité), puis « Ouvrir la billetterie et terminer ».
- **Gestion** : rubriques Vue d'ensemble (billets vendus, places restantes, entrées, recettes nettes), Billetterie, Informations générales, Mini-site, Paiements, Statistiques, Paramètres. Aucune rubrique de vote.
- **Page publique** (sans mini-site publié) : date, heures et lieu en tête, offres avec prix et disponibilité, achat en un clic (l'offre choisie est déjà dans le panier). `/candidats` et `/classement` répondent 404.
- **Découverte** : filtres « Tous les formats / Avec vote / Billetterie » ; cartes avec date, lieu et prix « Dès … ». Lien « Billets en vente » depuis l'accueil.

## Tests

- `api/test/ticketing-only.test.ts` (7 tests) : création, refus des réglages de vote et des types sans billetterie, vote fermé par la base, conditions de publication, page publique, achat simulé, entrée, commission, découverte, non-régression des événements avec vote.
- `web/test/billetterie-seule.test.tsx` (8 tests) : rubriques, conditions de publication, types selon le format, cartes, filtre, page publique.
- Parcours navigateur : `node scripts/e2e/billetterie-seule.mjs [dossier]` (18 contrôles, de l'inscription au contrôle d'entrée).

## Limites

- Le format ne se change pas après la création (un événement avec vote peut déjà vendre des billets ; l'inverse demande un nouvel événement).
- Billets gratuits acceptés (prix 0), comme pour toute la billetterie.

# Billetterie simplifiée (décembre 2026)

Objectif : qu'un visiteur de VOTALLY voie tout de suite les événements qui l'intéressent et achète ses billets en
2 ou 3 gestes, et qu'un organisateur publie sa billetterie en quelques minutes **sans concevoir de site**.
Aucune migration ni changement d'API : uniquement l'interface (`web/`).

## Principe
- **Page standard par défaut** : chaque événement publié a sa page prête à l'emploi (image, date, lieu, billets),
  rendue par `TicketingView`. Le **mini-site devient une option** pour les grands événements ; s'il est publié, il
  remplace la page standard comme avant (aucun site existant ne change).
- **Achat sans compte** : nom, téléphone Mobile Money (e-mail facultatif), paiement, billets avec QR code.

## Visiteurs
- **Accueil** : nouveau message (« Vos sorties et vos votes, en quelques clics »), champ de recherche, et section
  **« Billets en vente »** juste après l'en-tête : événements qui vendent des billets, en cours, **les plus proches en
  date d'abord** (`format=billetterie&status=live&sort=ending`). Section masquée s'il n'y en a aucun. La section
  « Votes en cours » ne liste plus que les événements avec vote. Le mini-site est présenté plus bas, comme une option.
- **En-tête public** : lien **« Billetterie »** (`/evenements?format=billetterie`).
- **Découvrir, filtre Billetterie** : titre « Billets en vente » et tri par défaut « Date la plus proche ».
- **Page de l'événement (téléphone)** : barre **« Réserver · Dès X FCFA »** fixée en bas d'écran (masquée sur
  ordinateur, où le bouton du haut suffit).

## Organisateurs
- **Création** : nouvelle rubrique **« Image de l'événement »** (affiche ou photo, facultative, aperçu immédiat). Elle
  est envoyée juste après l'enregistrement (`POST /contests/:id/banner`, recadrée en bandeau 1600 × 600). Si l'envoi
  échoue, l'événement n'est pas recréé : l'organisateur peut réessayer ou « Continuer sans image ». Même champ dans
  « Informations générales » pour la modifier ensuite.
- **Dernière étape** : **« Publier et vendre les billets »** ouvre la billetterie et publie l'événement en un clic ;
  il apparaît aussitôt sur VOTALLY. « Garder en brouillon » conserve l'ancien parcours (publication plus tard).
- **Gestion** : la rubrique devient **« Mini-site (option) »**, placée avant « Paramètres » ; elle explique que la
  page standard suffit. Le bouton « Éditer le mini-site » de l'en-tête n'apparaît plus que si un mini-site est publié.

## Tests
- `npm run web:test` : ordre des rubriques mis à jour (mini-site en fin de liste).
- `node scripts/e2e/billetterie-simple.mjs [captures]` : 17 contrôles dans un vrai navigateur (création avec image,
  publication directe, présence sur l'accueil et dans « Billetterie », page standard, achat mobile via la barre
  « Réserver », mini-site en option). `scripts/e2e/billetterie-seule.mjs` reste valide (18/18) avec « Garder en brouillon ».
