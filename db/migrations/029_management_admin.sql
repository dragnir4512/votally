-- 029 — Phase 6 : tableaux de bord et administration.
-- Additif uniquement : aucune table ni colonne existante n'est supprimée, aucune donnée effacée.
--   1. Types d'événements (référentiel administrable, plus de code à déployer pour en ajouter un).
--   2. Catégories d'événements de la plateforme (référentiel administrable).
--   3. Rôles de l'équipe VOTALLY (super administrateur, finance, modération, support).
--   4. Modération : masquage d'un événement (pages publiques, votes et billets bloqués).
--   5. Litiges : dossiers liés à une transaction (vote VT-, billet TK-, retrait) et notes de suivi.

-- 1. TYPES D'ÉVÉNEMENTS ----------------------------------------------------------------------------
-- Modules existants dans le code. Un type ne peut proposer que ceux-ci (le mini-site est toujours actif).
CREATE FUNCTION event_modules_known(p text[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p <@ ARRAY['participants','categories','voting','results','ticketing']::text[]
$$;

CREATE TABLE event_types (
  code             text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{2,39}$'),
  label            jsonb NOT NULL CHECK (jsonb_typeof(label) = 'object' AND length(btrim(label ->> 'fr')) BETWEEN 2 AND 60),
  description      jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(description) = 'object'),
  -- Vocabulaire de l'interface : {"participant": {"fr": "Artiste", "fr_pl": "Artistes"}}
  vocabulary       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(vocabulary) = 'object'),
  default_modules  text[] NOT NULL DEFAULT '{}' CHECK (event_modules_known(default_modules)),
  allowed_modules  text[] NOT NULL DEFAULT '{}' CHECK (event_modules_known(allowed_modules)),
  sort_order       integer NOT NULL DEFAULT 0,
  is_active        boolean NOT NULL DEFAULT true,          -- masqué du choix, jamais supprimé
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_types_modules_disjoint CHECK (NOT (default_modules && allowed_modules))
);
CREATE TRIGGER trg_event_types_updated BEFORE UPDATE ON event_types FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_event_types_no_delete BEFORE DELETE ON event_types FOR EACH ROW EXECUTE FUNCTION block_mutation();
CREATE TRIGGER trg_audit_event_types AFTER UPDATE ON event_types FOR EACH ROW EXECUTE FUNCTION audit_row_change();

CREATE FUNCTION event_types_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.code <> OLD.code THEN
    RAISE EXCEPTION 'Le code d''un type d''événement n''est pas modifiable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.code = 'contest' AND NOT NEW.is_active THEN
    RAISE EXCEPTION 'Le type « contest » est le type par défaut des concours existants : il ne peut pas être désactivé'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_event_types_guard BEFORE UPDATE ON event_types FOR EACH ROW EXECUTE FUNCTION event_types_guard_update();

INSERT INTO event_types (code, label, description, vocabulary, default_modules, allowed_modules, sort_order) VALUES
  ('contest', '{"fr":"Concours","en":"Contest"}', '{"fr":"Concours de vote classique (type des événements existants)."}',
     '{"participant":{"fr":"Candidat","fr_pl":"Candidats"}}', '{participants,voting,results}', '{categories,ticketing}', 10),
  ('beauty_pageant', '{"fr":"Concours de beauté","en":"Beauty pageant"}', '{}',
     '{"participant":{"fr":"Candidate","fr_pl":"Candidates"}}', '{participants,categories,voting,results}', '{ticketing}', 20),
  ('talent_show', '{"fr":"Concours de talents","en":"Talent show"}', '{}',
     '{"participant":{"fr":"Talent","fr_pl":"Talents"}}', '{participants,categories,voting,results}', '{ticketing}', 30),
  ('election', '{"fr":"Élection / compétition","en":"Election"}', '{}',
     '{"participant":{"fr":"Candidat","fr_pl":"Candidats"}}', '{participants,voting,results}', '{categories}', 40),
  ('music', '{"fr":"Événement musical","en":"Music event"}', '{}',
     '{"participant":{"fr":"Artiste","fr_pl":"Artistes"}}', '{participants}', '{categories,voting,results,ticketing}', 50),
  ('sport', '{"fr":"Compétition sportive","en":"Sports competition"}', '{}',
     '{"participant":{"fr":"Équipe","fr_pl":"Équipes"}}', '{participants,categories}', '{voting,results,ticketing}', 60),
  ('festival', '{"fr":"Festival","en":"Festival"}', '{}',
     '{"participant":{"fr":"Artiste","fr_pl":"Artistes"}}', '{ticketing}', '{participants,voting,results}', 70),
  ('awards', '{"fr":"Cérémonie de récompenses","en":"Awards"}', '{}',
     '{"participant":{"fr":"Nommé","fr_pl":"Nommés"}}', '{participants,categories,voting,results}', '{ticketing}', 80),
  ('association', '{"fr":"Événement associatif","en":"Community event"}', '{}',
     '{"participant":{"fr":"Intervenant","fr_pl":"Intervenants"}}', '{}', '{participants,ticketing,voting,results}', 90),
  ('student', '{"fr":"Événement étudiant","en":"Student event"}', '{}',
     '{"participant":{"fr":"Participant","fr_pl":"Participants"}}', '{participants}', '{categories,voting,results,ticketing}', 100),
  ('custom', '{"fr":"Autre événement","en":"Other event"}', '{}',
     '{"participant":{"fr":"Participant","fr_pl":"Participants"}}', '{}', '{participants,categories,voting,results,ticketing}', 110);

ALTER TABLE contests ADD COLUMN event_type text NOT NULL DEFAULT 'contest' REFERENCES event_types(code);
CREATE INDEX idx_contests_event_type ON contests (event_type);

-- 2. CATÉGORIES DE LA PLATEFORME -----------------------------------------------------------------
-- Classement des événements (beauté, musique…). Distinct de event_categories (catégories internes d'un événement).
-- L'ancienne colonne libre contests.category est conservée telle quelle.
CREATE TABLE platform_categories (
  code        text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  label       text NOT NULL CHECK (length(btrim(label)) BETWEEN 2 AND 60),
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_platform_categories_label ON platform_categories (lower(label));
CREATE TRIGGER trg_platform_categories_updated BEFORE UPDATE ON platform_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_platform_categories_no_delete BEFORE DELETE ON platform_categories FOR EACH ROW EXECUTE FUNCTION block_mutation();
CREATE FUNCTION platform_categories_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.code <> OLD.code THEN
    RAISE EXCEPTION 'Le code d''une catégorie n''est pas modifiable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_platform_categories_guard BEFORE UPDATE ON platform_categories FOR EACH ROW EXECUTE FUNCTION platform_categories_guard_update();

INSERT INTO platform_categories (code, label, sort_order) VALUES
  ('beaute', 'Beauté et mode', 10), ('musique', 'Musique', 20), ('sport', 'Sport', 30),
  ('talents', 'Talents et arts', 40), ('culture', 'Culture', 50), ('education', 'Éducation', 60),
  ('entreprise', 'Entreprise et entrepreneuriat', 70), ('communaute', 'Communauté et associations', 80),
  ('autre', 'Autre', 1000);

ALTER TABLE contests ADD COLUMN category_code text REFERENCES platform_categories(code);

-- Type et catégorie : uniquement des valeurs actives ; le type ne change plus après la publication.
CREATE FUNCTION contests_check_catalog() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.event_type IS DISTINCT FROM OLD.event_type THEN
    IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Le type d''événement n''est modifiable qu''en brouillon' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM event_types WHERE code = NEW.event_type AND is_active) THEN
      RAISE EXCEPTION 'Type d''événement inconnu ou désactivé : %', NEW.event_type USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.category_code IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.category_code IS DISTINCT FROM OLD.category_code) THEN
    IF NOT EXISTS (SELECT 1 FROM platform_categories WHERE code = NEW.category_code AND is_active) THEN
      RAISE EXCEPTION 'Catégorie inconnue ou désactivée : %', NEW.category_code USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_contests_check_catalog BEFORE INSERT OR UPDATE OF event_type, category_code ON contests
  FOR EACH ROW EXECUTE FUNCTION contests_check_catalog();

-- 3. RÔLES DE L'ÉQUIPE VOTALLY --------------------------------------------------------------------
-- users.role reste 'creator' | 'admin' (compatibilité). staff_role précise les droits d'un administrateur.
ALTER TABLE users ADD COLUMN staff_role text
  CHECK (staff_role IN ('super_admin','finance','moderator','support'));
UPDATE users SET staff_role = 'super_admin' WHERE role = 'admin';
ALTER TABLE users ADD CONSTRAINT users_staff_role_matches CHECK ((role = 'admin') = (staff_role IS NOT NULL));

-- Un compte promu par l'ancien chemin (UPDATE role = 'admin', script make-admin) devient super administrateur ;
-- un compte rétrogradé perd son rôle d'équipe.
CREATE FUNCTION users_sync_staff_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role = 'admin' AND NEW.staff_role IS NULL THEN NEW.staff_role := 'super_admin'; END IF;
  IF NEW.role <> 'admin' THEN NEW.staff_role := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_users_sync_staff_role BEFORE INSERT OR UPDATE OF role, staff_role ON users
  FOR EACH ROW EXECUTE FUNCTION users_sync_staff_role();
CREATE TRIGGER trg_audit_users_staff AFTER UPDATE OF role, staff_role ON users
  FOR EACH ROW WHEN (NEW.role IS DISTINCT FROM OLD.role OR NEW.staff_role IS DISTINCT FROM OLD.staff_role)
  EXECUTE FUNCTION audit_row_change();

-- 4. MODÉRATION ----------------------------------------------------------------------------------
ALTER TABLE contests
  ADD COLUMN moderation_hidden_at timestamptz,
  ADD COLUMN moderation_reason    text,
  ADD COLUMN moderated_by         uuid REFERENCES users(id),
  ADD CONSTRAINT contests_moderation_reason CHECK (moderation_hidden_at IS NULL OR COALESCE(length(btrim(moderation_reason)), 0) >= 5);
CREATE TRIGGER trg_audit_contest_moderation AFTER UPDATE OF moderation_hidden_at ON contests
  FOR EACH ROW WHEN (NEW.moderation_hidden_at IS DISTINCT FROM OLD.moderation_hidden_at) EXECUTE FUNCTION audit_row_change();

-- Un événement masqué n'accepte plus de nouvelle commande (votes ou billets), même par un appel direct.
-- Les commandes déjà payées restent valides et confirmables.
CREATE FUNCTION orders_block_hidden_contest() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM contests WHERE id = NEW.contest_id AND moderation_hidden_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Événement suspendu par la modération' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_vote_orders_block_hidden BEFORE INSERT ON vote_orders FOR EACH ROW EXECUTE FUNCTION orders_block_hidden_contest();
CREATE TRIGGER trg_ticket_orders_block_hidden BEFORE INSERT ON ticket_orders FOR EACH ROW EXECUTE FUNCTION orders_block_hidden_contest();

-- 5. LITIGES -------------------------------------------------------------------------------------
CREATE TABLE disputes (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference            text NOT NULL UNIQUE DEFAULT 'LT-' || upper(encode(gen_random_bytes(6), 'hex')),
  transaction_type     text NOT NULL CHECK (transaction_type IN ('vote','ticket','payout','other')),
  contest_id           uuid REFERENCES contests(id),
  vote_payment_id      uuid REFERENCES payments(id),
  ticket_payment_id    uuid REFERENCES ticket_payments(id),
  payout_id            uuid REFERENCES payouts(id),
  transaction_reference text,                                -- VT-…, TK-… ou identifiant du retrait, tel que saisi
  complainant_name     text CHECK (complainant_name IS NULL OR length(complainant_name) <= 120),
  complainant_contact  text CHECK (complainant_contact IS NULL OR length(complainant_contact) <= 160),
  subject              text NOT NULL CHECK (length(btrim(subject)) BETWEEN 5 AND 200),
  description          text NOT NULL CHECK (length(btrim(description)) BETWEEN 5 AND 5000),
  status               text NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','rejected')),
  resolution           text,
  opened_by            uuid NOT NULL REFERENCES users(id),
  assigned_to          uuid REFERENCES users(id),
  opened_at            timestamptz NOT NULL DEFAULT now(),
  closed_at            timestamptz,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT disputes_link CHECK (
       (transaction_type = 'vote'   AND vote_payment_id IS NOT NULL AND ticket_payment_id IS NULL AND payout_id IS NULL)
    OR (transaction_type = 'ticket' AND ticket_payment_id IS NOT NULL AND vote_payment_id IS NULL AND payout_id IS NULL)
    OR (transaction_type = 'payout' AND payout_id IS NOT NULL AND vote_payment_id IS NULL AND ticket_payment_id IS NULL)
    OR (transaction_type = 'other'  AND vote_payment_id IS NULL AND ticket_payment_id IS NULL AND payout_id IS NULL)),
  CONSTRAINT disputes_resolution CHECK (status NOT IN ('resolved','rejected') OR COALESCE(length(btrim(resolution)), 0) >= 5)
);
CREATE INDEX idx_disputes_status ON disputes (status, opened_at DESC);
CREATE INDEX idx_disputes_contest ON disputes (contest_id) WHERE contest_id IS NOT NULL;
CREATE TRIGGER trg_disputes_updated BEFORE UPDATE ON disputes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_disputes_no_delete BEFORE DELETE ON disputes FOR EACH ROW EXECUTE FUNCTION block_mutation();
CREATE TRIGGER trg_audit_disputes AFTER UPDATE ON disputes FOR EACH ROW EXECUTE FUNCTION audit_row_change();

CREATE FUNCTION disputes_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reference <> OLD.reference OR NEW.transaction_type <> OLD.transaction_type
     OR NEW.vote_payment_id IS DISTINCT FROM OLD.vote_payment_id OR NEW.ticket_payment_id IS DISTINCT FROM OLD.ticket_payment_id
     OR NEW.payout_id IS DISTINCT FROM OLD.payout_id OR NEW.opened_by <> OLD.opened_by OR NEW.opened_at <> OLD.opened_at THEN
    RAISE EXCEPTION 'La transaction liée et l''origine d''un litige ne sont pas modifiables' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (
         ('open','investigating'), ('open','resolved'), ('open','rejected'),
         ('investigating','resolved'), ('investigating','rejected'),
         ('resolved','investigating'), ('rejected','investigating')) THEN
      RAISE EXCEPTION 'Transition de litige interdite : % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    NEW.closed_at := CASE WHEN NEW.status IN ('resolved','rejected') THEN now() ELSE NULL END;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_disputes_guard BEFORE UPDATE ON disputes FOR EACH ROW EXECUTE FUNCTION disputes_guard_update();

CREATE TABLE dispute_notes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dispute_id  uuid NOT NULL REFERENCES disputes(id),
  author_id   uuid NOT NULL REFERENCES users(id),
  body        text NOT NULL CHECK (length(btrim(body)) BETWEEN 2 AND 3000),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_dispute_notes ON dispute_notes (dispute_id, created_at);
CREATE TRIGGER trg_dispute_notes_immutable BEFORE UPDATE OR DELETE ON dispute_notes FOR EACH ROW EXECUTE FUNCTION block_mutation();
