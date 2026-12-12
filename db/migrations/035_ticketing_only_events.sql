-- 035 — Événements « billetterie seule » (sans vote)
-- Additive uniquement : aucun événement existant ne change de comportement (mode « voting » par défaut).
--   * contests.event_mode : 'voting' (historique : vote + billetterie facultative) ou 'ticketing_only'
--     (vente de billets uniquement). Choisi à la création, jamais modifié ensuite.
--   * deux types d'événements pensés pour la billetterie (spectacle/soirée, conférence/salon) ;
--     un événement « billetterie seule » ne peut prendre qu'un type qui propose la billetterie.
--   * publication d'un événement « billetterie seule » : billetterie ouverte avec au moins une offre active
--     (le règlement et les 2 candidats restent exigés pour les événements avec vote, comme avant).
--   * le module de vote est fermé par la base elle-même (dernier rempart, même si l'API se trompe) :
--     ni candidat, ni catégorie interne, ni pack, ni session supplémentaire, ni ouverture de session,
--     ni commande de vote. La session principale créée automatiquement (026) reste « programmée »
--     et ne suit pas la publication.
-- Retour arrière : db/migrations/down/035_ticketing_only_events.down.sql

-- 1. Mode de l'événement ---------------------------------------------------------------------------
ALTER TABLE contests ADD COLUMN event_mode text NOT NULL DEFAULT 'voting'
  CHECK (event_mode IN ('voting','ticketing_only'));
CREATE INDEX idx_contests_event_mode ON contests (event_mode) WHERE event_mode <> 'voting';

-- 2. Types d'événements dédiés à la billetterie ---------------------------------------------------
INSERT INTO event_types (code, label, description, vocabulary, default_modules, allowed_modules, sort_order) VALUES
  ('show', '{"fr":"Spectacle, concert ou soirée","en":"Show, concert or party"}',
     '{"fr":"Vente de billets pour un spectacle, un concert, une soirée ou un gala."}',
     '{"participant":{"fr":"Artiste","fr_pl":"Artistes"}}', '{ticketing}', '{}', 3),
  ('conference', '{"fr":"Conférence, salon ou formation","en":"Conference, fair or workshop"}',
     '{"fr":"Inscriptions payantes à une conférence, un salon, un séminaire ou une formation."}',
     '{"participant":{"fr":"Intervenant","fr_pl":"Intervenants"}}', '{ticketing}', '{}', 6);

/** Vrai si le type propose la billetterie (incluse ou en option). */
CREATE FUNCTION event_type_has_ticketing(p_code text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM event_types WHERE code = p_code AND 'ticketing' = ANY (default_modules || allowed_modules))
$$;

CREATE FUNCTION contests_event_mode_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.event_mode IS DISTINCT FROM OLD.event_mode THEN
    RAISE EXCEPTION 'Le format de l''événement (avec vote ou billetterie seule) est choisi à la création et ne change plus'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.event_mode = 'ticketing_only' AND (TG_OP = 'INSERT' OR NEW.event_type IS DISTINCT FROM OLD.event_type)
     AND NOT event_type_has_ticketing(NEW.event_type) THEN
    RAISE EXCEPTION 'Ce type d''événement ne propose pas la billetterie : choisis-en un autre pour un événement billetterie seule'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_contests_event_mode BEFORE INSERT OR UPDATE OF event_mode, event_type ON contests
  FOR EACH ROW EXECUTE FUNCTION contests_event_mode_guard();

-- 3. Publication : conditions selon le mode -------------------------------------------------------
-- Identique à 026 pour les événements avec vote ; seule la branche « billetterie seule » est nouvelle.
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
      IF NEW.event_mode = 'ticketing_only' THEN
        IF NOT EXISTS (SELECT 1 FROM ticket_types WHERE contest_id = NEW.id AND is_active) THEN
          RAISE EXCEPTION 'Au moins une offre de billet active est requise avant publication' USING ERRCODE = 'check_violation';
        END IF;
        IF NOT NEW.ticketing_enabled THEN
          RAISE EXCEPTION 'Ouvre la billetterie avant de publier l''événement' USING ERRCODE = 'check_violation';
        END IF;
      ELSE
        IF NEW.rules IS NULL OR btrim(NEW.rules) = '' THEN
          RAISE EXCEPTION 'Le règlement du concours est obligatoire avant activation' USING ERRCODE = 'check_violation';
        END IF;
        IF (SELECT count(*) FROM candidates WHERE contest_id = NEW.id AND is_active) < 2 THEN
          RAISE EXCEPTION 'Au moins 2 candidats actifs sont requis avant activation' USING ERRCODE = 'check_violation';
        END IF;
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

-- 4. Module de vote fermé pour les événements « billetterie seule » --------------------------------
CREATE FUNCTION contest_is_ticketing_only(p_contest uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM contests WHERE id = p_contest AND event_mode = 'ticketing_only')
$$;

CREATE FUNCTION block_voting_for_ticketing_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF contest_is_ticketing_only(NEW.contest_id) THEN
    RAISE EXCEPTION 'Événement en billetterie seule : le vote n''est pas disponible (%)', TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_candidates_ticketing_only BEFORE INSERT ON candidates
  FOR EACH ROW EXECUTE FUNCTION block_voting_for_ticketing_only();
CREATE TRIGGER trg_event_categories_ticketing_only BEFORE INSERT ON event_categories
  FOR EACH ROW EXECUTE FUNCTION block_voting_for_ticketing_only();
CREATE TRIGGER trg_vote_packs_ticketing_only BEFORE INSERT ON vote_packs
  FOR EACH ROW EXECUTE FUNCTION block_voting_for_ticketing_only();
CREATE TRIGGER trg_vote_orders_ticketing_only BEFORE INSERT ON vote_orders
  FOR EACH ROW EXECUTE FUNCTION block_voting_for_ticketing_only();

-- Sessions : la session principale (créée par 026 à l'insertion du concours) ne suit pas la publication ;
-- aucune autre session n'est créée et aucune ne s'ouvre.
CREATE FUNCTION voting_sessions_ticketing_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT contest_is_ticketing_only(NEW.contest_id) THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT NEW.is_primary THEN
      RAISE EXCEPTION 'Événement en billetterie seule : aucune session de vote ne peut être créée' USING ERRCODE = 'check_violation';
    END IF;
    NEW.follows_event_status := false;
    NEW.status := 'scheduled';
    NEW.opened_at := NULL;
  ELSIF NEW.status = 'open' AND OLD.status <> 'open' THEN
    RAISE EXCEPTION 'Événement en billetterie seule : les votes ne peuvent pas être ouverts' USING ERRCODE = 'check_violation';
  ELSIF NEW.follows_event_status AND NOT OLD.follows_event_status THEN
    NEW.follows_event_status := false;
  END IF;
  RETURN NEW;
END $$;
-- Nommé « a_… » pour passer avant les autres déclencheurs de la table (ordre alphabétique) : message explicite.
CREATE TRIGGER trg_voting_sessions_a_ticketing_only BEFORE INSERT OR UPDATE ON voting_sessions
  FOR EACH ROW EXECUTE FUNCTION voting_sessions_ticketing_only();
