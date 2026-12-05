# Phase 8 — Rapport des tests globaux, de sécurité et de mise en production

État au 5 décembre 2026, branche `claude/project-thread-5jpz0a` (empilée sur la phase 7).
Règle suivie : rien n'est déclaré terminé sans avoir été exécuté. Ce qui n'a pas pu l'être est listé au §6.

## 1. Résultat global

| Suite | Commande | Résultat |
|---|---|---|
| Migrations 001 → 032 sur base neuve | `node scripts/migrate.js up` | ✅ |
| Aller-retour des migrations 032 → 024 puis `up` | voir CI (« Migration rollback round trip ») | ✅ schéma identique |
| Invariants de la base | `psql -f db/tests/invariants.sql` | ✅ 34 contrôles |
| API : typage | `npm --prefix api run typecheck` | ✅ |
| API : tests (unitaires, intégration, API, base, sécurité, paiement, charge) | `npm --prefix api test` | ✅ 137 réussis, 1 ignoré (sandbox Mercy Pay réelle, lancée en CI) |
| Web : typage + tests | `npm --prefix web run typecheck && npm --prefix web test` | ✅ 76 réussis |
| Web : build de production | `npm --prefix web run build` | ✅ |
| Navigateur réel (Chromium), parcours et responsive | `node scripts/e2e/phase8-browser.mjs` | ✅ 19/19 |
| Parcours complet par l'interface : inscription → connexion → mot de passe oublié → création → publication → votes → résultats | `RESET_LIMITS_DB=<base de dev> node scripts/e2e/parcours-complet.mjs` | ✅ 20/20 (captures : `phase8/parcours/`) |
| Sauvegarde / restauration | `pg_dump` → `pg_restore` dans une base neuve | ✅ mêmes volumes, 32/32 migrations |
| Dépendances de production | `npm audit --omit=dev` | API et racine : 0. Web : voir §5 |
| Sandbox Mercy Pay réelle | CI GitHub (`MERCYPAY_SANDBOX_API_KEY`) | ✅ au vert sur la phase 6 (5/12, 18 h UTC). À relancer sur cette branche après envoi. |

Avant la phase 8 : 113 tests API et 75 tests web. Ajouts : `api/test/scenarios-phase8.test.ts` (5),
`security-phase8.test.ts` (15), `concurrency-phase8.test.ts` (4), un test web, le script navigateur.

## 2. Scénarios fonctionnels (8.1)

Exécutés **deux fois** : par l'API (`scenarios-phase8.test.ts`, paiements via le connecteur Mercy Pay de production branché sur
un double fidèle au contrat officiel, webhooks signés HMAC) et dans un **vrai navigateur** contre l'API et le site lancés
(`phase8-browser.mjs`, paiement par le simulateur du mode test). Captures : `/mnt/project-files/phase8/`.

| Scénario | Étapes vérifiées | Résultat |
|---|---|---|
| **A. Concours de beauté** | inscription (espace fermé avant vérification du code) → création `beauty_pageant` → 3 candidates → session de vote (plafond, résultats en direct) + pack → personnalisation du mini-site (thème « premium », couleur, texte) et publication → site invisible tant que l'événement est en brouillon → publication → devis serveur (montant envoyé par le client ignoré) → paiement Mercy Pay → webhook → votes confirmés → paiement refusé sans vote → résultats (7 votes, classement) → recettes nettes 644 FCFA (8 %) → export CSV → clôture : plus de vote, résultats conservés. Navigateur : couleur de l'organisatrice appliquée, total « 513 FCFA », « Merci, ton vote est enregistré ! », classement. | ✅ |
| **B. Événement musical** | création `music` → 2 catégories → 3 artistes/groupes → site « artistic » publié → offres Standard et VIP (capacité 2) → billetterie ouverte → achat de 3 billets → aucun QR avant paiement → paiement → 3 QR distincts (≥ 256 bits) + PDF → capacité VIP respectée → contrôle : 1er passage accepté, 2e « déjà utilisé », QR inventé refusé → journal des entrées. Navigateur : « Acheter un billet » → section Billets → achat → « Paiement confirmé » → billets avec QR → scanner de l'espace organisateur. | ✅ |
| **C. Sans billetterie** | création → vote gratuit 1 / 24 h → site « institutional » publié → publication → **aucune** trace de billetterie (événement, site publié, catalogue `404`, achat `404`, page web sans le mot « billet ») → 3 votes → 4e vote du même numéro refusé (quota) → paiement impossible → résultats. | ✅ |
| **D. Vote + billetterie** | création → vote payant 200 FCFA → billetterie → 2 achats de votes, 2 achats de billets (dont 1 refusé) → 4 transactions séparées vote/billet avec statut exact → soldes : votes 3 000 → 2 760 net, billets 20 000 → 19 000 net, total 21 760, rien de retirable avant clôture → grand livre équilibré → statistiques (2 commandes payées, 2 billets, 15 votes du jour) → même transaction visible côté administration (rôle finance), refusée à un organisateur. Navigateur : page Finances affiche les montants de l'API, tableau de bord liste les événements. | ✅ |

## 3. Tests techniques (8.2)

| Type | Où |
|---|---|
| Unitaires | signatures Mercy Pay, normalisation des téléphones, modèle des mini-sites, formats (`mercypay.test.ts`, `security.test.ts`, `web/test/*`) |
| Intégration / API | tous les fichiers `api/test/*.test.ts` (supertest sur l'application réelle et PostgreSQL réel) |
| Frontend | `web/test/*` (jsdom) + navigateur réel (`scripts/e2e/phase8-browser.mjs`) |
| Base de données | invariants SQL, aller-retour des migrations, contraintes vérifiées par la base (confirmation sans paiement refusée, journal immuable, ledger équilibré) |
| Sécurité | `security-phase8.test.ts` (§4) |
| Paiement | `mercypay.test.ts`, `mercypay-payouts.test.ts`, scénarios A/B/D, sandbox réelle en CI |
| Charge (pertinente) | `concurrency-phase8.test.ts` : 40 achats simultanés pour 5 places → exactement 5 vendues ; 30 votes gratuits simultanés du même numéro → 1 ; webhook rejoué 25 fois en parallèle → votes crédités une fois, ledger équilibré ; 300 lectures simultanées → 0 erreur (médiane ≈ 0,6 s sur une instance de test locale) |
| Responsive | 10 pages publiques à 360, 768 et 1 440 px + espace organisateur à 360 et 1 440 px : aucun débordement horizontal ; 0 erreur JavaScript |
| Non-régression | les 113 tests API et 75 tests web des phases 1 à 7 passent sans modification |

## 4. Sécurité (8.3)

| Point | Vérification | Résultat |
|---|---|---|
| Authentification | 24 routes privées sans session → `401` ; jeton forgé refusé ; compte suspendu coupé immédiatement | ✅ |
| Autorisations | observateur : lecture seule ; gestionnaire : pas d'argent, pas de clôture ni de publication ; équipe VOTALLY limitée à sa matrice (modérateur sans transactions, support sans KYC ni rôles) | ✅ |
| Isolation entre organisateurs | 20 lectures et 11 écritures sur l'événement d'un autre → `403`/`404`, aucune donnée divulguée, rien modifié ; absent de sa liste et de ses finances | ✅ |
| Endpoints / entrées | identifiants piégés → `400`/`404` (jamais `500`) ; champs réservés ignorés (propriétaire, statut, rôle) ; tailles et prix invalides refusés ; corps > 100 Ko → `413` | ✅ |
| Injections | SQL dans la recherche publique et 4 recherches d'administration : traité comme du texte ; SQL dynamique limité à des listes blanches (revue du code) ; contenu HTML stocké tel quel et rendu échappé par React | ✅ |
| Paiements | prix toujours calculé par le serveur ; webhook non signé / mal signé refusé ; rejeu sans double crédit ; la base refuse une confirmation sans paiement réussi du bon montant ; simulateur absent en production et inopérant sur un paiement Mercy Pay | ✅ |
| QR codes | jeton aléatoire ≥ 256 bits, empreinte SHA-256 en base, billet d'un autre événement refusé même pour le même organisateur, QR modifié refusé, un seul passage | ✅ |
| Données personnelles | réponses publiques sans téléphone, email, hash ni identifiant du propriétaire ; numéro du votant haché + masqué ; organisateur ne voit que le numéro masqué | ✅ |
| Journalisation | voir correction n° 1 | ✅ après correction |

### Corrections apportées en phase 8

1. **Secrets dans le journal d'audit** (migration `032_audit_hardening`). La journalisation automatique copiait la ligne entière :
   changer le rôle d'équipe d'un utilisateur écrivait son **hash de mot de passe** (et son secret TOTP chiffré), geler ou modérer un
   événement écrivait le hash de son mot de passe d'accès. Désormais ces champs sont retirés et le numéro de retrait est masqué.
   Les lignes déjà écrites restent (journal immuable, aucune suppression de données) ; il n'est exposé par aucune route.
   *Constaté sur la base de test : 44 lignes concernées ; à vérifier sur la base réelle (`SELECT count(*) FROM audit_logs WHERE before_data ? 'password_hash' OR after_data ? 'password_hash' OR before_data ? 'access_password_hash'`).*
2. **Opérations sensibles non journalisées** : publication, pause, clôture et suppression d'un événement, changement du prix ou du
   type de vote, publication du mini-site, équipe (invitation, acceptation, rôle, révocation), prix et capacité des billets, sessions
   de vote. Désormais journalisées avec leur auteur (les routes d'équipe et de billets passent par une transaction qui l'identifie).
3. **Bouton « Acheter un billet » sans effet** : un mini-site personnalisé *avant* l'ouverture de la billetterie n'avait pas de
   section Billets ; le bouton menait à l'accueil et l'achat était impossible depuis le site. À l'ouverture de la billetterie, la
   section est ajoutée au brouillon et à la version publiée **sauf** si l'organisateur en a déjà une (même masquée : son choix est
   respecté). Le bouton n'apparaît plus s'il n'y a nulle part où acheter.
4. **Mobile** : la page Finances et le tableau de bord de l'espace organisateur débordaient horizontalement à 360 px (colonne de
   grille trop large, filtres). Corrigé ; champs du formulaire d'offre de billet contenus dans leur cellule.
5. **CI** : l'aller-retour des migrations ignorait 031 et 032. Ajoutées.
6. **Next.js** 15.5.28 → 15.5.29 (correctifs de sécurité de novembre 2026).
7. **Limite de connexion trop stricte** (trouvé par le parcours complet). La limite « 5 connexions / 15 min » s'appliquait aussi,
   par préfixe, à l'envoi et à la vérification du code : une connexion normale consommait 3 essais sur 5, et une faute de frappe
   suivie d'une reconnexion bloquait l'utilisateur. Elle ne compte plus que la saisie du mot de passe ; l'envoi (3) et la
   vérification du code (8) gardent leurs propres limites.
8. **Fuite par le temps de réponse à la connexion** (revue de l'authentification). Pour un email inconnu, bcrypt rejetait aussitôt
   le faux hachage (0 ms contre ~250 ms en production) : on pouvait savoir si un email ou un numéro est inscrit. Le hachage factice
   est maintenant valide et au même coût ; test de non-régression ajouté.

### Revue de l'authentification (parcours complet)

Vérifié dans le navigateur, uniquement par l'interface : pages privées redirigées vers la connexion sans session ; mot de passe trop
court bloqué ; mauvais code d'inscription refusé ; cookies de session et de renouvellement `httpOnly`, `SameSite=Lax` (et `Secure`
en production), aucun jeton lisible par JavaScript ; déconnexion effective côté serveur (`/auth/me` → 401) ; mauvais mot de passe
→ message neutre ; connexion en deux étapes (mot de passe puis code) ; liste des appareils connectés ; mot de passe oublié : l'ancien
est refusé, le nouveau accepté, et **toutes les sessions ouvertes ailleurs sont fermées** ; délai de 60 s entre deux codes pour un
même compte. Dans le code : codes à usage unique hachés, essais limités par code, jeton d'étape de connexion signé valable 5 min.

## 5. Points de vigilance restants (non bloquants, à décider)

- `npm audit` signale encore Next.js 15.5.29 et la copie de PostCSS 8.4.31 embarquée par Next. Les avis Next de novembre 2026 sont
  corrigés en 15.5.29 d'après l'annonce officielle ; les avis PostCSS concernent le traitement de CSS non fiable au build, ce que
  VOTALLY ne fait pas. Le passage à Next 16 supprimerait l'alerte mais est une mise à jour majeure : à planifier séparément.
- **Limites par adresse IP et réseaux mobiles partagés.** Les limites (5 connexions / 15 min, 5 inscriptions / heure) sont comptées
  par adresse IP. Au Cameroun, beaucoup d'abonnés d'un même opérateur sortent par la même adresse : plusieurs organisateurs
  pourraient se bloquer entre eux. Le vote public n'est pas concerné (pas de compte). À surveiller après le lancement ; si besoin,
  compter aussi par compte visé. Sur Render, régler `TRUST_PROXY_HOPS` pour que l'API voie la vraie adresse du client.
- L'inscription avec un email déjà utilisé répond « Cette valeur existe déjà » : cela révèle qu'un compte existe (choix courant,
  limité à 5 essais par heure). À changer seulement si vous le souhaitez.
- Un webhook authentique qui désigne un paiement inconnu répond `500` (Mercy Pay le renverra). Sans risque, mais bruyant dans les journaux.
- `GET /public/ticket-orders/<référence>` renvoie les QR à quiconque connaît la référence (`TK-` + 128 bits aléatoires) : c'est le
  lien du billet. Ne jamais le publier.

## 6. Ce qui n'est PAS vérifié (honnêtement)

| Point | Pourquoi | Que faire |
|---|---|---|
| **Retrait réussi (`paid`) chez Mercy Pay** | La sandbox n'a aucun numéro « retrait réussi » (ses numéros de test échouent tous) et prélève ≈ 2,3 % au lieu des 2 % documentés. Le chemin réussi n'est testé que sur le double de test. | Premier retrait réel de petit montant en production, relever la commission réelle (docs/MERCYPAY.md §8 B.5). |
| Livraison réelle des webhooks par Mercy Pay | La sandbox ne peut pas joindre un environnement de test privé ; mercy-pay.com est inaccessible depuis l'environnement de test cloud. | Préproduction publique ou CLI `mercy-pay/cli` (docs/MERCYPAY.md §8 A.4). |
| Sandbox Mercy Pay réelle sur **cette** branche | Elle tourne en CI GitHub, qui ne se lance qu'après envoi de la branche. | Lancer « VOTALLY CI » sur la branche une fois envoyée. |
| Emails (Resend), SMS (SmsPro), stockage S3 réels | Comptes de production non disponibles ; testés avec leurs modes console / local. | Contrôles après déploiement (docs/DEPLOIEMENT.md §5). |
| Navigateurs autres que Chromium, vrais téléphones | Seul Chromium est disponible ici (tailles d'écran émulées). | Passage manuel sur un Android et un iPhone. |
| Charge à l'échelle de la production | Mesures sur une instance locale ; pas d'infrastructure cible. | Test de charge sur la préproduction avant un grand événement. |
| Déploiement en production réelle | Non effectué : il demande l'accord explicite de la responsable et les comptes de production. | docs/DEPLOIEMENT.md. |
