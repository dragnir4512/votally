-- Retour arrière de 024. Refuse s'il existe des données que l'ancien schéma ne sait pas représenter.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM event_categories) THEN
    RAISE EXCEPTION 'Retour arrière 024 refusé : des catégories existent (elles seraient perdues)';
  END IF;
  IF EXISTS (SELECT 1 FROM candidates WHERE kind <> 'candidate' OR kind_label IS NOT NULL OR profile <> '{}'::jsonb) THEN
    RAISE EXCEPTION 'Retour arrière 024 refusé : des éléments votables ont un type ou un profil propre (ils seraient perdus)';
  END IF;
END $$;

ALTER TABLE candidates
  DROP CONSTRAINT candidates_category_same_contest,
  DROP COLUMN profile,
  DROP COLUMN category_id,
  DROP COLUMN kind_label,
  DROP COLUMN kind;
DROP TABLE event_categories;
DROP FUNCTION event_categories_guard_delete();
