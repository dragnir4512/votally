-- Annule 036 : retire la description de l'assistant de création. Aucune donnée d'événement n'y est stockée
-- (catégories, profils et règlements restent dans leurs colonnes d'origine).
ALTER TABLE event_types DROP COLUMN setup;
