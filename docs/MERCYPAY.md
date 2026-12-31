# Phase 5 — Paiements avec Mercy Pay

Mercy Pay remplace Notch Pay comme agrégateur de paiement de VOTALLY, pour l'achat de votes (références `VT-…`) et de billets (`TK-…`). Notch Pay n'est plus un fournisseur actif. Son historique est conservé tel quel.

## 1. Recherche documentaire (5.1)

Sources officielles consultées le 5 décembre 2026 :

- Documentation : https://docs.mercy-pay.com (pages « Montants et devises », « Sessions de paiement »).
- Pages relues après l'index officiel `llms.txt` : « Idempotence », « Paiements » (statuts), « Gérer les webhooks », « Sécurité des webhooks ».
- Contrat OpenAPI officiel `API Mercy Pay` v1.0.0, publié avec la bibliothèque officielle : https://github.com/mercy-pay/mercy-pay-python (`tests/openapi.json`, `tests/catalog.json`, `src/mercypay/webhooks.py`).

Aucun endpoint ni paramètre n'a été déduit ou inventé. Tout ce qui est utilisé ci-dessous figure dans ces sources.

| Sujet | Ce que dit la documentation officielle |
|---|---|
| Base et environnements | `https://mercy-pay.com`, routes sous `/api/v1`. C'est **la clé** qui choisit l'environnement : `mp_sandbox_…` (aucun argent réel) ou `mp_live_…`. Chaque objet porte `livemode`. |
| Authentification | `Authorization: Bearer <clé API>`. La clé reste sur le serveur. |
| Moyens de paiement | `mobile_money` et `card`. Au Cameroun (`CMR`, devise `XAF`) : `MTN_MOMO_CMR` (MTN Mobile Money) et `ORANGE_CMR` (Orange Money). D'autres pays sont ouverts : Congo, Gabon, Bénin, etc. La carte n'est proposée qu'à partir de 5 000 FCFA (2 000 FCFA au début de décembre 2026 ; relevé constaté le 31/12/2026 : sous ce montant, la page de paiement reste bloquée). Un paiement mobile money vaut au plus 400 000 FCFA, frais du client compris. |
| Montants | Entiers en unités mineures. Le XAF n'a pas de sous-unité : 5 000 XAF s'envoie `5000`. |
| Créer un paiement | `POST /api/v1/payments` (charge directe, sans page hébergée). Champs requis : `amount`, `currency`. En mobile money : `country`, `provider` et `phone` sont aussi obligatoires. Champs facultatifs : `payer_name`, `payer_email`, `description` et `metadata` (50 clés au plus). L'en-tête **`Idempotency-Key` est obligatoire** : rejoué pendant 24 h, il renvoie la même réponse sans rien créer. Le paiement reste `pending` jusqu'au webhook. |
| Page hébergée | `POST /api/v1/checkout_sessions` renvoie une session `cs_…` avec `checkout_url`. Elle expire en 30 min (non réglable). `payment_method_types: ["card"]` limite la page à la carte. `success_url` et `cancel_url` ramènent le payeur. `GET /api/v1/checkout_sessions/{id}` donne le statut (`created`, `pending_payment`, `completed`, `expired`) et `payment`, la dernière tentative (`pay_…`). Utilisée par VOTALLY pour la carte bancaire (§2 bis). |
| Vérifier | `GET /api/v1/payments/{id}` (`pay_…`). |
| Statuts d'un paiement | `pending`, `processing`, `succeeded`, `failed`, `canceled`, `expired`, `refunded`, `disputed`. En cas d'échec : `failure_code` (stable) et `failure_reason` (en français). |
| Frais | `fee_amount` et `net_amount`. Avec `fee_paid_by = customer`, les frais s'ajoutent à `amount` et `net_amount` est le prix demandé. Un devis est possible : `POST /api/v1/fees/quote`. |
| Idempotence (détail) | Clé gardée 24 h. Même clé avec un autre contenu : `409 idempotency_key_reused`. Même clé encore en cours : `409 idempotency_key_in_use` (« patientez quelques secondes et renvoyez »). Une clé par opération, jamais par tentative. |
| Statut final | Un paiement mobile money `failed` reste `failed` (une carte peut encore réussir ensuite). Un paiement ne passe à `succeeded` qu'une fois. |
| Webhooks | Événements utiles : `payment.succeeded` et `payment.failed`. En-têtes : `MercyPay-Signature`, `MercyPay-Event-Id` (`evt_…`), `MercyPay-Event-Type` et `MercyPay-Delivery-Id`. Il faut répondre `2xx` en moins de 10 s, sinon Mercy Pay renvoie l'événement (après 1 min, 10 min, 1 h, 3 h, 8 h, 1 j et 3 j). Un endpoint qui n'accepte rien pendant 3 jours est désactivé. **Un même événement peut arriver plusieurs fois** : dédoublonner par `id`. |
| Signature | `MercyPay-Signature: t=<horodatage>,v1=<hex>`. `v1` = HMAC-SHA256 de `"<t>.<corps brut>"` avec le secret de l'endpoint. Plusieurs `v1` sont possibles. Il faut refuser un `t` de plus de 300 s. |
| Erreurs | Format `{ error: { type, code, message, param, request_id } }`. Il faut tester `code`, pas le message. En-tête `Request-Id`. Le SDK officiel retente 2 fois sur erreur réseau, 429 et 5xx, avec la même clé d'idempotence. |
| Sandbox | `GET /api/v1/test_helpers/mobile_money_numbers` donne des numéros de test au résultat connu : réussi, échoué (avec `failure_code`) ou en attente. `POST /api/v1/test_helpers/events` envoie un événement d'exemple. |
| Rattrapage | `GET /api/v1/events` liste les événements « pour rattraper ceux qu'un serveur indisponible a manqués ». |
| Remboursements | `POST /api/v1/payments/{id}/refunds` (`Idempotency-Key` obligatoire) : total ou partiel, jusqu'à 90 jours. Frais : 1 % du montant rendu, au moins 100 FCFA. Statuts : `pending`, `processing`, `succeeded`, `failed`, `canceled`. Événements : `refund.succeeded`, `refund.failed`, `refund.canceled`. |
| Décaissements | `POST /api/v1/payouts` (retraits), `GET /api/v1/payouts/{id}`. Événements : `payout.paid`, `payout.failed`, `payout.canceled`. |

## 2. Architecture (5.2)

```
Votes  (routes/public.ts)  ─┐                        ┌─ providers/mercypay.ts  (seul code qui parle à Mercy Pay)
Billets (routes/ticketing.ts)┼─ payments/payment.service.ts ─┤
Webhook (routes/webhooks.ts) ┘   (contrôles financiers)  └─ providers/types.ts   (contrat commun, remplaçable)
Rapprochement (payments/reconcile.ts, toutes les 3 min + `npm --prefix api run payments:reconcile`)
```

- **Initialisation** : `POST /api/v1/payments` en mobile money. L'opérateur suit le choix du client : MTN → `MTN_MOMO_CMR`, Orange → `ORANGE_CMR`. Le pays est `CMR`, le téléphone au format `237XXXXXXXXX`. Les `metadata` portent `votally_reference` (VT-/TK-), `votally_type` (`vote` ou `ticket`) et `votally_event_id` (l'événement). Chaque opération reste ainsi identifiable et rattachée à son événement, y compris dans le tableau de bord Mercy Pay.
- **Idempotence** : `Idempotency-Key = votally-<référence>`. Une commande ne peut produire qu'un paiement Mercy Pay, même en cas de nouvelle tentative ou de double clic. Côté VOTALLY, l'en-tête `Idempotency-Key` des commandes et l'index « un seul paiement réussi par commande » restent en place.
- **Délais et erreurs** : création : délai de 15 s par appel (`MERCYPAY_TIMEOUT_MS`), puis 2 nouvelles tentatives avec la même clé sur erreur réseau, 429, 5xx ou `409 idempotency_key_in_use`. Vérification : budget court (2 × 4 s au plus) pour répondre au webhook dans les 10 s exigées ; au-delà, Mercy Pay renvoie l'événement, traité sans doublon. Une erreur à l'issue inconnue est dite « incertaine » : la commande n'est **pas** déclarée en échec, car la demande a pu atteindre le téléphone. Le client reçoit le code `504 provider_timeout`, puis le webhook ou le rapprochement tranche. Un refus net (4xx) clôt le paiement en échec.
- **Vérification** : `GET /api/v1/payments/{id}`, toujours appelé côté serveur avant toute décision, que l'information vienne d'un webhook, du bouton « vérifier » ou du rapprochement.
- **Webhook** : `POST /webhooks/payments/mercypay`. Il reçoit le corps brut, vérifie la signature et la fraîcheur, enregistre l'événement dans `webhook_events` (anti-rejeu par `evt_…`), puis fait la vérification serveur et la confirmation atomique en SQL. Les événements de retrait (`payout.paid`, `payout.failed`, `payout.canceled`) suivent le même chemin (§7 bis). Les autres événements (`refund.*`…) sont journalisés et ignorés.
- **Rapprochement** (équivalent du rattrapage par `GET /api/v1/events` recommandé par la doc, mais sans dépendre d'un événement) : toutes les 3 minutes, les paiements Mercy Pay encore `pending` depuis plus de 2 minutes (et de moins de 48 h) sont revérifiés. Le rapprochement rattache aussi un paiement à la création incertaine grâce à `votally_reference`. Les fenêtres de paiement (votes et billets) appellent aussi la vérification toutes les 15 s.
- **Journalisation** : méthode, route, statut HTTP et `Request-Id` Mercy Pay. Rapprochements : prestataire, type, référence et statut. Jamais la clé, jamais le corps complet.

## 2 bis. Carte bancaire (page hébergée Mercy Pay)

Sources : docs.mercy-pay.com, pages « Sessions de paiement », « Créer une session », « Récupérer une session », « Montants et devises », « Environnements » et « Événements », lues le 5 décembre 2026.

- **Parcours** : le votant ou l'acheteur choisit « Carte bancaire ». L'API crée une session `POST /api/v1/checkout_sessions` limitée à la carte (`payment_method_types: ["card"]`, `preferred_payment_method: "card"`), avec nom, e-mail et téléphone pré-remplis et les mêmes `metadata` que le mobile money. Le navigateur part sur `checkout_url`, la page sécurisée de Mercy Pay. **Aucune donnée de carte ne passe par VOTALLY.**
- **Retour** : `success_url` = `<site>/paiement/retour?order=<référence>`, `cancel_url` = la même adresse avec `&annule=1`. `<site>` est la première origine de `CORS_ORIGINS`. Le retour ne confirme rien : la page relance la vérification serveur.
- **Référence agrégateur** : VOTALLY enregistre l'identifiant de **session** (`cs_…`), connu dès la création. Le paiement `pay_…` n'existe qu'une fois la carte saisie. `verify()` lit la session (`GET /api/v1/checkout_sessions/{id}`) puis son paiement, avec les mêmes contrôles que le mobile money : environnement, montant exact, devise `XAF` et `votally_reference` (prise sur la session, car la doc ne garantit pas que le paiement reprend les métadonnées).
- **Webhooks** : `payment.succeeded` et `payment.failed` d'un paiement de session portent `checkout_session` : ils sont rattachés par la session. `checkout_session.completed` est aussi traité. Dans les deux cas, la décision vient de la relecture chez Mercy Pay.
- **Carte refusée** : « un refus carte n'est pas toujours définitif ». Tant que la session est ouverte, la commande reste en attente et le payeur peut réessayer. Session expirée sans paiement réussi : commande close.
- **Règles VOTALLY** : total d'au moins **5 000 FCFA** (minimum carte de Mercy Pay), e-mail obligatoire, numéro de téléphone toujours demandé (il identifie le votant pour le plafond de votes par numéro, et l'acheteur de billets). Une commande payée par carte reste ouverte au moins 31 minutes, pour ne pas expirer avant la page Mercy Pay (30 min).
- **Sandbox** : cartes de test documentées : `4242 4242 4242 4242` (réussite) et `4000 0025 0000 3155` (3D Secure à valider), date `12/34`, CVC `123`. La doc ne donne pas de carte « refusée ».
- **Non documenté chez Mercy Pay, donc non supposé** : paramètres ajoutés à `success_url` (VOTALLY met sa propre référence dans l'adresse), événement d'expiration de session (l'expiration est vue par le rapprochement), recopie des métadonnées de la session sur le paiement.
- **Simulateur** (`PAYMENT_PROVIDER=mock`) : la carte se comporte comme le mobile money, avec le bouton « Simuler le paiement ».

## 3. Sécurité financière (5.4)

| Exigence | Mise en œuvre |
|---|---|
| Vérification côté serveur | Rien n'est confirmé sur la foi d'un webhook ou d'une redirection : `verify()` interroge toujours Mercy Pay. Le retour navigateur (`/paiement/retour`) ne fait que déclencher cette vérification. |
| Montants | Calculés par le serveur, revérifiés par la base (`CHECK`, déclencheurs). À la confirmation, le montant Mercy Pay doit être **exactement** celui de la commande (`net_amount` si les frais sont payés par le client). |
| Devise | `XAF` exigée à la création et à la confirmation. Une autre devise entraîne un refus. |
| Références | `pay_…` lié à une seule ligne (`UNIQUE (provider, provider_reference)`). La `votally_reference` renvoyée par Mercy Pay doit correspondre à la commande. |
| Environnement | `livemode` doit correspondre à la clé : un paiement réel n'est jamais accepté avec une clé sandbox, ni l'inverse. La configuration refuse une clé live hors production et une clé sandbox en production. |
| Double paiement | Clé d'idempotence par commande. Les rejeux renvoient le même paiement. |
| Double confirmation | Verrou de traitement par événement, puis `confirm_payment_and_votes` / `confirm_ticket_payment` qui renvoient `already_confirmed`. |
| En attente / échecs | `pending` et `processing` restent en attente. `failed` et `canceled` mènent à l'échec, avec le motif de l'opérateur. `expired` mène à l'expiration. `refunded` et `disputed` ne sont jamais confirmés automatiquement : ils demandent une revue manuelle. |
| Traçabilité | `webhook_events` (payload, erreur de traitement), ledger à double entrée sur le compte `CLEARING:mercypay`, commissions séparées (`REVENUE:COMMISSION` 8 % votes, `REVENUE:COMMISSION:TICKETING` 5 % billets), vue `payment_transactions`. |
| Secrets | Uniquement dans des variables d'environnement côté API. Le dossier `web/` ne contient aucune clé Mercy Pay. |

## 4. Configuration

| Variable | Rôle |
|---|---|
| `PAYMENT_PROVIDER=mercypay` | Active Mercy Pay. `mock` reste possible en développement (interdit en production). |
| `MERCYPAY_API_KEY` | Clé API. `mp_sandbox_…` hors production, `mp_live_…` en production. |
| `MERCYPAY_WEBHOOK_SECRET` | Secret de signature de l'endpoint webhook créé chez Mercy Pay. |
| `MERCYPAY_API_BASE_URL` | `https://mercy-pay.com` par défaut, HTTPS obligatoire. |
| `MERCYPAY_TIMEOUT_MS` | Délai par appel, 15 000 ms par défaut. |
| `FEE_RATE_BPS` | Frais affichés au payeur avant paiement (inchangé). À aligner sur le barème Mercy Pay du compte. |

Webhook à déclarer dans le tableau de bord Mercy Pay (sandbox, puis live) : `https://<domaine-api>/webhooks/payments/mercypay`, avec les événements `payment.succeeded` et `payment.failed`.

## 5. Migration depuis Notch Pay (5.5)

- **Aucune donnée supprimée ni modifiée.** Les lignes `provider = 'notchpay'` de `payments` et `ticket_payments`, leurs écritures comptables (`CLEARING:notchpay`) et leurs `webhook_events` restent intactes. Aucune migration SQL n'est nécessaire : la colonne `provider` est libre.
- Plus aucun appel ne part vers Notch Pay. `POST /webhooks/payments/notchpay` répond `410 provider_retired` sans rien toucher. La vérification d'une ancienne commande Notch Pay répond aussi `410`. Aucune ancienne opération ne change rétroactivement de statut.
- Le code Notch Pay (`providers/notchpay.ts`, script et tests sandbox) est retiré du code actif. Il reste consultable dans l'historique git.
- **À faire avant la bascule en production**, pour vérifier qu'aucun paiement Notch Pay n'est encore en cours :

  ```sql
  SELECT 'vote' AS type, id, status, initiated_at FROM payments WHERE provider = 'notchpay' AND status IN ('initiated','pending')
  UNION ALL
  SELECT 'ticket', id, status, initiated_at FROM ticket_payments WHERE provider = 'notchpay' AND status IN ('initiated','pending');
  ```

  S'il en reste, il faut les traiter à la main depuis le tableau de bord Notch Pay avant la bascule. Le code ne les modifie pas.

## 6. Tests (5.6)

**Automatiques, sur chaque exécution** (`api/test/mercypay.test.ts`, 19 tests). Ils utilisent un double fidèle au contrat officiel (`test/helpers/fake-mercypay.ts`) :

| Cas demandé | Couvert par |
|---|---|
| Création d'un paiement | requête conforme (montant, XAF, opérateur, téléphone, métadonnées, `Idempotency-Key`) et rejeu de la même commande, qui renvoie le même `pay_` |
| Paiement réussi | vote → votes comptés et écritures VT ; billet → billets émis, commission 5 % |
| Paiement échoué | statut `failed` et motif de l'opérateur conservés, aucun vote |
| Paiement en attente | reste en attente, y compris si un webhook affirme « réussi » alors que Mercy Pay dit « en attente » |
| Vérification du statut | `pending`, `processing`, `succeeded`, `failed`, `expired`, `refunded` (refus), statut inconnu (refus), frais à la charge du client, mauvais environnement |
| Réception d'un webhook | signature officielle `t=…,v1=…`, rotation du secret |
| Webhook invalide | signature fausse, absente ou trop ancienne ; JSON invalide ; format invalide |
| Webhook reçu plusieurs fois | même `evt_…` traité une seule fois |
| Erreur réseau | réseau, délai, 429, 5xx : nouvelles tentatives avec la même clé, puis issue « incertaine » sans échec prononcé, puis rattachement par webhook |
| Double confirmation | second webhook, vérification manuelle et rapprochement relancé : `already_confirmed`, aucun vote ni billet en double |
| Contrôles financiers | montant, devise et référence incohérents : jamais de confirmation, erreur gardée sur l'événement |
| Migration | webhook Notch Pay refusé (`410`), ancienne transaction inchangée |
| Rapprochement | webhook perdu : réussi confirmé, attente conservée, échec clos |

**Sandbox réelle** (`api/test/mercypay-sandbox.e2e.test.ts`, `npm --prefix api run mercypay:sandbox`). Ces tests interrogent la vraie API sandbox avec les numéros de test officiels : vote réussi, vote échoué, vote en attente, billet réussi, billet refusé, création de la page de paiement par carte. Ils vérifient aussi le statut, rejouent l'événement réel `payment.succeeded` sur l'endpoint webhook (une fois valide, une fois dupliqué, une fois avec une signature invalide) et contrôlent qu'il n'y a pas de double confirmation. Ils s'activent en CI quand le secret GitHub `MERCYPAY_SANDBOX_API_KEY` est présent, et refusent toute clé qui n'est pas sandbox. La CI peut être lancée à la main sur n'importe quelle branche (onglet Actions → « VOTALLY CI » → Run workflow).

Limite : la sandbox ne peut pas joindre le runner CI. La livraison réelle d'un webhook par Mercy Pay se vérifie donc sur un environnement VOTALLY de test public, avec l'endpoint déclaré, ou avec la CLI officielle `mercy-pay/cli`, qui relaie les webhooks en local.

## 7 bis. Retraits des organisateurs (branchés en phase 6)

Sources : documentation officielle (`docs.mercy-pay.com/api/payouts/create`, `/api/payouts/get`, `/api/payouts/list`, webhooks de retrait) et contrat OpenAPI de la bibliothèque officielle.

**Ce que dit Mercy Pay**
- `POST /api/v1/payouts` : « Clé live seulement ». `Idempotency-Key` obligatoire, rejouable 24 h.
- `amount` est débité **en totalité du solde Mercy Pay de VOTALLY**. Mercy Pay retient sa commission (`fee_amount`, « 2 % de `amount` ») et envoie `net_amount` au bénéficiaire.

**Ce que la sandbox fait réellement** (CI du 5/12/2026, journal « [sandbox retrait] »)
- Elle **accepte** les retraits avec une clé `mp_sandbox_…`, malgré la mention « clé live seulement ».
- Numéros de test « retrait » officiels pour le Cameroun : MTN et Orange, tous deux à issue « échec ». Le retrait est créé (`processing`), puis passe à `failed` avec le code `recipient_not_found`. Aucun numéro n'est annoncé « retrait réussi », mais un retrait vers le numéro MTN « paiement réussi » aboutit (`paid`, constaté le 31/12/2026).
- Idempotence : renvoyer avec la même clé redonne le même `po_…`.
- Solde sandbox épuisé : vrai refus `422 validation_failed`, traité comme un échec net, sans retrait créé.
- Commission : environ **2,3 %, arrondie à l'inférieur**, et non 2 %. Observé : 100 → 2, 200 → 4, 300 → 6, 400 → 9, 500 → 11, 700 → 16, 1 000 → 23 FCFA. VOTALLY annonce donc 2,3 % arrondi au supérieur (`MERCYPAY_PAYOUT_FEE_BPS=230`) : l'organisateur ne reçoit jamais moins qu'annoncé. La commission réellement appliquée est enregistrée et c'est elle qui est comptabilisée.
- Statuts : `requested`, `approved`, `processing`, `paid`, `failed`, `rejected`, `canceled` ; précision `status_detail` (`delayed`, `pending_processing`).
- Solde marchand insuffisant : `422 validation_failed`, `param: amount`, « Solde disponible insuffisant pour ce montant. »

- **Plafond du compte marchand** (CI du 31/12/2026) : après 10 retraits créés sur une période glissante (bloqué au moins 30 min, libre 3 h après), Mercy Pay refuse les suivants : « Trop de demandes de retrait récentes pour ce compte. » Le refus porte le même code (`422 validation_failed`, `param: amount`) qu'un solde insuffisant : seul le texte les distingue. Le plafond vaut pour **tout VOTALLY**, pas par organisateur. À faire confirmer et relever par Mercy Pay avant la production.
- **Un solde par opérateur** (`GET /api/v1/wallets`) : l'argent payé par Orange va sur le solde Orange, et un retrait vers MTN part du solde MTN. `POST /api/v1/wallet_transfers` déplace de l'argent entre les deux, immédiatement et sans frais.

**Ce que fait VOTALLY** (`api/src/providers/mercypay.ts`, `api/src/payouts.ts`, `api/src/routes/webhooks.ts`)
| Étape | Comportement |
|---|---|
| Choix du fournisseur | Production : Mercy Pay dès que `PAYMENT_PROVIDER=mercypay` (clé live obligatoire en production). Hors production : simulateur, sauf `PAYOUT_PROVIDER=mercypay`. |
| Avant l'envoi | KYC validé, code de confirmation, montant ≤ solde retirable et ≥ minimum. Commission annoncée : `MERCYPAY_PAYOUT_FEE_BPS` (2,3 %) arrondie au FCFA supérieur. |
| Envoi | `POST /payouts` : `amount` = montant demandé par l'organisateur, `destination` mobile money (`MTN_MOMO_CMR` / `ORANGE_CMR`, `237…`), `metadata.votally_payout_id`. Clé d'idempotence : `votally-payout-<id du retrait>`. |
| Solde de l'opérateur | Avant l'envoi, si le solde Mercy Pay de l'opérateur du bénéficiaire ne suffit pas, il est complété depuis l'autre solde mobile money (`wallet_transfers`, clé `votally-transfer-<id>-<solde>`). Si la lecture ou le virement échoue, le retrait est demandé quand même et Mercy Pay tranche. |
| Plafond de Mercy Pay atteint | Retrait en échec avec le vrai motif (« Mercy Pay limite le nombre de retraits »), aucune écriture : l'organisateur retrouve son solde et peut redemander plus tard. |
| Traçabilité | Colonnes ajoutées par la migration 030 : référence `po_…`, statut brut et précision Mercy Pay, code d'échec, commission et net réellement appliqués, date de la dernière vérification, nombre d'envois. Les montants Mercy Pay et la référence ne changent plus une fois connus. |
| Correspondance des statuts | `requested` / `approved` / `processing` → en cours ; `paid` → réussi ; `failed` / `rejected` / `canceled` → échec. |
| Réussi | `complete_payout` : organisateur débité du montant demandé, une seule écriture (clé `payout:<id>`), avec le net et la commission réellement appliqués par Mercy Pay. |
| Échec, solde Mercy Pay insuffisant, refus | Retrait en échec avec motif clair, aucune écriture : l'organisateur retrouve son solde. |
| Issue incertaine | Réseau, délai, 5xx, 409, 429 : rien n'est conclu, la somme reste réservée. La tâche de fond cherche le retrait chez Mercy Pay par sa référence VOTALLY (`GET /payouts`) avant tout renvoi, puis renvoie avec la même clé s'il n'existe pas. |
| Webhook | Signature et fraîcheur vérifiées, anti-rejeu par `evt_…`, rattachement par `po_…` ou par la référence VOTALLY, puis relecture `GET /payouts/{id}` : le contenu du webhook ne décide jamais. |
| Contrôles | Identifiant, environnement (sandbox/live), devise, montant, rattachement et cohérence commission + net = montant. Toute incohérence bloque et reste journalisée. |

**Tests**
- `api/test/mercypay-payouts.test.ts` (Mercy Pay simulé, fidèle au contrat) : succès, échec, annulation, doublon (idempotence), solde Mercy Pay insuffisant, solde retirable, réponse perdue, réseau coupé, webhook reçu avant la réponse, webhook rejoué, mal signé, au contenu non confirmé, environnement incohérent.
- Sandbox réelle (`mercypay-sandbox.e2e.test.ts`, au vert en CI) : pour chaque numéro de test « retrait », création, renvoi avec la même clé (même `po_…`), suivi par `GET /payouts/{id}` jusqu'à l'échec annoncé, gestion du refus « solde insuffisant ». Le parcours complet d'un organisateur (votes payés, identité, numéro vérifié, code, retrait, webhook rejoué) contrôle que le solde reste exact quelle que soit l'issue. Au plus 4 retraits par exécution, à cause du plafond du compte.

- `payouts_before_insert` (migration 044) : le retrait part vers le numéro vérifié choisi, MTN ou Orange, quel que soit l'opérateur du dossier KYC.

**Reste à vérifier en production**
- La **validation automatique des retraits** : selon la documentation, les seuils (`limits.payout_auto_approval` de `GET /api/v1/account`) sont à 0 par défaut en live. Sans demande au support, chaque retrait attendrait une validation manuelle.
- Le **premier retrait réel réussi** avec la clé live : petit montant vers un numéro de l'équipe. En sandbox, le chemin `paid` a été vérifié le 31/12/2026 (5 000 FCFA demandés, 115 de frais, 4 885 envoyés, webhook `payout.paid` rejoué sans double effet).
- La réception du webhook `payout.paid` sur l'URL publique.
- Le taux de commission réel en production (2 % annoncés, 2,3 % en sandbox), à confirmer auprès de Mercy Pay. Il s'ajuste avec `MERCYPAY_PAYOUT_FEE_BPS`.
- Le solde Mercy Pay de VOTALLY doit couvrir les retraits. Sinon, le retrait échoue proprement (« solde Mercy Pay de VOTALLY insuffisant ») et l'organisateur garde son solde.

## 7. Hors périmètre de cette phase (documenté, non simulé)

- **Remboursements effectifs** : l'API existe (§1). Les remboursements restent signalés (`needs_refund`) et comptabilisés par l'administration comme avant. L'appel `POST /payments/{id}/refunds` sera branché dans une étape dédiée.
- **Frais affichés** : `FEE_RATE_BPS` reste une estimation configurable. `POST /fees/quote` pourrait la remplacer.

## 8. Configuration pas à pas (préproduction, puis production)

Ces étapes se font dans le tableau de bord Mercy Pay et dans le `.env` de l'API. Aucune clé ne va dans `web/`.

**A. Préproduction (sandbox)**
1. Tableau de bord Mercy Pay, environnement **sandbox**, section des clés API : créer une clé `mp_sandbox_…`.
2. Section des webhooks : ajouter un endpoint `https://<api-de-preproduction>/webhooks/payments/mercypay`,
   événements `payment.succeeded`, `payment.failed`, `checkout_session.completed`, `payout.paid`, `payout.failed`, `payout.canceled`. Copier le secret `whsec_…`.
3. `.env` de l'API : `NODE_ENV=development` (ou une préproduction non `production`), `PAYMENT_PROVIDER=mercypay`,
   `MERCYPAY_API_KEY=mp_sandbox_…`, `MERCYPAY_WEBHOOK_SECRET=whsec_…`. Redémarrer l'API.
4. Vérifier : un vote payant avec un numéro de test « succès » de la documentation Mercy Pay doit passer `confirmed` ;
   Carte : un vote d'au moins 5 000 FCFA payé par « Carte bancaire » avec la carte de test `4242 4242 4242 4242` (`12/34`, CVC `123`) doit revenir sur `/paiement/retour` puis passer `confirmed` ;
   le tableau de bord Mercy Pay doit montrer le webhook livré avec la réponse `200`.
5. CI : les secrets GitHub `MERCYPAY_SANDBOX_API_KEY` (et facultativement `MERCYPAY_SANDBOX_WEBHOOK_SECRET`) activent les tests
   sandbox réels ; onglet Actions → « VOTALLY CI » → Run workflow sur la branche voulue.

**B. Production (argent réel — à faire avec l'accord explicite de la responsable du projet)**
1. Environnement **live** : créer la clé `mp_live_…` et un **nouvel** endpoint webhook `https://api.votally.com/webhooks/payments/mercypay`
   (mêmes événements) ; copier son secret.
2. `.env` de production : `NODE_ENV=production`, `PAYMENT_PROVIDER=mercypay`, `PAYOUT_PROVIDER=` (vide),
   `MERCYPAY_API_KEY=mp_live_…`, `MERCYPAY_WEBHOOK_SECRET=whsec_…`, `FEE_RATE_BPS` et `MERCYPAY_PAYOUT_FEE_BPS` alignés sur le
   barème du contrat. L'API refuse de démarrer avec une clé sandbox en production, et avec une clé live ailleurs.
3. Vérifier qu'aucun paiement Notch Pay n'est encore en attente (requête du §5).
4. Premier encaissement réel : vote de 100 FCFA sur un événement de test → `confirmed`, webhook livré (`200`), ligne dans
   `/admin/transactions`, écriture `CLEARING:mercypay` équilibrée.
5. **Premier retrait réel** : petit montant vers un numéro de l'équipe, événement clos depuis le délai de sécurité.
   Relever la commission réellement prélevée et ajuster `MERCYPAY_PAYOUT_FEE_BPS`. Ce chemin (`paid`) est vérifié en sandbox depuis le 31/12/2026.
6. Faire tourner les secrets si l'un d'eux a été partagé par un canal non chiffré.

**En cas de problème**
- Webhook refusé (`401`, journal « [webhook] signature refusée ») : secret erroné ou horloge du serveur décalée de plus de 5 minutes.
- Paiement resté « en attente » : le rapprochement automatique le re-vérifie toutes les 3 minutes ; à la main :
  `POST /public/orders/<référence>/verify` ou `npm --prefix api run payments:reconcile`.
- Retrait en échec « solde Mercy Pay de VOTALLY insuffisant » : approvisionner le compte marchand ; l'organisateur garde son solde.
