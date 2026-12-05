# VOTALLY — Rapport d'audit, phase 0 : unification Git

Date : 5 décembre 2026 · Branche canonique : `claude/epic-gates-5cwi1l`

## 1. État initial du dépôt

| Référence | Tête | Position | CI |
|---|---|---|---|
| `main` | `d541bd1` (12/11) | base, contenue dans toutes les autres | — |
| `agent/votally-work` | `5ff6dbd` (17/11) | main + 184 commits | ✅ |
| `agent/votally-sms-integration` | `62f3b06` | entièrement contenue dans votally-work (PR 5 fusionnée) | — |
| `agent/votally-public-sites-rebuild` | `ce23588` | entièrement contenue dans votally-work (PR 4 fusionnée) | — |
| `agent/votally-mini-sites-results` | `49a546b` | entièrement contenue dans votally-work (PR 3 fusionnée) | — |
| `fix/notchpay-rebuild-2026-11` | `a46cd59` (19/11) | votally-work + 7 commits (PR 7 ouverte) | ❌ 3 tests API, 2 tests web |
| billetterie (`feature/votally-voting-ticketing-upgrade`) | `342710e` (19/11) | votally-work + 79 commits ; PR 6 fermée, branche réinitialisée puis supprimée | ✅ (seul le smoke sandbox optionnel échoue) |
| tags `bloc-2`, `bloc-4`, `bloc-5` | — | contenus dans la branche canonique | — |

- PR ouvertes : n° 2 (`agent/votally-work` → `main`) et n° 7 (`fix/notchpay` → `agent/votally-work`).
- Dans le conteneur de travail : aucune modification non commitée, aucun fichier non suivi, aucun stash.
  **Les stashes et modifications éventuels sur l'ordinateur de la propriétaire n'ont pas pu être examinés** depuis cette session cloud.
- Historique linéaire jusqu'à `5ff6dbd`, puis deux lignes divergentes (Notch Pay et billetterie).

## 2. Branches examinées et décisions

- **sms-integration, public-sites-rebuild, mini-sites-results** : déjà fusionnées dans votally-work (0 commit manquant). Rien à récupérer.
- **agent/votally-work** : base complète (blocs 1 à 6, SmsPro, sessions, S3, garde-fous financiers). Reprise intégralement.
- **fix/notchpay-rebuild-2026-11** : reprise intégralement (avance rapide) : provider Notch Pay robuste, rapprochement automatique au retour du paiement, idempotence renouvelée.
- **Billetterie** (commits orphelins retrouvés sur GitHub) : réintégrée par fusion, sur décision de la propriétaire. Son historique complet fait maintenant partie de la branche canonique et ne peut plus être perdu.

## 3. Fonctionnalités récupérées (billetterie)

Migration 023 (types de billets, stock, commandes, paiements, billets, contrôle d'accès) ; routes publiques et organisateur ; billets PDF avec QR codes ; check-in ; interfaces `TicketSheet` et `TicketsTab` ; service de paiement commun `payments/payment.service.ts` ; détection du réseau Mobile Money d'après le numéro ; documentation `docs/TICKETING.md` et `docs/NOTCHPAY_SANDBOX.md` ; smoke test sandbox optionnel en CI.

## 4. Conflits résolus

| Fichier | Résolution |
|---|---|
| `api/src/providers/notchpay.ts` | Structure robuste de fix/notchpay (erreurs réseau, domaine `pay.notchpay.co` imposé, lecture tolérante) + apports billetterie (e-mail facultatif si téléphone, nom du client). Libellé rendu générique (« Paiement VOTALLY ») car partagé votes/billets. |
| `web/app/paiement/retour/RetourPaiementClient.tsx` | Page commune votes/billets (billetterie) + vérification automatique auprès du prestataire toutes les 15 s tant que la commande est en attente (fix/notchpay), pour les deux types. |

## 5. Corrections apportées après fusion

1. **Démarrage de l'API** : avec `.env.example` copié tel quel, l'API s'arrêtait (« Configuration invalide »), car les variables `NOTCHPAY_*` vides étaient refusées. Elles sont maintenant traitées comme absentes, comme les variables SMS et S3.
2. **Tests Notch Pay** : 3 tests dépendaient du `.env` local du développeur (absent en CI). Ils fournissent maintenant leur propre URL de retour de test.
3. **Fenêtre de vote** : incohérence issue de la fusion (étiquette « e-mail facultatif » alors que le bouton exige un e-mail). L'e-mail reste **obligatoire** côté interface tant que le paiement « téléphone seul » n'est pas validé sur le sandbox Notch Pay ; l'API, elle, accepte les deux. Tests alignés.

## 6. Fonctionnalités abandonnées

Aucune. Rien n'a été retiré du code des branches examinées.

## 7. Tests exécutés (PostgreSQL 16, Node 22)

| Contrôle | Résultat |
|---|---|
| Migrations 001 → 023 sur base vide | ✅ |
| Typecheck API | ✅ |
| Tests API (auth, concours, votes gratuits et payants, webhooks, Notch Pay, billetterie, retraits, KYC, admin, S3) | ✅ 57 réussis, 1 ignoré (appel réel au sandbox, nécessite une clé) |
| Typecheck web | ✅ |
| Tests web | ✅ 34 réussis |
| Build de production Next.js | ✅ |
| Invariants SQL (ledger équilibré, remboursements, retraits, compteurs) | ✅ tous les tests passent |
| Essai réel API + site : page concours, sous-domaine, connexion, vote gratuit, devis, commande payante, paiement simulé, confirmation, résultats, page de retour | ✅ |
| Recherche de secrets versionnés | ✅ aucun |
| `npm audit` API | ✅ 0 vulnérabilité |
| `npm audit` web | ⚠ `next` (modérée) et `postcss` (haute) : mise à jour à décider |

## 8. Points d'attention relevés (non modifiés)

- **Vote gratuit sans vérification** : depuis le commit `6c2edd1` (13/11, « Remove SMS OTP from free voting »), un vote gratuit n'exige plus de code SMS. Seul le quota par numéro limite les abus : un script peut voter avec des numéros inventés. Choix produit à confirmer, ou à compenser (CAPTCHA, limites par appareil/IP).
- **Paiement « téléphone seul »** non validé chez Notch Pay ; le smoke test sandbox a échoué dans la dernière CI de la billetterie.
- **Retraits réels** non opérationnels en production (prévu ; le décaissement Notch Pay n'est pas activé).
- **CI** : le workflow ne se déclenche pas sur la branche canonique ; à ajouter dans `.github/workflows/ci.yml`.
- **Dépendances web** : mettre à jour `next` et `postcss`.

## 9. État final

- Une seule branche de développement : `claude/epic-gates-5cwi1l` = `main` + votally-work + fix/notchpay + billetterie + corrections.
- Aucune branche d'origine n'a été modifiée ni supprimée ; elles pourront être archivées puis supprimées après validation.
