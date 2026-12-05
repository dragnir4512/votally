-- 025 — Sessions de vote : les RÈGLES DE VOTE quittent le concours pour une table dédiée (phase 2)
--
-- Une session de vote porte toutes les règles configurables par l'organisateur : gratuit / payant / mixte,
-- prix par vote, packs, nombre de votes autorisés, dates d'ouverture et de fermeture, catégorie, conditions
-- de participation, affichage des résultats, publication du classement, règles propres à l'événement.
-- Le modèle permet plusieurs sessions par événement ; l'interface n'en gère qu'une au départ (la principale).
--
-- Migration additive (expansion) :
--   * nouvelle table `voting_sessions` + compteurs par session `voting_session_counts` + vue de résultats ;
--   * colonne `voting_session_id` NULLABLE sur `vote_packs`, `vote_orders`, `votes` ;
--   * chaque concours existant reçoit une session principale qui recopie ses règles actuelles, et toutes ses
--     commandes, votes et packs y sont rattachés. Les colonnes de vote de `contests` sont conservées.
-- Les montants, paiements et le grand livre ne sont pas touchés.
-- Retour arrière : db/migrations/down/025_voting_sessions.down.sql

-- Limites plateforme que les règles de l'organisateur doivent respecter
INSERT INTO platform_settings (key, value, description) VALUES
  ('max_vote_price_xaf',          '100000', 'Prix maximum d''un vote payant (FCFA)'),
  ('max_votes_per_order',         '100000', 'Nombre maximum de votes dans une seule commande'),
  ('max_choices_per_vote_limit',  '50',     'Nombre maximum d''éléments qu''un votant peut choisir dans une commande'),
  ('max_free_votes_per_period',   '100',    'Quota maximum de votes gratuits par numéro et par période')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE voting_sessions (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id                uuid NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  name                      text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description               text CHECK (description IS NULL OR length(description) <= 5000),
  category_id               uuid,                                   -- NULL : tous les éléments de l'événement
  status                    text NOT NULL DEFAULT 'scheduled'
                              CHECK (status IN ('scheduled','open','paused','closed')),
  is_primary                boolean NOT NULL DEFAULT false,         -- une seule par événement
  follows_event_status      boolean NOT NULL DEFAULT true,          -- s'ouvre / se met en pause avec la publication de l'événement
  -- Règles de vote (mêmes contrôles qu'avant dans `contests`)
  vote_type                 text NOT NULL DEFAULT 'free' CHECK (vote_type IN ('free','paid','mixed')),
  vote_price_xaf            integer NOT NULL DEFAULT 0 CHECK (vote_price_xaf >= 0),
  max_choices_per_vote      smallint NOT NULL DEFAULT 1 CHECK (max_choices_per_vote >= 1),
  max_votes_per_order       integer CHECK (max_votes_per_order IS NULL OR max_votes_per_order >= 1),
  max_votes_per_voter       integer CHECK (max_votes_per_voter IS NULL OR max_votes_per_voter >= 1),   -- sur toute la session, par numéro
  free_votes_per_period     smallint NOT NULL DEFAULT 1 CHECK (free_votes_per_period >= 0),
  free_vote_period_hours    integer NOT NULL DEFAULT 24 CHECK (free_vote_period_hours > 0),
  -- Résultats
  results_display           text NOT NULL DEFAULT 'realtime' CHECK (results_display IN ('realtime','on_close','hidden')),
  show_vote_counts          boolean NOT NULL DEFAULT true,          -- false : classement sans nombre de votes
  results_published_at      timestamptz,                            -- classement publié manuellement par l'organisateur
  -- Textes affichés au votant
  participation_conditions  text CHECK (participation_conditions IS NULL OR length(participation_conditions) <= 5000),
  specific_rules            text CHECK (specific_rules IS NULL OR length(specific_rules) <= 20000),
  settings                  jsonb NOT NULL DEFAULT '{}'::jsonb
                              CHECK (jsonb_typeof(settings) = 'object' AND pg_column_size(settings) <= 8192),
  starts_at                 timestamptz,
  ends_at                   timestamptz,
  opened_at                 timestamptz,                            -- première ouverture : verrouille prix et type
  closed_at                 timestamptz,
  sort_order                integer NOT NULL DEFAULT 0,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, contest_id),
  FOREIGN KEY (category_id, contest_id) REFERENCES event_categories (id, contest_id),
  CONSTRAINT voting_sessions_dates_order CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT voting_sessions_price_matches_type CHECK (
    (vote_type = 'free' AND vote_price_xaf = 0) OR (vote_type IN ('paid','mixed') AND vote_price_xaf > 0))
);
CREATE UNIQUE INDEX uq_voting_sessions_primary ON voting_sessions (contest_id) WHERE is_primary;
CREATE INDEX idx_voting_sessions_contest ON voting_sessions (contest_id, sort_order);
CREATE TRIGGER trg_voting_sessions_updated BEFORE UPDATE ON voting_sessions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Limites plateforme : contrôlées à la création et à chaque changement de règle
CREATE FUNCTION voting_sessions_check_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v bigint;
BEGIN
  IF NEW.vote_type IN ('paid','mixed') THEN
    v := setting_int('min_vote_price_xaf');
    IF v IS NOT NULL AND NEW.vote_price_xaf < v THEN
      RAISE EXCEPTION 'Prix du vote (% FCFA) inférieur au minimum plateforme (% FCFA)', NEW.vote_price_xaf, v USING ERRCODE = 'check_violation';
    END IF;
    v := setting_int('max_vote_price_xaf');
    IF v IS NOT NULL AND NEW.vote_price_xaf > v THEN
      RAISE EXCEPTION 'Prix du vote (% FCFA) supérieur au maximum plateforme (% FCFA)', NEW.vote_price_xaf, v USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  v := setting_int('max_choices_per_vote_limit');
  IF v IS NOT NULL AND NEW.max_choices_per_vote > v THEN
    RAISE EXCEPTION 'Nombre de choix par vote (%) supérieur au maximum plateforme (%)', NEW.max_choices_per_vote, v USING ERRCODE = 'check_violation';
  END IF;
  v := setting_int('max_votes_per_order');
  IF v IS NOT NULL AND NEW.max_votes_per_order > v THEN
    RAISE EXCEPTION 'Votes par commande (%) supérieur au maximum plateforme (%)', NEW.max_votes_per_order, v USING ERRCODE = 'check_violation';
  END IF;
  v := setting_int('max_free_votes_per_period');
  IF v IS NOT NULL AND NEW.free_votes_per_period > v THEN
    RAISE EXCEPTION 'Quota de votes gratuits (%) supérieur au maximum plateforme (%)', NEW.free_votes_per_period, v USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_voting_sessions_rules_ins BEFORE INSERT ON voting_sessions
  FOR EACH ROW EXECUTE FUNCTION voting_sessions_check_rules();
CREATE TRIGGER trg_voting_sessions_rules_upd
  BEFORE UPDATE OF vote_type, vote_price_xaf, max_choices_per_vote, max_votes_per_order, free_votes_per_period ON voting_sessions
  FOR EACH ROW EXECUTE FUNCTION voting_sessions_check_rules();

-- Cycle de vie d'une session, conditions d'ouverture, verrous après ouverture.
-- `votally.vote_sync = 'contest'` : changement provoqué par le cycle de vie du concours (déjà contrôlé par lui).
CREATE FUNCTION voting_sessions_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_contest_status text; v_from_contest boolean := COALESCE(current_setting('votally.vote_sync', true), '') = 'contest';
BEGIN
  IF NEW.contest_id <> OLD.contest_id OR NEW.is_primary <> OLD.is_primary THEN
    RAISE EXCEPTION 'L''événement et le caractère principal d''une session ne sont pas modifiables' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (
         ('scheduled','open'), ('scheduled','closed'),
         ('open','paused'), ('open','closed'),
         ('paused','open'), ('paused','closed')) THEN
      RAISE EXCEPTION 'Transition de session interdite : % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'open' THEN
      IF NOT v_from_contest THEN
        SELECT status INTO v_contest_status FROM contests WHERE id = NEW.contest_id;
        IF v_contest_status <> 'active' THEN
          RAISE EXCEPTION 'Publier l''événement avant d''ouvrir les votes' USING ERRCODE = 'check_violation';
        END IF;
        IF (SELECT count(*) FROM candidates
             WHERE contest_id = NEW.contest_id AND is_active
               AND (NEW.category_id IS NULL OR category_id = NEW.category_id)) < 2 THEN
          RAISE EXCEPTION 'Au moins 2 éléments actifs sont requis pour ouvrir les votes' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.ends_at IS NOT NULL AND NEW.ends_at <= now() THEN
          RAISE EXCEPTION 'La date de fermeture des votes est déjà passée' USING ERRCODE = 'check_violation';
        END IF;
      END IF;
      NEW.opened_at := COALESCE(OLD.opened_at, now());
    END IF;
    IF NEW.status = 'closed' THEN NEW.closed_at := now(); END IF;
  END IF;

  -- Après la première ouverture : un votant a pu payer selon ces règles, on ne les change plus
  IF OLD.opened_at IS NOT NULL AND (
       NEW.vote_type IS DISTINCT FROM OLD.vote_type
    OR NEW.vote_price_xaf IS DISTINCT FROM OLD.vote_price_xaf
    OR NEW.max_choices_per_vote IS DISTINCT FROM OLD.max_choices_per_vote
    OR NEW.category_id IS DISTINCT FROM OLD.category_id) THEN
    RAISE EXCEPTION 'Prix, type de vote, nombre de choix et catégorie sont verrouillés après l''ouverture des votes'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_voting_sessions_guard BEFORE UPDATE ON voting_sessions
  FOR EACH ROW EXECUTE FUNCTION voting_sessions_guard_update();

-- La session principale ne se supprime qu'avec son événement (brouillon) ; une session ayant reçu des
-- commandes est protégée par la clé étrangère de `vote_orders`.
CREATE FUNCTION voting_sessions_guard_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.is_primary AND EXISTS (SELECT 1 FROM contests WHERE id = OLD.contest_id) THEN
    RAISE EXCEPTION 'La session de vote principale ne peut pas être supprimée' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.opened_at IS NOT NULL AND EXISTS (SELECT 1 FROM contests WHERE id = OLD.contest_id) THEN
    RAISE EXCEPTION 'Session déjà ouverte : la clore plutôt que la supprimer' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER trg_voting_sessions_guard_del BEFORE DELETE ON voting_sessions
  FOR EACH ROW EXECUTE FUNCTION voting_sessions_guard_delete();

-- Rattachement des packs, commandes et votes à une session (NULLABLE pendant la transition)
ALTER TABLE vote_packs  ADD COLUMN voting_session_id uuid,
  ADD CONSTRAINT vote_packs_session_fk FOREIGN KEY (voting_session_id, contest_id)
      REFERENCES voting_sessions (id, contest_id) ON DELETE CASCADE;
ALTER TABLE vote_orders ADD COLUMN voting_session_id uuid,
  ADD CONSTRAINT vote_orders_session_fk FOREIGN KEY (voting_session_id, contest_id)
      REFERENCES voting_sessions (id, contest_id);
ALTER TABLE votes       ADD COLUMN voting_session_id uuid,
  ADD CONSTRAINT votes_session_fk FOREIGN KEY (voting_session_id, contest_id)
      REFERENCES voting_sessions (id, contest_id);
CREATE INDEX idx_vote_packs_session  ON vote_packs (voting_session_id) WHERE voting_session_id IS NOT NULL;
CREATE INDEX idx_orders_session_phone ON vote_orders (voting_session_id, voter_phone_hash, created_at)
  WHERE voting_session_id IS NOT NULL AND voter_phone_hash IS NOT NULL;
CREATE INDEX idx_votes_session_time  ON votes (voting_session_id, created_at) WHERE voting_session_id IS NOT NULL;

-- Compteurs par session (le compteur par concours `candidate_vote_counts` reste maintenu à l'identique)
CREATE TABLE voting_session_counts (
  voting_session_id  uuid NOT NULL,
  candidate_id       uuid NOT NULL,
  contest_id         uuid NOT NULL,
  valid_votes        bigint NOT NULL DEFAULT 0,
  paid_votes         bigint NOT NULL DEFAULT 0,
  free_votes         bigint NOT NULL DEFAULT 0,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (voting_session_id, candidate_id),
  FOREIGN KEY (voting_session_id, contest_id) REFERENCES voting_sessions (id, contest_id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id, contest_id) REFERENCES candidates (id, contest_id) ON DELETE CASCADE,
  CHECK (valid_votes = paid_votes + free_votes AND valid_votes >= 0)
);
CREATE INDEX idx_session_counts_rank ON voting_session_counts (voting_session_id, valid_votes DESC);

-- ---------- Reprise des données existantes (idempotente) ----------
INSERT INTO voting_sessions (contest_id, name, is_primary, follows_event_status, status, vote_type, vote_price_xaf,
       max_choices_per_vote, free_votes_per_period, free_vote_period_hours, results_display, starts_at, ends_at,
       opened_at, closed_at, created_at)
SELECT c.id, 'Vote principal', true, true,
       CASE c.status WHEN 'draft' THEN 'scheduled' WHEN 'active' THEN 'open' WHEN 'paused' THEN 'paused' ELSE 'closed' END,
       c.vote_type, c.vote_price_xaf, c.max_choices_per_vote, c.free_votes_per_period, c.free_vote_period_hours,
       c.results_display, c.starts_at, c.ends_at,
       CASE WHEN c.status <> 'draft' THEN COALESCE(c.activated_at, c.created_at) END,
       CASE WHEN c.status IN ('closed','archived') THEN COALESCE(c.closed_at, c.updated_at) END,
       c.created_at
  FROM contests c
 WHERE NOT EXISTS (SELECT 1 FROM voting_sessions s WHERE s.contest_id = c.id AND s.is_primary);

-- Rattachement sans toucher aux dates de mise à jour (les commandes restent telles quelles)
ALTER TABLE vote_orders DISABLE TRIGGER trg_orders_updated;
UPDATE vote_orders o SET voting_session_id = s.id
  FROM voting_sessions s WHERE s.contest_id = o.contest_id AND s.is_primary AND o.voting_session_id IS NULL;
ALTER TABLE vote_orders ENABLE TRIGGER trg_orders_updated;
UPDATE votes v SET voting_session_id = s.id
  FROM voting_sessions s WHERE s.contest_id = v.contest_id AND s.is_primary AND v.voting_session_id IS NULL;
UPDATE vote_packs p SET voting_session_id = s.id
  FROM voting_sessions s WHERE s.contest_id = p.contest_id AND s.is_primary AND p.voting_session_id IS NULL;

INSERT INTO voting_session_counts (voting_session_id, candidate_id, contest_id, valid_votes, paid_votes, free_votes)
SELECT v.voting_session_id, v.candidate_id, v.contest_id, sum(v.quantity),
       COALESCE(sum(v.quantity) FILTER (WHERE o.kind = 'paid'), 0),
       COALESCE(sum(v.quantity) FILTER (WHERE o.kind = 'free'), 0)
  FROM votes v JOIN vote_orders o ON o.id = v.order_id
 WHERE v.is_valid AND v.voting_session_id IS NOT NULL
 GROUP BY v.voting_session_id, v.candidate_id, v.contest_id
ON CONFLICT (voting_session_id, candidate_id) DO NOTHING;

-- ---------- Résultats par session : classement global et classement par catégorie ----------
CREATE VIEW voting_session_results AS
SELECT s.id AS voting_session_id, s.contest_id,
       c.id AS candidate_id, c.number, c.name, c.kind, c.kind_label, c.image_key, c.is_active,
       c.category_id, cat.name AS category_name, cat.sort_order AS category_sort_order,
       COALESCE(k.valid_votes, 0) AS valid_votes,
       COALESCE(k.paid_votes, 0)  AS paid_votes,
       COALESCE(k.free_votes, 0)  AS free_votes,
       rank() OVER (PARTITION BY s.id ORDER BY COALESCE(k.valid_votes, 0) DESC) AS rank,
       rank() OVER (PARTITION BY s.id, c.category_id ORDER BY COALESCE(k.valid_votes, 0) DESC) AS category_rank
  FROM voting_sessions s
  JOIN candidates c ON c.contest_id = s.contest_id AND (s.category_id IS NULL OR c.category_id = s.category_id)
  LEFT JOIN event_categories cat ON cat.id = c.category_id
  LEFT JOIN voting_session_counts k ON k.voting_session_id = s.id AND k.candidate_id = c.id;
