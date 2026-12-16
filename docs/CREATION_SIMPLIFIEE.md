# Création simplifiée des événements de vote (16/12/2026)

Objectif : un organisateur publie son événement de vote en trois écrans courts, avec une création qui
s'adapte au type d'événement. Inspiration : la rapidité de VOTAR (vote-for.me), sans reprendre son apparence
ni ses textes, et en gardant ce que VOTALLY a en plus (billetterie, vote gratuit, découverte, mini-site, thèmes).

## Parcours organisateur (`/espace/nouveau`)
1. **Type** : format (avec vote / billetterie seule) puis type d'événement (inchangé).
2. **L'essentiel** : nom, affiche, dates du vote, lieu, présentation courte. Le brouillon est enregistré ici.
3. **Catégories et candidats** : catégories proposées par le type (à cocher, renommer, compléter) ;
   concours de beauté : *Miss seulement*, *Mister seulement* ou *Miss et Mister* ; une ligne par candidat
   (nom, photo, catégorie, détails propres au type) ou collage d'une liste.
4. **Votes et publication** : payant / gratuit / mixte, prix en un clic (100, 200, 500, 1 000 FCFA ou autre),
   « Je vends aussi des billets » (ouvre ensuite la rubrique Billetterie), règlement pré-rempli et modifiable,
   options avancées repliées (résultats, accès privé, découverte, choix par vote, couleur), puis **Publier**.

La billetterie seule garde son propre parcours (`TicketingEventForm`, `TicketOffersStep`).

## Données (migration 036, ajout seulement)
`event_types.setup` (jsonb) décrit l'assistant de chaque type : `layout`, `audiences` (beauté), `categories`,
`fields` (fiche candidat), `rules` (modèle, `{nom}` remplacé), `resultsDisplay`, `voteType`.
Les saisies vont dans les colonnes existantes : `event_categories`, `candidates.profile`, `contests.rules`,
`contests.site_content.audience` (`miss` | `mister` | `both`). Retour arrière : `node scripts/migrate.js down 036`.

Le vocabulaire public suit le choix Miss / Mister (`Candidates`, `Candidats`, `Candidat(e)s`) dans la page
publique, le tableau de bord et la découverte.

**Correction** : `PATCH /contests/:id` remettait `site_content` à `{}` quand le champ n'était pas envoyé
(lieu, contacts et réseaux effacés en changeant le prix, par exemple). Le contenu public est désormais fusionné.

## Page publique (sans mini-site)
- Bloc « Comment voter » en 3 étapes, avec le prix réel.
- Onglets par catégorie (participants et classement), classement par catégorie (`byCategory` de l'API).
- Présentation selon le type (`layout`) : portraits 3:4 (beauté), un bloc par catégorie (awards), lien
  « Écouter » / « Voir la vidéo » (musique, talents), liste sobre (élections, associations).
- Fiche candidat : catégorie, détails du type, lien média, **affiche avec QR code** (PNG 1080 × 1920, statut
  WhatsApp), générée dans le navigateur. Aussi disponible dans la rubrique Participants de l'espace.

## Accueil VOTALLY
Apparition au défilement, compteurs animés, mini-classement de l'illustration qui évolue, pastilles de types
cliquables (filtre `/evenements?type=`), survols. Tout est coupé si le visiteur demande moins d'animations.

## Tests
- API : `api/test/event-type-setup.test.ts`.
- Web : `web/test/setup.test.ts`, `web/test/creator.test.tsx`.
- Navigateur : `node scripts/e2e/creation-vote.mjs [captures] [images]` (26 vérifications).
