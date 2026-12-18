-- Refonte (capture 15) : la section « À propos » (présentation) passe en bas du mini-site, juste avant
-- « Partager », « Contact » et le pied de page. Les nouveaux sites sont déjà créés dans cet ordre (service.ts).
--
-- Reprise des sites existants : seule la section de présentation créée automatiquement (clé « presentation »)
-- et restée à sa place d'origine (dans les 4 premières positions) est déplacée ; un ordre choisi par
-- l'organisateur n'est pas modifié. Brouillon et version publiée sont traités pareil, pour que le public voie
-- le même ordre que l'éditeur. Les positions d'origine sont sauvegardées pour un retour arrière exact.

CREATE TABLE IF NOT EXISTS website_sections_order_039 (
  section_id uuid PRIMARY KEY,
  position   integer NOT NULL
);

WITH moved AS (
  SELECT s.contest_id, s.stage
    FROM website_sections s
   WHERE s.kind = 'about' AND s.key = 'presentation' AND s.position <= 3
     AND EXISTS (SELECT 1 FROM website_sections b WHERE b.contest_id = s.contest_id AND b.stage = s.stage
                    AND b.kind IN ('participants', 'ranking', 'tickets', 'gallery', 'videos', 'categories', 'schedule')
                    AND b.position > s.position)
)
INSERT INTO website_sections_order_039 (section_id, position)
SELECT s.id, s.position FROM website_sections s JOIN moved m USING (contest_id, stage)
ON CONFLICT (section_id) DO NOTHING;

WITH ranked AS (
  SELECT s.id,
         row_number() OVER (PARTITION BY s.contest_id, s.stage ORDER BY
           CASE WHEN s.kind = 'about' AND s.key = 'presentation'
                THEN COALESCE((SELECT min(e.position) FROM website_sections e
                                WHERE e.contest_id = s.contest_id AND e.stage = s.stage AND e.kind IN ('cta', 'contact', 'footer')), 999) - 0.5
                ELSE s.position END, s.position) - 1 AS new_position
    FROM website_sections s
   WHERE s.id IN (SELECT section_id FROM website_sections_order_039)
)
UPDATE website_sections s SET position = r.new_position FROM ranked r WHERE r.id = s.id AND s.position <> r.new_position;
