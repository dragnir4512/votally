-- 026 — Moteur de vote commun : les règles sont lues dans la session de vote (phase 2)
--
-- * Toute commande, tout vote et tout pack est rattaché à une session (la principale par défaut) : le code
--   existant qui ne connaît pas les sessions continue de fonctionner sans changement.
-- * Synchronisation concours <-> session principale :
--     - règles de vote : modifiées d'un côté, recopiées de l'autre (les anciennes colonnes restent justes) ;
--     - statut : une session qui « suit l'événement » s'ouvre à la publication, se met en pause et se ferme
--       avec lui ; une session pilotée à la main ne s'ouvre qu'à la demande de l'organisateur (publication et
--       ouverture des votes séparées). La clôture de l'événement ferme toujours toutes ses sessions.
-- * Contrôles portés par la base (dernier rempart, même si l'API se trompe) : session ouverte et dans ses
--   dates, type de vote et prix de la session, pack de la même session, éléments éligibles (actifs, dans la
--   catégorie de la session), quota gratuit et plafond de votes par numéro sur la session, plafond de votes
--   par commande, nombre de choix. Aucun vote payant sans paiement réussi du bon montant (inchangé, 005).
-- Retour arrière : db/migrations/down/026_vote_engine_sessions.down.sql

-- ---------- Concours -> sessions ----------
CREATE FUNCTION contests_sync_voting() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF COALESCE(current_setting('votally.vote_sync', true), '') = 'session' THEN RETURN NULL; END IF;   -- écho d'une session

  IF TG_OP = 'INSERT' THEN
    INSERT INTO voting_sessions (contest_id, name, is_primary, follows_event_status, status, vote_type, vote_price_xaf,
           max_choices_per_vote, free_votes_per_period, free_vote_period_hours, results_display, starts_at, ends_at, opened_at)
    VALUES (NEW.id, 'Vote principal', true, true,
            CASE NEW.status WHEN 'draft' THEN 'scheduled' WHEN 'active' THEN 'open' WHEN 'paused' THEN 'paused' ELSE 'closed' END,
            NEW.vote_type, NEW.vote_price_xaf, NEW.max_choices_per_vote, NEW.free_votes_per_period,
            NEW.free_vote_period_hours, NEW.results_display, NEW.starts_at, NEW.ends_at,
            CASE WHEN NEW.status <> 'draft' THEN now() END);
    RETURN NULL;
  END IF;

  PERFORM set_config('votally.vote_sync', 'contest', true);
  IF (NEW.vote_type, NEW.vote_price_xaf, NEW.max_choices_per_vote, NEW.free_votes_per_period,
      NEW.free_vote_period_hours, NEW.results_display, NEW.starts_at, NEW.ends_at)
     IS DISTINCT FROM
     (OLD.vote_type, OLD.vote_price_xaf, OLD.max_choices_per_vote, OLD.free_votes_per_period,
      OLD.free_vote_period_hours, OLD.results_display, OLD.starts_at, OLD.ends_at) THEN
    UPDATE voting_sessions
       SET vote_type = NEW.vote_type, vote_price_xaf = NEW.vote_price_xaf,
           max_choices_per_vote = NEW.max_choices_per_vote, free_votes_per_period = NEW.free_votes_per_period,
           free_vote_period_hours = NEW.free_vote_period_hours, results_display = NEW.results_display,
           starts_at = NEW.starts_at, ends_at = NEW.ends_at
     WHERE contest_id = NEW.id AND is_primary;
  END IF;

  IF NEW.status <> OLD.status THEN
    IF NEW.status = 'active' THEN
      UPDATE voting_sessions SET status = 'open'
       WHERE contest_id = NEW.id AND follows_event_status AND status IN ('scheduled','paused');
    ELSIF NEW.status = 'paused' THEN
      UPDATE voting_sessions SET status = 'paused'
       WHERE contest_id = NEW.id AND follows_event_status AND status = 'open';
    ELSIF NEW.status IN ('closed','archived') THEN
      UPDATE voting_sessions SET status = 'closed' WHERE contest_id = NEW.id AND status <> 'closed';
    END IF;
  END IF;
  PERFORM set_config('votally.vote_sync', '', true);
  RETURN NULL;
END $$;
CREATE TRIGGER trg_contests_sync_voting AFTER INSERT OR UPDATE ON contests
  FOR EACH ROW EXECUTE FUNCTION contests_sync_voting();

-- ---------- Session principale -> concours (règles uniquement ; le statut reste indépendant) ----------
CREATE FUNCTION voting_sessions_sync_contest() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF COALESCE(current_setting('votally.vote_sync', true), '') = 'contest' THEN RETURN NULL; END IF;   -- écho du concours
  IF (NEW.vote_type, NEW.vote_price_xaf, NEW.max_choices_per_vote, NEW.free_votes_per_period,
      NEW.free_vote_period_hours, NEW.results_display, NEW.starts_at, NEW.ends_at)
     IS DISTINCT FROM
     (OLD.vote_type, OLD.vote_price_xaf, OLD.max_choices_per_vote, OLD.free_votes_per_period,
      OLD.free_vote_period_hours, OLD.results_display, OLD.starts_at, OLD.ends_at) THEN
    PERFORM set_config('votally.vote_sync', 'session', true);
    UPDATE contests
       SET vote_type = NEW.vote_type, vote_price_xaf = NEW.vote_price_xaf,
           max_choices_per_vote = NEW.max_choices_per_vote, free_votes_per_period = NEW.free_votes_per_period,
           free_vote_period_hours = NEW.free_vote_period_hours, results_display = NEW.results_display,
           starts_at = NEW.starts_at, ends_at = NEW.ends_at
     WHERE id = NEW.contest_id;
    PERFORM set_config('votally.vote_sync', '', true);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_voting_sessions_sync_contest AFTER UPDATE ON voting_sessions
  FOR EACH ROW WHEN (NEW.is_primary) EXECUTE FUNCTION voting_sessions_sync_contest();

-- Verrous du concours : identiques à 008, sauf quand la session principale (non encore ouverte) recopie ses
-- règles. La session applique alors son propre verrou (voting_sessions_guard_update).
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

-- ---------- Packs : rattachés à la session principale par défaut ----------
CREATE FUNCTION vote_packs_default_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.voting_session_id IS NULL THEN
    SELECT id INTO NEW.voting_session_id FROM voting_sessions WHERE contest_id = NEW.contest_id AND is_primary;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.voting_session_id IS DISTINCT FROM OLD.voting_session_id AND OLD.voting_session_id IS NOT NULL THEN
    RAISE EXCEPTION 'Un pack ne change pas de session de vote' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_vote_packs_session BEFORE INSERT OR UPDATE ON vote_packs
  FOR EACH ROW EXECUTE FUNCTION vote_packs_default_session();

-- ---------- Commandes : règles de la session ----------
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

-- Session figée avec le reste du contexte de la commande
CREATE OR REPLACE FUNCTION vote_orders_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.contest_id <> OLD.contest_id OR NEW.kind <> OLD.kind OR NEW.votes_count <> OLD.votes_count
     OR NEW.subtotal_xaf <> OLD.subtotal_xaf OR NEW.fee_xaf <> OLD.fee_xaf OR NEW.total_xaf <> OLD.total_xaf
     OR NEW.commission_xaf <> OLD.commission_xaf OR NEW.commission_rate_bps <> OLD.commission_rate_bps
     OR NEW.creator_net_xaf <> OLD.creator_net_xaf OR NEW.unit_price_xaf <> OLD.unit_price_xaf
     OR NEW.pack_id IS DISTINCT FROM OLD.pack_id
     OR NEW.voter_phone_hash IS DISTINCT FROM OLD.voter_phone_hash
     OR (OLD.voting_session_id IS NOT NULL AND NEW.voting_session_id IS DISTINCT FROM OLD.voting_session_id) THEN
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

-- ---------- Choix : éléments éligibles dans la session ----------
CREATE FUNCTION vote_order_choices_check() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER trg_vote_order_choices_check BEFORE INSERT ON vote_order_choices
  FOR EACH ROW EXECUTE FUNCTION vote_order_choices_check();

-- ---------- Votes ----------
CREATE OR REPLACE FUNCTION materialize_votes(p_order uuid) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  INSERT INTO votes (order_id, contest_id, candidate_id, quantity, voting_session_id)
  SELECT ch.order_id, ch.contest_id, ch.candidate_id, ch.quantity, o.voting_session_id
    FROM vote_order_choices ch JOIN vote_orders o ON o.id = ch.order_id
   WHERE ch.order_id = p_order
  ON CONFLICT (order_id, candidate_id) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Un vote n'est créé que pour une commande confirmée, un élément actif, un événement et une session encore
-- ouverts (ou clos depuis moins de `paid_grace_minutes` : paiement confirmé juste après la clôture).
CREATE OR REPLACE FUNCTION votes_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  c contests%ROWTYPE; s voting_sessions%ROWTYPE; o vote_orders%ROWTYPE;
  grace bigint := COALESCE(setting_int('paid_grace_minutes'), 15); v_closed_at timestamptz;
BEGIN
  SELECT * INTO o FROM vote_orders WHERE id = NEW.order_id;
  IF o.status IS DISTINCT FROM 'confirmed' THEN
    RAISE EXCEPTION 'Aucun vote sans commande confirmée (statut : %)', COALESCE(o.status, 'inconnu') USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM candidates WHERE id = NEW.candidate_id AND is_active) THEN
    RAISE EXCEPTION 'Candidat inactif' USING ERRCODE = 'check_violation';
  END IF;
  NEW.voting_session_id := COALESCE(NEW.voting_session_id, o.voting_session_id);
  IF NEW.voting_session_id IS DISTINCT FROM o.voting_session_id THEN
    RAISE EXCEPTION 'Session du vote différente de celle de la commande' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO c FROM contests WHERE id = NEW.contest_id;
  SELECT * INTO s FROM voting_sessions WHERE id = NEW.voting_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vote sans session de vote' USING ERRCODE = 'check_violation';
  END IF;

  IF NOT (c.status IN ('active','paused') AND s.status IN ('open','paused')) THEN
    v_closed_at := CASE WHEN c.status IN ('closed','archived') THEN c.closed_at ELSE s.closed_at END;
    IF v_closed_at IS NULL OR now() > v_closed_at + make_interval(mins => grace::int) THEN
      RAISE EXCEPTION 'Concours fermé : vote refusé' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION votes_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_id <> OLD.order_id OR NEW.contest_id <> OLD.contest_id
     OR NEW.candidate_id <> OLD.candidate_id OR NEW.quantity <> OLD.quantity
     OR (OLD.voting_session_id IS NOT NULL AND NEW.voting_session_id IS DISTINCT FROM OLD.voting_session_id) THEN
    RAISE EXCEPTION 'Un vote n''est pas modifiable ; invalider puis recréer si nécessaire' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- Somme des votes = votes achetés ; nombre d'éléments choisis <= maximum DE LA SESSION
CREATE OR REPLACE FUNCTION check_order_votes_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_order_id uuid;
  o vote_orders%ROWTYPE; v_sum bigint; v_cands bigint; v_max smallint;
BEGIN
  IF TG_TABLE_NAME = 'votes' THEN v_order_id := NEW.order_id; ELSE v_order_id := NEW.id; END IF;
  SELECT * INTO o FROM vote_orders WHERE id = v_order_id;
  IF o.status NOT IN ('confirmed','refunded') THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(quantity),0), count(*) INTO v_sum, v_cands FROM votes WHERE order_id = o.id;
  SELECT max_choices_per_vote INTO v_max FROM voting_sessions WHERE id = o.voting_session_id;
  IF v_max IS NULL THEN SELECT max_choices_per_vote INTO v_max FROM contests WHERE id = o.contest_id; END IF;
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

-- ---------- Compteurs par session ----------
CREATE FUNCTION apply_session_vote_delta(p_session uuid, p_candidate uuid, p_contest uuid, p_kind text, p_delta bigint)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_paid bigint := CASE WHEN p_kind = 'paid' THEN p_delta ELSE 0 END;
        v_free bigint := CASE WHEN p_kind = 'free' THEN p_delta ELSE 0 END;
BEGIN
  IF p_session IS NULL THEN RETURN; END IF;
  IF p_delta >= 0 THEN
    INSERT INTO voting_session_counts (voting_session_id, candidate_id, contest_id, valid_votes, paid_votes, free_votes)
    VALUES (p_session, p_candidate, p_contest, p_delta, v_paid, v_free)
    ON CONFLICT (voting_session_id, candidate_id) DO UPDATE SET
      valid_votes = voting_session_counts.valid_votes + p_delta,
      paid_votes  = voting_session_counts.paid_votes + v_paid,
      free_votes  = voting_session_counts.free_votes + v_free,
      updated_at  = now();
  ELSE
    UPDATE voting_session_counts
       SET valid_votes = valid_votes + p_delta, paid_votes = paid_votes + v_paid,
           free_votes = free_votes + v_free, updated_at = now()
     WHERE voting_session_id = p_session AND candidate_id = p_candidate;
  END IF;
END $$;

CREATE FUNCTION votes_maintain_session_counts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_kind text;
BEGIN
  SELECT kind INTO v_kind FROM vote_orders WHERE id = NEW.order_id;
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_valid THEN
      PERFORM apply_session_vote_delta(NEW.voting_session_id, NEW.candidate_id, NEW.contest_id, v_kind, NEW.quantity);
    END IF;
  ELSIF NEW.is_valid <> OLD.is_valid THEN
    PERFORM apply_session_vote_delta(NEW.voting_session_id, NEW.candidate_id, NEW.contest_id, v_kind,
                                     CASE WHEN NEW.is_valid THEN NEW.quantity ELSE -NEW.quantity END);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_votes_session_counts AFTER INSERT OR UPDATE OF is_valid ON votes
  FOR EACH ROW EXECUTE FUNCTION votes_maintain_session_counts();

-- Recalcul complet des compteurs d'une session depuis la table des votes (contrôle, réparation)
CREATE FUNCTION reconcile_session_vote_counts(p_session uuid) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  DELETE FROM voting_session_counts WHERE voting_session_id = p_session;
  INSERT INTO voting_session_counts (voting_session_id, candidate_id, contest_id, valid_votes, paid_votes, free_votes)
  SELECT v.voting_session_id, v.candidate_id, v.contest_id, sum(v.quantity),
         COALESCE(sum(v.quantity) FILTER (WHERE o.kind = 'paid'), 0),
         COALESCE(sum(v.quantity) FILTER (WHERE o.kind = 'free'), 0)
    FROM votes v JOIN vote_orders o ON o.id = v.order_id
   WHERE v.voting_session_id = p_session AND v.is_valid
   GROUP BY v.voting_session_id, v.candidate_id, v.contest_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Contrôle de cohérence : doit toujours être vide (totaux par session = totaux par concours)
CREATE VIEW voting_counts_integrity AS
SELECT k.contest_id, k.total AS contest_total, COALESCE(s.total, 0) AS sessions_total
  FROM (SELECT contest_id, sum(valid_votes) AS total FROM candidate_vote_counts GROUP BY contest_id) k
  LEFT JOIN (SELECT contest_id, sum(valid_votes) AS total FROM voting_session_counts GROUP BY contest_id) s
         ON s.contest_id = k.contest_id
 WHERE k.total <> COALESCE(s.total, 0);


-- ---------- Rattrapage (utile si 026 est réappliquée après un retour arrière) ----------
INSERT INTO voting_sessions (contest_id, name, is_primary, follows_event_status, status, vote_type, vote_price_xaf,
       max_choices_per_vote, free_votes_per_period, free_vote_period_hours, results_display, starts_at, ends_at,
       opened_at, closed_at)
SELECT c.id, 'Vote principal', true, true,
       CASE c.status WHEN 'draft' THEN 'scheduled' WHEN 'active' THEN 'open' WHEN 'paused' THEN 'paused' ELSE 'closed' END,
       c.vote_type, c.vote_price_xaf, c.max_choices_per_vote, c.free_votes_per_period, c.free_vote_period_hours,
       c.results_display, c.starts_at, c.ends_at,
       CASE WHEN c.status <> 'draft' THEN COALESCE(c.activated_at, c.created_at) END,
       CASE WHEN c.status IN ('closed','archived') THEN COALESCE(c.closed_at, c.updated_at) END
  FROM contests c
 WHERE NOT EXISTS (SELECT 1 FROM voting_sessions s WHERE s.contest_id = c.id AND s.is_primary);
ALTER TABLE vote_orders DISABLE TRIGGER trg_orders_updated;
UPDATE vote_orders o SET voting_session_id = s.id
  FROM voting_sessions s WHERE s.contest_id = o.contest_id AND s.is_primary AND o.voting_session_id IS NULL;
ALTER TABLE vote_orders ENABLE TRIGGER trg_orders_updated;
UPDATE votes v SET voting_session_id = s.id
  FROM voting_sessions s WHERE s.contest_id = v.contest_id AND s.is_primary AND v.voting_session_id IS NULL;
UPDATE vote_packs p SET voting_session_id = s.id
  FROM voting_sessions s WHERE s.contest_id = p.contest_id AND s.is_primary AND p.voting_session_id IS NULL;
