# Phase 3 — Générateur de mini-sites

## Ce qui est livré
- **Migration 027** (additive, retour arrière `db/migrations/down/027_event_websites.down.sql`) : `website_themes` (8 structures), `event_websites` (thème + réglages, brouillon et version publiée, domaine personnalisé), `website_sections` (sections ordonnées, brouillon / publié), `event_media` (photos hébergées, vidéos en **liens externes** uniquement), nouveaux usages de fichiers `event_media`, `participant_media`, `site_asset`.
- **8 structures visuelles** : Éditorial, Premium, Minimaliste, Sportif, Artistique, Institutionnel, Immersif, Moderne et dynamique. Chacune a sa propre mise en page (hero, titres, cartes, rythme), pas seulement des couleurs.
- **19 types de sections** : en-tête, hero, présentation, programme, participants (aussi « Candidats » et « Équipes » par filtre), catégories, galerie photos, galerie vidéos, classement, résultats, billetterie, partenaires / sponsors, FAQ, contact, compte à rebours, chiffres clés, partage, bloc libre, pied de page. Chaque section a 2 à 5 dispositions.
- **Personnalisation** : couleurs (+ 8 palettes, alerte de contraste), polices (27 polices, 9 associations), taille du texte, majuscules, arrondis, bordures, ombres, espacements, largeur, boutons, cartes, icônes, animations, motifs, grain, halos, image de fond, logo, bannière.
- **Éditeur** (`/espace/<id>/site`) : aperçu en direct ordinateur / tablette / mobile (rendu identique au site réel grâce aux *container queries*), clic sur une section de l'aperçu pour la modifier, glisser-déposer, masquer, dupliquer, supprimer, ajouter, bibliothèque de thèmes, médiathèque, réglages (menu, SEO, domaine), annuler / rétablir (Ctrl+Z / Ctrl+Maj+Z), enregistrement automatique + Ctrl+S, détection des conflits entre deux onglets.
- **Données dynamiques** : tout champ vide reprend la donnée de l'événement (nom, accroche, description, logo, bannière, candidats, catégories, classement, billets, contacts, médias). Rien n'est saisi deux fois.
- **Qualité** : rendu côté serveur, métadonnées SEO, URL canonique, données structurées schema.org/Event, aperçus de partage, navigation au clavier, lien d'évitement, animations coupées si l'appareil le demande.
- **Adresses** : `slug.votally.com` (existant), anciennes adresses `/candidats`, `/classement`, `/reglement`, `/a-propos` conservées ; domaine personnalisé vérifié par un enregistrement TXT `_votally.<domaine>`, servi par le middleware.

## Règles
- Publication du site ≠ ouverture des votes. Brouillon : propriétaire et gestionnaires ; publication et domaine : propriétaire.
- Un événement sans design publié garde **exactement** sa page actuelle. « Dépublier » y revient (brouillon conservé).
- Aucun style libre : l'API valide chaque valeur (couleurs hexadécimales, listes fermées, liens http(s)/mailto/tel/ancres, images existantes).

## Reste à faire
- Infrastructure des domaines personnalisés : certificats TLS automatiques et cible `sites.votally.com` (le code applicatif est prêt).
- Galerie par participant (la colonne `event_media.participant_id` existe, pas encore d'écran).
- Programme comme module de données (`event_schedule_items`) : pour l'instant les moments du programme sont saisis dans la section.
- Page profil candidat (`/c/<n>`) : garde le style historique.
- Libellés selon le type d'événement (`event_types`, prévu en phase types/modules).
- Glisser-déposer au doigt sur tablette (les flèches ↑ ↓ fonctionnent partout).

## Les quatre thèmes principaux (migration 043)

Seuls **Signature** (par défaut), **Spotlight**, **Horizon** et **Glamour** (cadres en forme de porte) sont proposés. Les 18 thématiques d'avant restent dans le code (`web/lib/site/thematiques.ts`) : un site qui en utilise une garde son apparence. Le code en base de Spotlight est `cinematic`, car `spotlight` désignait déjà une ancienne structure.

| Élément | Où |
|---|---|
| Réglages d'un thème (couleurs, polices, dispositions, palettes) | `web/lib/site/themes/<theme>.ts` |
| Liste et ordre des thèmes proposés | `web/lib/site/themes/registry.ts` |
| Mise en page propre au thème | `web/styles/site/<theme>.css` |
| Fenêtres de vote et de paiement aux couleurs du thème | `web/styles/site/sheets.css` |
| Couleurs des billets et des reçus | `api/src/ticketing/look.ts` |

**Changer de thème ne perd rien** : textes, images, sections et votes ne dépendent pas du thème. L'apparence du thème quitté est gardée dans `settings.looks` et revient si on le reprend.

**Un thème ne calcule rien** : il affiche les prix, les votes et les classements reçus de l'API. Aucune règle de vote ou de paiement dans ces fichiers.

### Ajouter un thème
1. Créer `web/lib/site/themes/<theme>.ts` sur le modèle d'un thème existant, et l'ajouter à `registry.ts`.
2. Créer sa feuille `web/styles/site/<theme>.css` et l'importer à côté des autres.
3. Ajouter son code au schéma de l'API (`api/src/website/schema.ts`), à `api/src/ticketing/look.ts` et à une nouvelle migration qui l'insère dans `website_themes` (avec son retour arrière, ajouté à la CI).
4. Lancer `web/test/themes.test.ts`, `web/test/ticket-look.test.ts` et `node scripts/e2e/refonte-ux.mjs captures/`.

## Règles vérifiées sur tous les designs (31/12/2026)

- **Boutons selon l'état** : « Voter » seulement quand les votes sont ouverts ; une fois clos, « Résultats » mène au classement s'il est public ; aucun bouton d'achat si la vente est fermée ou l'événement annulé (`ctaTarget` et `canBuyTickets` dans `SiteRenderer.tsx`).
- **Sans vote**, le classement affiche un message, jamais un podium où tout le monde serait premier.
- **Vocabulaire** : `web/lib/site/words.ts` accorde titres, onglets et compteurs avec le type d'événement (candidates, équipes, œuvres…), comme le menu.
- **Couleurs** : `lookVars` fonce ou éclaircit liens et petits textes jusqu'à 4,5:1, quelle que soit la couleur choisie (`web/test/mini-site-lisible.test.tsx`, 22 designs).
- `/candidats` montre toujours tous les participants, même si l'accueil a une section par catégorie.
