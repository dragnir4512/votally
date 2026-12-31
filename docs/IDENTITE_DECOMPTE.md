# Identité « Décompte » (plateforme VOTALLY)

Elle habille tout ce qui n'est pas un mini-site : accueil, découverte, connexion, espace organisateur, administration, e-mails, page hors connexion. Les mini-sites suivent leur propre thème (`docs/MINI_SITES.md`).

- **Trait de comptage** (`web/components/ui/Tally.tsx`) : 1 trait = 5 % des voix. Le pourcentage est toujours écrit à côté.
- **Bulletins** : cartes en papier de couleur avec une encoche. La couleur dépend du type d'événement (`paperOf` dans `web/lib/events-ui.ts`).
- **Polices** : Archivo étroit pour les titres, Public Sans pour le texte, hébergées dans `web/public/fonts`.
- **Couleurs** : rouge `#D71920`, encre `#15151A`, papiers `--paper-*` (`web/app/ui.css`).
- **Règles** : angles de 4, 6 ou 8 px, pas d'ombre, pas de dégradé, pas de texte en majuscules espacées.

La feuille principale est `web/styles/platform/decompte.css`. Les classes `.vs-*` et `.th-*` appartiennent aux mini-sites : ne pas les modifier ici.
