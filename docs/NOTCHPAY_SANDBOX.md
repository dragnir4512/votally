# Validation Notch Pay Sandbox

Ce contrôle valide la véritable API Notch Pay sans utiliser d'argent réel. Il initie une session de paiement de test avec un numéro camerounais, puis vérifie côté serveur la référence, le montant, la devise et le statut initial.

## Activation dans GitHub Actions

Dans le dépôt GitHub, ouvrir **Settings → Secrets and variables → Actions**.

Créer le secret :
- `NOTCHPAY_TEST_PUBLIC_KEY` : clé publique de test Notch Pay (elle doit commencer par `pk_test_` ou `test_`).

Créer la variable (facultative pour le smoke test) :
- `NOTCHPAY_SANDBOX_CALLBACK_URL` : URL HTTPS de retour de l'environnement VOTALLY de test. À défaut, l'action utilise une URL neutre uniquement pour valider l'initialisation de paiement.

Ne jamais créer de secret avec une clé live. Ne jamais publier de clé dans un commit, une issue, un commentaire ou un message.

Après ajout du secret, pousser un nouveau commit sur `feature/votally-voting-ticketing-upgrade) ou relancer la CI. Le job API exécutera alors `npm --prefix api run notchpay:sandbox`. Sans secret, l'étape est ignorée explicitement et la CI standard continue normalement.

## Ce que fait le smoke test

- Envoie une demande de paiement de 1 000 XAF, en MTN Sandbox, avec le numéro de test `+237670000000).
- N'envoie aucun champ e-mail.
- Vérifie que Notch Pay retourne une référence exploitable et une URL de paiement.
- Interroge ensuite Notch Pay côté serveur et vérifie le montant XAF ainsi que le statut initial.
- Affiche la référence et confirme qu'une URL de paiement a été retournée. Pour éviter de publier un lien de checkout dans les journaux CI, l'URL n'est affichée que si `NOTCHPAY_SANDBOX_PRINT_CHECKOUT_URL=1` est explicitement défini lors d'une exécution locale.

Le smoke test ne confirme pas à lui seul le parcours complet de paiement, la réception du webhook, ni l'émission d'un billet. Ces étapes nécessitent que l'utilisateur termine le checkout et qu'un environnement VOTALLY public soit configuré avec le webhook Notch Pay.

## Numéros de test camerounais

| Scénario | MTN | Orange |
|---|---|---|
| Réussite | `+237670000000` | `+237690000000` |
| Solde insuffisant | `+237670000001` | `+237690000001` |
| Échec | `+237670000002` | `+237690000002` |
| Timeout | `+237670000003` | `+237690000003` |
| Annulation | `+237670000004` | `+237690000004` |

Ces numéros ne sont utilisables qu'avec les clés Sandbox.

## Point de vigilance : e-mail

La documentation Notch Pay n'est pas parfaitement uniforme : le guide Quickstart marque l'e-mail comme requis dans l'objet `customer`, tandis que la documentation Mobile Money décrit des parcours pilotés par numéro de téléphone. Le smoke test de VOTALLY tranche ce point par un appel réel à l'API Sandbox, sans adresse e-mail. Tant que ce test n'a pas réussi avec une clé Sandbox du compte VOTALLY, le paiement téléphone-seul ne doit pas être présenté comme validé en production.
