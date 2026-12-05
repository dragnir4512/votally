-- 024 — Éléments soumis au vote (phase 2, moteur de vote commun)
--
-- La table `candidates` garde son nom (voir docs/ARCHITECTURE_PHASE1.md §3.1) mais devient la table
-- générique des ÉLÉMENTS VOTABLES : une personne, un candidat, une équipe, un groupe, un artiste, un projet,
-- une œuvre, un participant, une liste ou tout autre élément nommé par l'organisateur (`kind = 'other'`).
-- Les votes continuent de pointer vers `candidates(id)` : aucune clé étrangère ne change.
--
-- Migration additive : colonnes avec valeur par défaut, nouvelle table. Les concours existants
-- reçoivent `kind = 'candidate'` et aucune catégorie : rien ne change pour les votants.
-- Retour arrière : db/migrations/down/024_vote_targets_and_categories.down.sql

-- Catégories internes d'un événement (Miss / Mister, Rap / Afro, U17 / Seniors, Meilleur projet…)
CREATE TABLE event_categories (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id   uuid NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description  text CHECK (description IS NULL OR length(description) <= 2000),
  sort_order   integer NOT NULL DEFAULT 0,
  is_active    boolean NOT NULL DEFAULT true,          -- suppression douce dès qu'un vote y est rattaché
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, contest_id)                              -- cible des clés étrangères composites
);
CREATE UNIQUE INDEX uq_event_categories_name ON event_categories (contest_id, lower(btrim(name)));
CREATE INDEX idx_event_categories_contest ON event_categories (contest_id, sort_order);
CREATE TRIGGER trg_event_categories_updated BEFORE UPDATE ON event_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Suppression physique : seulement si aucun élément votable n'y est rattaché (sinon désactiver)
CREATE FUNCTION event_categories_guard_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM candidates WHERE category_id = OLD.id) THEN
    RAISE EXCEPTION 'Catégorie utilisée : la désactiver plutôt que la supprimer' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER trg_event_categories_guard_del BEFORE DELETE ON event_categories
  FOR EACH ROW EXECUTE FUNCTION event_categories_guard_delete();

-- Élément votable générique
ALTER TABLE candidates
  ADD COLUMN kind        text NOT NULL DEFAULT 'candidate'
    CONSTRAINT candidates_kind_valid CHECK (kind IN
      ('person','candidate','team','group','artist','project','artwork','participant','list','other')),
  ADD COLUMN kind_label  text
    CONSTRAINT candidates_kind_label_len CHECK (kind_label IS NULL OR length(btrim(kind_label)) BETWEEN 1 AND 40),
  ADD COLUMN category_id uuid,
  ADD COLUMN profile     jsonb NOT NULL DEFAULT '{}'::jsonb
    CONSTRAINT candidates_profile_object CHECK (jsonb_typeof(profile) = 'object' AND pg_column_size(profile) <= 8192),
  ADD CONSTRAINT candidates_other_needs_label CHECK (kind <> 'other' OR kind_label IS NOT NULL),
  ADD CONSTRAINT candidates_category_same_contest
    FOREIGN KEY (category_id, contest_id) REFERENCES event_categories (id, contest_id);
CREATE INDEX idx_candidates_category ON candidates (category_id) WHERE category_id IS NOT NULL;

COMMENT ON COLUMN candidates.kind IS 'Nature de l''élément votable : person, candidate, team, group, artist, project, artwork, participant, list, other';
COMMENT ON COLUMN candidates.kind_label IS 'Libellé libre défini par l''organisateur (obligatoire si kind = other, ex. « Plat », « Startup »)';
COMMENT ON COLUMN candidates.profile IS 'Champs propres au type d''événement (âge, ville, club, instrument…), validés par l''API';
