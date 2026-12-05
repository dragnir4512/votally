-- Phase 7 : découverte publique des événements.
--   * contests.listed_in_discovery : l'organisateur choisit si son événement apparaît dans la page « Découvrir »
--     et les pages de catégories de VOTALLY. Vrai par défaut pour garder la visibilité actuelle des événements publics
--     (leur page est déjà accessible à tous) ; un événement privé, brouillon ou masqué par la modération n'est JAMAIS listé,
--     quelle que soit la valeur (filtré par l'API).
--   * index partiel pour la liste publique.
-- Additive : aucune donnée existante n'est modifiée ni supprimée.
ALTER TABLE contests ADD COLUMN listed_in_discovery boolean NOT NULL DEFAULT true;

CREATE INDEX idx_contests_discovery ON contests (category_code, created_at DESC)
  WHERE status IN ('active','paused','closed') AND visibility = 'public' AND moderation_hidden_at IS NULL AND listed_in_discovery;

-- Nouvelles pages publiques de VOTALLY : ces adresses ne peuvent plus devenir le slug d'un événement.
-- (Un événement existant portant déjà l'un de ces slugs est signalé : sa page serait masquée par la page de la plateforme.)
DO $$
DECLARE s text;
BEGIN
  FOR s IN SELECT slug FROM contests WHERE slug IN ('evenements','categories','presentation','organisateurs','decouvrir') LOOP
    RAISE WARNING 'Slug d''événement en conflit avec une page publique de VOTALLY : %', s;
  END LOOP;
END $$;
INSERT INTO reserved_slugs (slug) VALUES ('evenements'),('categories'),('presentation'),('organisateurs'),('decouvrir')
ON CONFLICT DO NOTHING;
