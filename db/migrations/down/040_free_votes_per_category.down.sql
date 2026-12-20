-- Retour arrière de 040 : quota de votes gratuits de nouveau commun à toute la session, plus d'option « Illimité ».
-- Les concours et sessions réglés sur « Illimité » reprennent le maximum de la plateforme (100 par défaut) :
-- c'est la valeur la plus proche, aucun vote enregistré n'est touché.
CREATE OR REPLACE FUNCTION vote_order_choices_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_cat uuid;
BEGIN
  SELECT s.category_id INTO v_cat
    FROM vote_orders o JOIN voting_sessions s ON s.id = o.voting_session_id WHERE o.id = NEW.order_id;
  IF NOT EXISTS (SELECT 1 FROM candidates
                  WHERE id = NEW.candidate_id AND contest_id = NEW.contest_id AND is_active
                    AND (v_cat IS NULL OR category_id = v_cat)) THEN
    RAISE EXCEPTION 'Élément non éligible au vote dans cette session' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION vote_orders_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  c        contests%ROWTYPE;
  s        voting_sessions%ROWTYPE;
  p        vote_packs%ROWTYPE;
  v_used   bigint;
  v_cap    bigint := setting_int('max_votes_per_order');
BEGIN
  SELECT * INTO c FROM contests WHERE id = NEW.contest_id;
  IF NEW.voting_session_id IS NULL THEN
    SELECT id INTO NEW.voting_session_id FROM voting_sessions WHERE contest_id = NEW.contest_id AND is_primary;
  END IF;
  SELECT * INTO s FROM voting_sessions WHERE id = NEW.voting_session_id AND contest_id = NEW.contest_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session de vote introuvable pour ce concours' USING ERRCODE = 'check_violation';
  END IF;

  IF c.status <> 'active' OR s.status <> 'open'
     OR (s.starts_at IS NOT NULL AND now() < s.starts_at)
     OR (s.ends_at   IS NOT NULL AND now() > s.ends_at) THEN
    RAISE EXCEPTION 'Le concours n''accepte pas de votes actuellement' USING ERRCODE = 'check_violation';
  END IF;

  IF (v_cap IS NOT NULL AND NEW.votes_count > v_cap)
     OR (s.max_votes_per_order IS NOT NULL AND NEW.votes_count > s.max_votes_per_order) THEN
    RAISE EXCEPTION 'Nombre de votes par commande dépassé (maximum %)', LEAST(COALESCE(s.max_votes_per_order, v_cap), COALESCE(v_cap, s.max_votes_per_order))
      USING ERRCODE = 'check_violation';
  END IF;

  -- Sérialise les demandes simultanées du même numéro sur la session (quota gratuit, plafond par votant)
  IF NEW.voter_phone_hash IS NOT NULL AND (NEW.kind = 'free' OR s.max_votes_per_voter IS NOT NULL) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(s.id::text || encode(NEW.voter_phone_hash, 'hex'), 0));
  END IF;

  IF NEW.kind = 'free' THEN
    IF s.vote_type NOT IN ('free','mixed') THEN
      RAISE EXCEPTION 'Ce concours n''accepte pas de votes gratuits' USING ERRCODE = 'check_violation';
    END IF;
    SELECT COALESCE(sum(votes_count), 0) INTO v_used
      FROM vote_orders
     WHERE voting_session_id = s.id AND kind = 'free'
       AND voter_phone_hash = NEW.voter_phone_hash
       AND status IN ('pending','confirmed')
       AND created_at > now() - make_interval(hours => s.free_vote_period_hours);
    IF v_used + NEW.votes_count > s.free_votes_per_period THEN
      RAISE EXCEPTION 'Quota de votes gratuits atteint pour ce numéro' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF s.vote_type NOT IN ('paid','mixed') THEN
      RAISE EXCEPTION 'Ce concours n''accepte pas de votes payants' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.unit_price_xaf <> s.vote_price_xaf THEN
      RAISE EXCEPTION 'Prix unitaire (%) différent du prix de la session de vote (%)', NEW.unit_price_xaf, s.vote_price_xaf
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.pack_id IS NULL THEN
      IF NEW.subtotal_xaf <> NEW.votes_count * s.vote_price_xaf THEN
        RAISE EXCEPTION 'Sous-total incohérent avec le nombre de votes' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      SELECT * INTO p FROM vote_packs
       WHERE id = NEW.pack_id AND contest_id = NEW.contest_id AND voting_session_id = s.id AND is_active;
      IF NOT FOUND OR p.votes_count <> NEW.votes_count OR p.price_xaf <> NEW.subtotal_xaf THEN
        RAISE EXCEPTION 'Pack de votes invalide ou incohérent' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  IF s.max_votes_per_voter IS NOT NULL AND NEW.voter_phone_hash IS NOT NULL THEN
    SELECT COALESCE(sum(votes_count), 0) INTO v_used
      FROM vote_orders
     WHERE voting_session_id = s.id AND voter_phone_hash = NEW.voter_phone_hash
       AND status IN ('pending','confirmed');
    IF v_used + NEW.votes_count > s.max_votes_per_voter THEN
      RAISE EXCEPTION 'Nombre maximum de votes atteint pour ce numéro (% sur cette session)', s.max_votes_per_voter
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.status = 'confirmed' AND NEW.confirmed_at IS NULL THEN NEW.confirmed_at := now(); END IF;
  RETURN NEW;
END $$;

DROP FUNCTION IF EXISTS votes_quota_by_category(uuid);

UPDATE contests        SET free_votes_per_period = COALESCE(setting_int('max_free_votes_per_period'), 100) WHERE free_votes_per_period IS NULL;
UPDATE voting_sessions SET free_votes_per_period = COALESCE(setting_int('max_free_votes_per_period'), 100) WHERE free_votes_per_period IS NULL;
ALTER TABLE contests        DROP CONSTRAINT IF EXISTS contests_free_unlimited_only_free;
ALTER TABLE voting_sessions DROP CONSTRAINT IF EXISTS voting_sessions_free_unlimited_only_free;
ALTER TABLE contests        ALTER COLUMN free_votes_per_period SET NOT NULL;
ALTER TABLE voting_sessions ALTER COLUMN free_votes_per_period SET NOT NULL;
