-- Votes gratuits (accord de Dorcas, 20/12/2026) :
--  1. Événement à au moins deux catégories (awards, Miss / Mister…) : le quota de votes gratuits par numéro et par
--     période est compté PAR CATÉGORIE. Avec « 1 vote gratuit par jour », on peut voter une fois par jour dans
--     chaque catégorie. Avec 0 ou 1 catégorie, rien ne change (quota sur toute la session).
--  2. Option « Illimité » : free_votes_per_period NULL. Réservée aux votes 100 % gratuits (jamais en vote mixte,
--     où elle rendrait le vote payant inutile) : contrainte sur les concours et sur les sessions.
-- Aucune donnée existante n'est modifiée.

ALTER TABLE contests        ALTER COLUMN free_votes_per_period DROP NOT NULL;
ALTER TABLE voting_sessions ALTER COLUMN free_votes_per_period DROP NOT NULL;
ALTER TABLE contests        ADD CONSTRAINT contests_free_unlimited_only_free        CHECK (free_votes_per_period IS NOT NULL OR vote_type = 'free');
ALTER TABLE voting_sessions ADD CONSTRAINT voting_sessions_free_unlimited_only_free CHECK (free_votes_per_period IS NOT NULL OR vote_type = 'free');

-- Même règle que l'affichage des classements (web/lib/ranking.ts) : au moins deux catégories avec des éléments actifs.
CREATE FUNCTION votes_quota_by_category(p_session uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT count(DISTINCT cd.category_id) >= 2
    FROM voting_sessions s
    JOIN candidates cd ON cd.contest_id = s.contest_id AND cd.is_active AND cd.category_id IS NOT NULL
                      AND (s.category_id IS NULL OR cd.category_id = s.category_id)
   WHERE s.id = p_session
$$;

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
    -- Quota NULL : votes gratuits illimités (concours 100 % gratuit uniquement, voir la contrainte).
    -- Événement à plusieurs catégories : le quota est compté par catégorie, sur les choix (vote_order_choices_check).
    IF s.free_votes_per_period IS NOT NULL AND NOT votes_quota_by_category(s.id) THEN
      SELECT COALESCE(sum(votes_count), 0) INTO v_used
        FROM vote_orders
       WHERE voting_session_id = s.id AND kind = 'free'
         AND voter_phone_hash = NEW.voter_phone_hash
         AND status IN ('pending','confirmed')
         AND created_at > now() - make_interval(hours => s.free_vote_period_hours);
      IF v_used + NEW.votes_count > s.free_votes_per_period THEN
        RAISE EXCEPTION 'Quota de votes gratuits atteint pour ce numéro' USING ERRCODE = 'check_violation';
      END IF;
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

CREATE OR REPLACE FUNCTION vote_order_choices_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o vote_orders%ROWTYPE; s voting_sessions%ROWTYPE; v_cand_cat uuid; v_used bigint;
BEGIN
  SELECT * INTO o FROM vote_orders WHERE id = NEW.order_id;
  SELECT * INTO s FROM voting_sessions WHERE id = o.voting_session_id;
  IF NOT EXISTS (SELECT 1 FROM candidates
                  WHERE id = NEW.candidate_id AND contest_id = NEW.contest_id AND is_active
                    AND (s.category_id IS NULL OR category_id = s.category_id)) THEN
    RAISE EXCEPTION 'Élément non éligible au vote dans cette session' USING ERRCODE = 'check_violation';
  END IF;

  -- Quota de votes gratuits PAR CATÉGORIE (awards, Miss / Mister…) : voter dans une catégorie ne consomme pas
  -- le quota des autres. Même numéro, même session, même période ; commande en cours comprise (même transaction,
  -- déjà sérialisée par le verrou pris à l'insertion de la commande).
  IF o.kind = 'free' AND s.free_votes_per_period IS NOT NULL AND o.voter_phone_hash IS NOT NULL
     AND votes_quota_by_category(s.id) THEN
    SELECT category_id INTO v_cand_cat FROM candidates WHERE id = NEW.candidate_id;
    SELECT COALESCE(sum(ch.quantity), 0) INTO v_used
      FROM vote_order_choices ch
      JOIN vote_orders vo ON vo.id = ch.order_id
      JOIN candidates cd ON cd.id = ch.candidate_id
     WHERE vo.voting_session_id = s.id AND vo.kind = 'free'
       AND vo.voter_phone_hash = o.voter_phone_hash
       AND vo.status IN ('pending','confirmed')
       AND vo.created_at > now() - make_interval(hours => s.free_vote_period_hours)
       AND cd.category_id IS NOT DISTINCT FROM v_cand_cat;
    IF v_used + NEW.quantity > s.free_votes_per_period THEN
      RAISE EXCEPTION 'Quota de votes gratuits atteint pour ce numéro dans cette catégorie' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
