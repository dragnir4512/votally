# Application installable (PWA)

VOTALLY reste le même site, avec les mêmes adresses. Il peut en plus être installé sur l'écran d'accueil d'un téléphone ou d'un ordinateur, sans Play Store ni App Store.

## Règle à ne pas casser

**Seule la page « hors connexion » (`web/public/offline.html`) est gardée sur le téléphone.** Votes, classements, paiements, billets, espace organisateur et réponses de `/api` viennent toujours du réseau. Ne jamais ajouter de cache de pages ou d'API dans `web/public/sw.js`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `web/app/manifest.ts` | Nom, icônes, couleurs et raccourcis de l'application |
| `web/public/sw.js` | Affiche la page hors connexion quand une page ne peut pas être chargée |
| `web/public/offline.html` | Page hors connexion, autonome. Après modification, augmenter `OFFLINE_CACHE` dans `sw.js` |
| `web/components/pwa/` | Bouton « Installer l'application » et bandeau « Vous êtes hors connexion » |
| `web/public/icons/` | Icônes, régénérées par `node scripts/pwa-icons.mjs` si `icon.svg` change |

## Installation

- **Android, ordinateur (Chrome, Edge) :** bouton « Installer l'application » dans le menu mobile, le pied de page et l'espace organisateur.
- **iPhone, iPad :** Safari, « Partager », puis « Sur l'écran d'accueil ». Le même bouton affiche ces étapes.
- Le bouton est absent si l'application est déjà installée ou si le navigateur ne permet pas l'installation.

## Conditions et limites

- HTTPS obligatoire en ligne. `http://localhost:3001` fonctionne aussi ; `http://192.168.x.x` depuis un téléphone, non.
- Un mini-site ouvert sur son sous-domaine ou son propre domaine n'est pas l'application VOTALLY : ni bouton, ni page hors connexion.
- Le contrôle des billets à l'entrée, le vote et l'achat demandent Internet.

## Tests

`web/test/pwa.test.tsx`, puis dans un vrai navigateur (API et site lancés) : `node scripts/e2e/pwa.mjs captures/`.
