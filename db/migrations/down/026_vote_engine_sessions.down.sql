-- Retour arrière de 026 : rétablit les fonctions d'origine (texte repris de 004 et 008) et retire la
-- synchronisation concours <-> sessions. Les tables de 025 restent en place.
-- Refusé si une session secondaire ou une session pilotée à la main existe : les fonctions d'origine ne lisent
-- que les règles du concours, ces sessions ne seraient plus respectées.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM voting_sessions WHERE NOT is_primary) THEN
    RAISE EXCEPTION 'Retour arrière 026 refusé : des sessions de vote secondaires existent';
  END IF;
  IF EXISTS (SELECT 1 FROM voting_sessions WHERE NOT follows_event_status
               OR max_votes_per_order IS NOT NULL OR max_votes_per_voter IS NOT NULL OR category_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Retour arrière 026 refusé : des sessions utilisent des règles inconnues de l''ancien moteur';
  END IF;
END $$;

DROP TRIGGER trg_contests_sync_voting ON contests;
DROP FUNCTION contests_sync_voting();
DROP TRIGGER trg_voting_sessions_sync_contest ON voting_sessions;
DROP FUNCTION voting_sessions_sync_contest();
DROP TRIGGER trg_vote_packs_session ON vote_packs;
DROP FUNCTION vote_packs_default_session();
DROP TRIGGER trg_vote_order_choices_check ON vote_order_choices;
DROP FUNCTION vote_order_choices_check();
DROP TRIGGER trg_votes_session_counts ON votes;
DROP FUNCTION votes_maintain_session_counts();
DROP FUNCTION apply_session_vote_delta(uuid, uuid, uuid, text, bigint);
DROP FUNCTION reconcile_session_vote_counts(uuid);
DROP VIEW voting_counts_integrity;

CREATE OR REPLACE FUNCTION contests_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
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

  -- REQ-CONTEST-011 : après le lancement, on ne change plus le prix, le type de vote, le slug ni le propriétaire
  IF OLD.status <> 'draft' AND (
       NEW.vote_type      IS DISTINCT FROM OLD.vote_type
    OR NEW.vote_price_xaf IS DISTINCT FROM OLD.vote_price_xaf
    OR NEW.slug           IS DISTINCT FROM OLD.slug
    OR NEW.owner_id       IS DISTINCT FROM OLD.owner_id
    OR NEW.max_choices_per_vote IS DISTINCT FROM OLD.max_choices_per_vote) THEN
    RAISE EXCEPTION 'Prix, type de vote, nombre de choix, slug et propriétaire sont verrouillés après le lancement'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION vote_orders_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  c        contests%ROWTYPE;
  p        vote_packs%ROWTYPE;
  v_used   bigint;
BEGIN
  SELECT * INTO c FROM contests WHERE id = NEW.contest_id;

  IF c.status <> 'active'
     OR (c.starts_at IS NOT NULL AND now() < c.starts_at)
     OR (c.ends_at   IS NOT NULL AND now() > c.ends_at) THEN
    RAISE EXCEPTION 'Le concours n''accepte pas de votes actuellement' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.kind = 'free' THEN
    IF c.vote_type NOT IN ('free','mixed') THEN
      RAISE EXCEPTION 'Ce concours n''accepte pas de votes gratuits' USING ERRCODE = 'check_violation';
    END IF;
    -- Sérialise les demandes simultanées du même numéro, puis applique le quota par période
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.contest_id::text || encode(NEW.voter_phone_hash, 'hex'), 0));
    SELECT COALESCE(sum(votes_count), 0) INTO v_used
      FROM vote_orders
     WHERE contest_id = NEW.contest_id AND kind = 'free'
       AND voter_phone_hash = NEW.voter_phone_hash
       AND status IN ('pending','confirmed')
       AND created_at > now() - make_interval(hours => c.free_vote_period_hours);
    IF v_used + NEW.votes_count > c.free_votes_per_period THEN
      RAISE EXCEPTION 'Quota de votes gratuits atteint pour ce numéro' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF c.vote_type NOT IN ('paid','mixed') THEN
      RAISE EXCEPTION 'Ce concours n''accepte pas de votes payants' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.unit_price_xaf <> c.vote_price_xaf THEN
      RAISE EXCEPTION 'Prix unitaire (%) différent du prix du concours (%)', NEW.unit_price_xaf, c.vote_price_xaf
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.pack_id IS NULL THEN
      IF NEW.subtotal_xaf <> NEW.votes_count * c.vote_price_xaf THEN
        RAISE EXCEPTION 'Sous-total incohérent avec le nombre de votes' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      SELECT * INTO p FROM vote_packs WHERE id = NEW.pack_id AND contest_id = NEW.contest_id AND is_active;
      IF NOT FOUND OR p.votes_count <> NEW.votes_count OR p.price_xaf <> NEW.subtotal_xaf THEN
        RAISE EXCEPTION 'Pack de votes invalide ou incohérent' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  IF NEW.status = 'confirmed' AND NEW.confirmed_at IS NULL THEN NEW.confirmed_at := now(); END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION vote_orders_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.contest_id <> OLD.contest_id OR NEW.kind <> OLD.kind OR NEW.votes_count <> OLD.votes_count
     OR NEW.subtotal_xaf <> OLD.subtotal_xaf OR NEW.fee_xaf <> OLD.fee_xaf OR NEW.total_xaf <> OLD.total_xaf
     OR NEW.commission_xaf <> OLD.commission_xaf OR NEW.commission_rate_bps <> OLD.commission_rate_bps
     OR NEW.creator_net_xaf <> OLD.creator_net_xaf OR NEW.unit_price_xaf <> OLD.unit_price_xaf
     OR NEW.pack_id IS DISTINCT FROM OLD.pack_id
     OR NEW.voter_phone_hash IS DISTINCT FROM OLD.voter_phone_hash THEN
    RAISE EXCEPTION 'Les montants et le contexte d''une commande ne sont pas modifiables' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (
         ('pending','confirmed'), ('pending','failed'), ('pending','expired'), ('pending','cancelled'),
         ('expired','confirmed'),      -- paiement confirmé tardivement par l'agrégateur (argent déjà débité)
         ('confirmed','refunded')) THEN
      RAISE EXCEPTION 'Transition de commande interdite : % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'confirmed' THEN NEW.confirmed_at := now(); END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION materialize_votes(p_order uuid) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  INSERT INTO votes (order_id, contest_id, candidate_id, quantity)
  SELECT order_id, contest_id, candidate_id, quantity FROM vote_order_choices WHERE order_id = p_order
  ON CONFLICT (order_id, candidate_id) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION votes_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c contests%ROWTYPE; o_status text; grace bigint := COALESCE(setting_int('paid_grace_minutes'), 15);
BEGIN
  SELECT status INTO o_status FROM vote_orders WHERE id = NEW.order_id;
  IF o_status IS DISTINCT FROM 'confirmed' THEN
    RAISE EXCEPTION 'Aucun vote sans commande confirmée (statut : %)', COALESCE(o_status, 'inconnu') USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM candidates WHERE id = NEW.candidate_id AND is_active) THEN
    RAISE EXCEPTION 'Candidat inactif' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO c FROM contests WHERE id = NEW.contest_id;
  IF NOT (c.status IN ('active','paused')
          OR (c.status = 'closed' AND now() <= c.closed_at + make_interval(mins => grace::int))) THEN
    RAISE EXCEPTION 'Concours fermé : vote refusé' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION votes_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_id <> OLD.order_id OR NEW.contest_id <> OLD.contest_id
     OR NEW.candidate_id <> OLD.candidate_id OR NEW.quantity <> OLD.quantity THEN
    RAISE EXCEPTION 'Un vote n''est pas modifiable ; invalider puis recréer si nécessaire' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION check_order_votes_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_order_id uuid;
  o vote_orders%ROWTYPE; v_sum bigint; v_cands bigint; v_max smallint;
BEGIN
  IF TG_TABLE_NAME = 'votes' THEN v_order_id := NEW.order_id; ELSE v_order_id := NEW.id; END IF;
  SELECT * INTO o FROM vote_orders WHERE id = v_order_id;
  IF o.status NOT IN ('confirmed','refunded') THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(quantity),0), count(*) INTO v_sum, v_cands FROM votes WHERE order_id = o.id;
  SELECT max_choices_per_vote INTO v_max FROM contests WHERE id = o.contest_id;
  IF v_sum <> o.votes_count THEN
    RAISE EXCEPTION 'Commande % : % votes répartis pour % achetés', o.reference, v_sum, o.votes_count
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF v_cands > v_max THEN
    RAISE EXCEPTION 'Commande % : % candidats choisis (maximum %)', o.reference, v_cands, v_max
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END $$;
