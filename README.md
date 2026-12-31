# VOTALLY

Plateforme SaaS d'événements pour le marché camerounais (FCFA, Mobile Money) : **votes** gratuits ou payants,
**billetterie** facultative avec QR codes, **mini-sites** entièrement personnalisables, tableaux de bord organisateur et
administration. Paiements et retraits par **Mercy Pay**.

> État : phases 1 à 8 de la refonte terminées et testées (voir [docs/TESTS_PHASE8.md](docs/TESTS_PHASE8.md)).
> Pas encore déployé en production. Reste à vérifier en production : le premier retrait réel Mercy Pay et la livraison réelle des webhooks.

## Fonctionnalités

| Module | Ce que fait l'organisateur | Ce que fait le public |
|---|---|---|
| Événements | 11 types (concours de beauté, musique, sport, festival, cérémonie…), catégories de la plateforme, brouillon → publication → pause → clôture, équipe (gestionnaire, observateur) | Découvrir les événements (`/evenements`, `/categories`) |
| Participants | Candidates, artistes, équipes, projets… regroupés par catégories | Profils, partage |
| Vote | Gratuit (quota par numéro), payant ou mixte, packs, sessions de vote, résultats en direct / à la clôture / masqués | Voter par MTN MoMo ou Orange Money ; classement |
| Billetterie (facultative) | Offres publiques ou sur code, capacité, limites, dates de vente et de validité ; contrôle des entrées par QR (caméra ou lecteur) | Acheter, recevoir billets numériques et PDF |
| Mini-site | 8 thèmes, couleurs, polices, sections ordonnables et masquables, médias, domaine personnalisé ; brouillon puis publication | `https://<slug>.votally.com` |
| Finances | Recettes séparées votes / billets, commissions (8 % / 5 %), soldes, retraits Mercy Pay après KYC | — |
| Administration | Rôles super_admin, finance, modération, support : utilisateurs, KYC, événements, transactions, commissions, litiges, réglages | — |

## Structure

```
api/            API Node.js + TypeScript (Express, zod, pg) — src/ et test/ (vitest + supertest sur PostgreSQL réel)
web/            Site Next.js 15 (React 19) : site public, mini-sites, espace organisateur, administration
db/migrations/  Schéma PostgreSQL 001 → 032 (règles métier vérifiées par la base) ; down/ : retours arrière 024+
db/tests/       invariants.sql : contrôles d'intégrité
scripts/        migrate.js · seed-demo.mjs · seed-showcase.mjs · make-admin.mjs · e2e/phase8-browser.mjs
docs/           documentation (ci-dessous)
```

## Démarrage local

Prérequis : Node.js 22+ et PostgreSQL 16 (ou Docker).

```bash
npm run db:up                                   # PostgreSQL de développement (docker compose)
cp .env.example .env                            # remplir JWT_SECRET et PHONE_HASH_PEPPER (voir le fichier)
cp web/.env.example web/.env.local
npm ci && npm run api:install && npm run web:install
npm run db:migrate                              # applique les migrations
npm run api:dev                                 # API   → http://localhost:3000
npm run web:dev                                 # Site  → http://localhost:3001
node scripts/seed-showcase.mjs                  # données de démonstration complètes (via l'API)
```

En développement, les codes de vérification s'affichent sur la page et le bouton « Simuler le paiement » remplace Mercy Pay
(`PAYMENT_PROVIDER=mock`). Pour la sandbox Mercy Pay : [docs/MERCYPAY.md §8](docs/MERCYPAY.md).

## Tests

```bash
# Sur une base DÉDIÉE (les tests créent des données que la base conserve : votes, ledger et audit sont immuables)
npm --prefix api run typecheck && npm --prefix api test       # 136 tests
npm --prefix web run typecheck && npm --prefix web test       # 76 tests
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/invariants.sql
# Navigateur réel (Playwright installé sur la machine), API + site lancés :
node scripts/e2e/phase8-browser.mjs captures/
```

La CI GitHub (`.github/workflows/ci.yml`) rejoue migrations, aller-retour des migrations, invariants, typage, tests, build du
site et, si le secret `MERCYPAY_SANDBOX_API_KEY` existe, les tests contre la vraie sandbox Mercy Pay.

## Documentation

| Sujet | Document |
|---|---|
| API (toutes les routes, rôles, erreurs) | [docs/API.md](docs/API.md) |
| Variables d'environnement | [docs/ENVIRONNEMENT.md](docs/ENVIRONNEMENT.md) · [.env.example](.env.example) · [web/.env.example](web/.env.example) |
| Mise en ligne gratuite (démonstration, pas à pas) | [docs/GUIDE_DEMARRAGE_GRATUIT.md](docs/GUIDE_DEMARRAGE_GRATUIT.md) |
| Mise en production sur Render (pas à pas) | [docs/DEPLOIEMENT_RENDER.md](docs/DEPLOIEMENT_RENDER.md) |
| Déploiement sur un serveur classique, mise à jour, retour arrière | [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md) |
| Sauvegardes et restauration | [docs/SAUVEGARDES.md](docs/SAUVEGARDES.md) |
| Mercy Pay (paiements, retraits, configuration pas à pas) | [docs/MERCYPAY.md](docs/MERCYPAY.md) |
| Tests et sécurité de la phase 8 | [docs/TESTS_PHASE8.md](docs/TESTS_PHASE8.md) |
| Architecture multi-événements | [docs/ARCHITECTURE_PHASE1.md](docs/ARCHITECTURE_PHASE1.md) |
| Moteur de vote | [docs/VOTING_ENGINE.md](docs/VOTING_ENGINE.md) |
| Mini-sites | [docs/MINI_SITES.md](docs/MINI_SITES.md) |
| Billetterie | [docs/TICKETING.md](docs/TICKETING.md) |
| Tableaux de bord et administration | [docs/MANAGEMENT_ADMIN.md](docs/MANAGEMENT_ADMIN.md) · [docs/permissions.md](docs/permissions.md) |
| Application installable (PWA) | [docs/PWA.md](docs/PWA.md) |
| Interface (charte rouge / noir / blanc) | [docs/UX_UI_PHASE7.md](docs/UX_UI_PHASE7.md) |
| Durcissement sécurité (blocs précédents) | [docs/security-hardening.md](docs/security-hardening.md) |
| Historique des blocs 1 à 6 | [HANDOFF.md](HANDOFF.md) (historique, peut être dépassé) |

## Principes à ne pas casser

- Aucune donnée supprimée : votes, paiements, écritures comptables, billets et journal d'audit sont immuables ; on corrige par écriture inverse.
- Le prix est toujours calculé par le serveur ; un paiement n'est confirmé qu'après relecture chez l'agrégateur, et la base refuse toute confirmation sans paiement réussi du bon montant.
- Chaque route vérifie elle-même le rôle (masquer un bouton n'est jamais une protection).
- `PHONE_HASH_PEPPER` ne se change jamais.
