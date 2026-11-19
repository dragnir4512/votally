# VOTALLY — Billetterie (branche de travail)

## Architecture retenue

La billetterie réutilise le même contrat de fournisseur de paiement que les votes (PaymentProvider) et le même endpoint de webhook (/webhooks/payments/:provider). Les paiements de votes et de billets restent toutefois dans des tables séparées :

- payments reste lié à vote_orders ; le flux historique de confirmation des votes n'est pas remplacé.
- ticket_payments est lié à ticket_orders et applique ses propres contrôles.
- reconcileProviderPayment() cherche d'abord une transaction de vote, puis une transaction de billetterie, et vérifie le montant auprès du même fournisseur avant confirmation.

Cette séparation évite de casser les contraintes SQL et les écritures du module de vote tout en mutualisant NotchPay.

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

NotchPay accepte un numéro de téléphone lorsque l'e-mail est absent pour les paiements Mobile Money. Les parcours API et l'interface de vote ont donc été rendus compatibles avec un e-mail facultatif. Les méthodes exposées actuellement sont MTN MoMo et Orange Money ; la carte reste désactivée.

## État et éléments restant à finaliser

Cette branche contient le socle SQL et API, les tests d'intégration, le traitement partagé des paiements, l'interface publique de vente, l'espace organisateur, le contrôle d'entrée et le PDF avec QR vectoriels. Avant toute fusion ou mise en production, il reste notamment à livrer :

1. parcours de remboursement effectif via un fournisseur de décaissement configuré ;
2. test de bout en bout avec un compte NotchPay de test et validation de la réception réelle des webhooks ;
3. vérification séparée des exigences de production, des secrets et de la politique de conservation des données.

Aucun paiement réel ni décaissement réel n'a été exécuté par cette branche.
