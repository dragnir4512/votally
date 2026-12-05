# Mettre VOTALLY en ligne gratuitement — guide pas à pas

Ce guide est fait pour toi si tu n'as **pas encore de budget** ni de **nom de domaine**. À la fin, VOTALLY sera en ligne
à une adresse du type `https://votally-web.onrender.com`, et tu pourras le montrer et le tester.

> **Important : c'est une version de démonstration, pas encore la vraie mise en ligne.** Avec les offres gratuites,
> certaines choses sont impossibles. Lis la partie « Ce qui ne marche pas en gratuit » (fin du document) avant de
> montrer le site à quelqu'un. N'y mets jamais de vraies données ni de vrai argent.

**Durée** : environ 45 minutes. **Ce qu'il te faut** : ton compte GitHub (celui qui contient le dépôt `votally`) et
une adresse email. **Aucune carte bancaire** n'est nécessaire pour les étapes 1 à 6.

---

## Étape 1 — Créer ton compte Render (5 min)

Render est l'hébergeur : il fait tourner le site, l'API et la base de données.

1. Ouvre **https://render.com** dans ton navigateur.
2. Clique sur **« Get Started »** (ou « Sign Up »), en haut à droite.
3. Choisis **« GitHub »** pour t'inscrire avec ton compte GitHub. Accepte quand GitHub te demande l'autorisation.
4. Si Render te pose des questions (nom, usage), réponds simplement : ce n'est pas bloquant.
5. Tu arrives sur le **tableau de bord** (« Dashboard ») de Render. Il est vide : c'est normal.

## Étape 2 — Autoriser Render à lire le dépôt `votally` (3 min)

1. Dans Render, clique sur **« New »** (bouton en haut), puis sur **« Blueprint »**.
2. Render affiche la liste de tes dépôts GitHub. Si `votally` n'y est pas, clique sur **« Configure account »** (ou
   « Configure GitHub App ») : une page GitHub s'ouvre.
   - Dans « Repository access », choisis **« Only select repositories »**, puis sélectionne **`dragnir4512/votally`**.
   - Clique sur **« Save »** (ou « Install »). Tu reviens sur Render.
3. Le dépôt **`votally`** apparaît maintenant dans la liste. Clique sur **« Connect »** à côté de lui.

## Étape 3 — Créer le site, l'API et la base en une fois (10 min + 15 min d'attente)

Après « Connect », Render affiche un formulaire.

1. **Blueprint Name** : écris `votally`.
2. **Branch** : choisis **`main`**.
3. **Blueprint Path** : laisse **`render.yaml`** (la valeur proposée). Ce fichier décrit la version gratuite.
4. Render affiche ce qu'il va créer : `votally-db` (base de données), `votally-api` et `votally-web`, tous marqués
   **Free**. *S'il affiche une erreur en rouge, fais une capture d'écran et envoie-la-moi : je corrige.*
5. Render te demande **deux valeurs**. Recopie exactement :

   | Où | Nom affiché | Ce que tu écris |
   |---|---|---|
   | votally-api | `CORS_ORIGINS` | `https://votally-web.onrender.com` |
   | votally-web | `API_URL` | `https://votally-api.onrender.com` |

6. Clique sur **« Apply »** (ou « Deploy Blueprint »).
7. Attends. Render crée la base, puis construit l'API et le site. Chaque service passe par « Building » puis
   « Deploying » puis **« Live »** (en vert). Compte **10 à 20 minutes**. Tu peux suivre l'avancement en cliquant sur
   chaque service puis sur l'onglet **« Events »** ou **« Logs »**.

## Étape 4 — Vérifier les deux adresses (5 min)

Render donne à chaque service une adresse en `.onrender.com`. Si le nom était déjà pris par quelqu'un d'autre, Render
ajoute quelques lettres (par exemple `votally-web-a1b2.onrender.com`). Il faut alors corriger les deux valeurs de
l'étape 3.

1. Dans le tableau de bord, clique sur **`votally-web`**. En haut de la page, sous le nom, tu vois son adresse
   (lien violet). **Note-la.**
2. Fais pareil pour **`votally-api`**. **Note son adresse.**
3. **Si les deux adresses sont exactement** `https://votally-web.onrender.com` et `https://votally-api.onrender.com` :
   passe à l'étape 5.
4. **Sinon**, corrige :
   - Clique sur **`votally-api`** → onglet **« Environment »** → à côté de `CORS_ORIGINS`, clique sur le crayon
     (« Edit ») → remplace par l'adresse réelle de **votally-web** → **« Save Changes »**.
   - Clique sur **`votally-web`** → **« Environment »** → `API_URL` → remplace par l'adresse réelle de **votally-api** →
     **« Save Changes »**. Ensuite, en haut à droite, clique sur **« Manual Deploy »** →
     **« Clear build cache & deploy »** (le site doit être reconstruit pour prendre la nouvelle adresse).
   - Attends que les deux services repassent en **« Live »**.

## Étape 5 — Ouvrir VOTALLY (2 min)

Les services gratuits **s'endorment** après 15 minutes sans visite. Le premier chargement prend alors environ une
minute.

1. Ouvre d'abord l'adresse de l'API suivie de `/health`, par exemple `https://votally-api.onrender.com/health`.
   Attends qu'elle affiche `{"ok":true}` (jusqu'à une minute). Cela réveille l'API.
2. Ouvre ensuite l'adresse du site, par exemple `https://votally-web.onrender.com`. La page d'accueil s'affiche.
3. *Si une page affiche « Une erreur est survenue » juste après le réveil : attends 30 secondes et recharge.*

## Étape 6 — Faire un premier essai complet (10 min)

1. Clique sur **« Créer un compte »**. Remplis le formulaire avec **ton** email, puis **« Recevoir mon code »**.
2. **Le code s'affiche directement sur la page** (« Mode développement : code 123456 ») : en version gratuite, aucun
   email n'est envoyé (voir la fin du document). Recopie-le, puis valide.
3. Crée un événement : **« Créer un événement »** → choisis un type → remplis le nom, le **règlement** (obligatoire pour
   publier), le prix d'un vote → ajoute au moins 2 candidats → **« Publier l'événement »**.
4. Dans la page de l'événement, copie le **« Lien direct »** et ouvre-le (de préférence sur ton téléphone).
5. Vote gratuitement, puis fais un vote payant : au moment du paiement, clique sur **« Simuler le paiement »**
   (aucun argent réel).
6. Reviens dans ton espace : les votes et les montants apparaissent dans **Résultats** et **Paiements**.

🎉 Si tout cela marche, VOTALLY est en ligne en version de démonstration.

---

## Étape 7 (facultatif) — Devenir administrateur de la plateforme (5 min)

L'espace `/admin` (gestion de tous les utilisateurs et événements) est réservé aux administrateurs. En gratuit, Render
ne donne pas de console : on passe par une variable.

1. Vérifie que **ton compte existe déjà** (étape 6) — sinon quelqu'un d'autre pourrait s'inscrire avec ton email avant toi.
2. Render → **`votally-api`** → **« Environment »** → **« Add Environment Variable »** :
   - Key : `BOOTSTRAP_ADMIN_EMAIL`
   - Value : ton email (celui de ton compte VOTALLY)
   → **« Save Changes »**. L'API redémarre toute seule.
3. Après 1 à 2 minutes, ouvre **« Logs »** de `votally-api` : tu dois voir `[admin] compte promu administrateur`.
4. **Supprime ensuite la variable** `BOOTSTRAP_ADMIN_EMAIL` (icône corbeille) → **« Save Changes »**.
5. Sur le site, déconnecte-toi, reconnecte-toi, puis ouvre l'adresse du site suivie de `/admin`.

## Étape 8 (facultatif) — Suivre les erreurs avec Sentry (10 min, gratuit)

1. Ouvre **https://sentry.io** → **« Get Started »** → inscris-toi (l'offre gratuite « Developer » suffit, sans carte).
2. Crée un projet : **« Create Project »** → plateforme **« Node.js »** (ou « Express ») → nom `votally-api` →
   **« Create Project »**. Sentry affiche une adresse appelée **DSN** (`https://…@….ingest.sentry.io/…`) : copie-la.
3. Render → `votally-api` → **« Environment »** → **« Add Environment Variable »** → Key `SENTRY_DSN`, Value : le DSN
   copié → **« Save Changes »**.
4. Dans Sentry, crée un deuxième projet : plateforme **« Next.js »**, nom `votally-web`. Copie son DSN.
5. Render → `votally-web` → **« Environment »** → Key `NEXT_PUBLIC_SENTRY_DSN`, Value : ce second DSN →
   **« Save Changes »** → **« Manual Deploy »** → **« Clear build cache & deploy »**.

Sentry ne reçoit ni email, ni numéro de téléphone, ni mot de passe : ils sont retirés avant l'envoi.

## Étape 9 (facultatif) — Essayer les vrais paiements de test Mercy Pay (sandbox)

À la place du bouton « Simuler le paiement », tu peux utiliser la **sandbox** de Mercy Pay (paiements de test, aucun
argent réel) avec ta clé `mp_sandbox_…`.

1. Mercy Pay → espace développeur (environnement **sandbox**) → **Webhooks** → ajoute l'adresse
   `https://votally-api.onrender.com/webhooks/payments/mercypay` (remplace par l'adresse réelle de ton API) →
   événements `payment.succeeded`, `payment.failed`, `payout.paid`, `payout.failed`, `payout.canceled`.
   Copie le **secret** affiché (`whsec_…`).
2. Render → `votally-api` → **« Environment »** :
   - modifie `PAYMENT_PROVIDER` → `mercypay` ;
   - ajoute `MERCYPAY_API_KEY` → ta clé `mp_sandbox_…` ;
   - ajoute `MERCYPAY_WEBHOOK_SECRET` → le secret `whsec_…`
   → **« Save Changes »**.
3. Render → `votally-web` → **« Environment »** → modifie `NEXT_PUBLIC_DEV_MOCK` → `0` → **« Save Changes »** →
   **« Manual Deploy »** → **« Clear build cache & deploy »** (sinon le bouton « Simuler le paiement » resterait affiché
   sans pouvoir fonctionner).
4. Paye un vote avec un **numéro de test** de la sandbox Mercy Pay (voir `docs/MERCYPAY.md`).

*Attention : si l'API dort au moment où Mercy Pay envoie la confirmation, celle-ci peut arriver avec retard ; VOTALLY
revérifie aussi les paiements en attente toutes les 3 minutes quand l'API est éveillée.*

---

## Ce qui ne marche pas en gratuit

| Limite | Pourquoi | Conséquence pour toi |
|---|---|---|
| **Pas d'email ni de SMS** | Resend n'envoie qu'à ta propre adresse tant que tu n'as pas de nom de domaine vérifié ; les SMS SMSPro sont payants (crédits). | Les codes s'affichent **à l'écran**. N'importe qui peut donc créer un compte avec n'importe quel email, ou réinitialiser un mot de passe s'il connaît l'email. **Pas de vrais utilisateurs.** |
| **Pas de vrais paiements** | Les paiements réels demandent la clé **live** de Mercy Pay, obtenue après la **vérification d'identité (KYC)** de ton entreprise, et une API en mode production. | Paiements simulés, ou sandbox Mercy Pay (étape 9). |
| **Les photos disparaissent** | Le disque des services gratuits est effacé à chaque mise en veille ou redémarrage. Le stockage durable (Cloudflare R2) est gratuit jusqu'à un certain volume, mais son activation passe par un enregistrement de moyen de paiement. | Les photos ajoutées disparaissent après quelques minutes d'inactivité. |
| **La base expire au bout de 30 jours** | Offre gratuite de Render : la base devient inaccessible 30 jours après sa création, puis est **supprimée 14 jours plus tard**, sans sauvegarde. | Tout ce qui a été créé (comptes, événements, votes) sera perdu, sauf passage à un plan payant avant la fin. |
| **Mise en veille** | Les services gratuits s'endorment après 15 minutes sans visite. | Premier chargement d'environ 1 minute. Les tâches automatiques (expiration des commandes, vérification des paiements) s'arrêtent pendant le sommeil. |
| **Pas d'adresses `miss-yaounde.votally.com`** | Il faut un nom de domaine à soi. | Chaque événement est à l'adresse `…onrender.com/<nom-de-l-evenement>`. |
| **Heures limitées** | 750 heures par mois pour l'ensemble des services gratuits du compte. | Suffisant pour une démonstration (les services dorment quand personne ne les utilise). |

## Ce qu'il faudra payer pour la vraie mise en ligne

Dans l'ordre où ça débloque le plus de choses :

1. **Un nom de domaine** (ex. `votally.com`), payé à l'année. Il débloque : les adresses `<événement>.votally.com`,
   l'envoi des **emails** avec l'offre gratuite de Resend (dans la limite de son plafond mensuel), une adresse
   professionnelle.
2. **Des crédits SMS** chez SMSPro et un **Sender ID approuvé**, pour envoyer les codes par SMS.
3. **Les plans payants de Render** pour l'API et la base de données : base permanente avec **sauvegardes
   automatiques**, plus de mise en veille, migrations avant chaque mise en ligne.
4. **Cloudflare R2** (gratuit jusqu'à un certain volume, mais un moyen de paiement est demandé à l'activation) pour
   garder les photos.
5. **Mercy Pay en production** : faire la **vérification d'identité (KYC)** pour obtenir la clé `mp_live_…`. Mercy Pay
   prélève ensuite sa commission sur chaque paiement.

Quand tu es prête, la procédure complète est dans [DEPLOIEMENT_RENDER.md](DEPLOIEMENT_RENDER.md) (fichier
`render.production.yaml`). Les comptes, événements et votes de la démonstration ne seront **pas** repris : la
production repart d'une base neuve.

## En cas de problème

- **Un service reste en rouge (« Failed »)** : clique dessus → **« Logs »** → copie les dernières lignes et
  envoie-les-moi.
- **« Origine non autorisée »** quand tu cliques sur un bouton : `CORS_ORIGINS` (sur `votally-api`) ne correspond pas
  exactement à l'adresse du site (étape 4).
- **Pages en erreur partout** : `API_URL` (sur `votally-web`) est fausse, ou le site n'a pas été reconstruit après sa
  modification (étape 4, « Clear build cache & deploy »).
- **« Trop de requêtes »** : les limites anti-abus sont atteintes ; attends 15 minutes. Si cela arrive souvent à
  plusieurs personnes différentes, préviens-moi (réglage `TRUST_PROXY_HOPS`).
