-- Annule 033 : refuse de s'exécuter si des réglages de billets ont déjà été saisis (aucune perte silencieuse).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM contests WHERE ticket_settings <> '{}'::jsonb) THEN
    RAISE EXCEPTION 'Des réglages de billets existent : annulation refusée pour ne pas les perdre';
  END IF;
END $$;
ALTER TABLE contests DROP COLUMN ticket_settings;
