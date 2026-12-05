-- Retour arrière de 031 (le choix des organisateurs est perdu ; aucune autre donnée touchée).
DROP INDEX IF EXISTS idx_contests_discovery;
ALTER TABLE contests DROP COLUMN IF EXISTS listed_in_discovery;
DELETE FROM reserved_slugs WHERE slug IN ('evenements','categories','presentation','organisateurs','decouvrir');
