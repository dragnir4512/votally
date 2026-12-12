-- Annule 035. Refuse de s'exécuter si des événements « billetterie seule » ou des types ajoutés ici sont utilisés
-- (aucune perte silencieuse : il faudrait sinon effacer ou transformer ces événements).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM contests WHERE event_mode <> 'voting') THEN
    RAISE EXCEPTION 'Des événements « billetterie seule » existent : annulation refusée pour ne pas les perdre';
  END IF;
  IF EXISTS (SELECT 1 FROM contests WHERE event_type IN ('show','conference')) THEN
    RAISE EXCEPTION 'Des événements utilisent les types « show » ou « conference » : annulation refusée';
  END IF;
END $$;

DROP TRIGGER trg_voting_sessions_a_ticketing_only ON voting_sessions;
DROP FUNCTION voting_sessions_ticketing_only();
DROP TRIGGER trg_vote_orders_ticketing_only ON vote_orders;
DROP TRIGGER trg_vote_packs_ticketing_only ON vote_packs;
DROP TRIGGER trg_event_categories_ticketing_only ON event_categories;
DROP TRIGGER trg_candidates_ticketing_only ON candidates;
DROP FUNCTION block_voting_for_ticketing_only();
DROP FUNCTION contest_is_ticketing_only(uuid);

-- Conditions de publication de 026, inchangées.
CREATE OR REPLACE FUNCTION contests_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_from_session boolean := COALESCE(current_setting('votally.vote_sync', true), '') = 'session';
BEGIN
  IF NEW.status <> OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (
         ('draft','active'), ('draft','archived'),
         ('active','paused'), ('active','closed'),
         ('paused','active'), ('paused','closed'),
         ('closed','archived')) THEN
      RAISE EXCEPTION 'Transition interdite : % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'draft' AND NEW.status = 'active' THEN
      IF NEW.rules IS NULL OR btrim(NEW.rules) = '' THEN
        RAISE EXCEPTION 'Le règlement du concours est obligatoire avant activation' USING ERRCODE = 'check_violation';
      END IF;
      IF (SELECT count(*) FROM candidates WHERE contest_id = NEW.id AND is_active) < 2 THEN
        RAISE EXCEPTION 'Au moins 2 candidats actifs sont requis avant activation' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.ends_at IS NOT NULL AND NEW.ends_at <= now() THEN
        RAISE EXCEPTION 'La date de fin est déjà passée' USING ERRCODE = 'check_violation';
      END IF;
      NEW.activated_at := now();
    END IF;

    IF NEW.status = 'closed' THEN NEW.closed_at := now(); END IF;
  END IF;

  IF OLD.status <> 'draft' AND (
       NEW.slug     IS DISTINCT FROM OLD.slug
    OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
    OR (NOT v_from_session AND (
          NEW.vote_type            IS DISTINCT FROM OLD.vote_type
       OR NEW.vote_price_xaf       IS DISTINCT FROM OLD.vote_price_xaf
       OR NEW.max_choices_per_vote IS DISTINCT FROM OLD.max_choices_per_vote))) THEN
    RAISE EXCEPTION 'Prix, type de vote, nombre de choix, slug et propriétaire sont verrouillés après le lancement'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER trg_contests_event_mode ON contests;
DROP FUNCTION contests_event_mode_guard();
DROP FUNCTION event_type_has_ticketing(text);

-- Les types sont protégés contre la suppression (029) : la protection est suspendue le temps de retirer
-- les deux types ajoutés ici, inutilisés (vérifié plus haut).
ALTER TABLE event_types DISABLE TRIGGER trg_event_types_no_delete;
DELETE FROM event_types WHERE code IN ('show','conference');
ALTER TABLE event_types ENABLE TRIGGER trg_event_types_no_delete;

DROP INDEX idx_contests_event_mode;
ALTER TABLE contests DROP COLUMN event_mode;
