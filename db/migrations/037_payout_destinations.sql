-- Refonte (capture 6) : numéros de retrait gérés par l'organisateur, vérifiés par code.
--
-- Jusqu'ici, le numéro de retrait était une colonne du dossier KYC (creator_kyc.payout_phone), jamais vérifié par code
-- et modifiable uniquement par un nouveau dossier. Désormais :
--   * chaque organisateur a un numéro PRINCIPAL et, au choix, un numéro SECONDAIRE (payout_destinations) ;
--   * chaque numéro est vérifié par un code envoyé PAR SMS À CE NUMÉRO (verified_at) ;
--   * la base garantit qu'un numéro n'est jamais « vérifié » avant la validation du code : verified_at est
--     forcé à NULL à la création, et remis à NULL dès que le numéro ou l'opérateur change ;
--   * un retrait n'est accepté que vers un numéro vérifié ; le numéro utilisé est figé sur le retrait
--     (payouts.destination_id, payouts.payout_phone) pour qu'une modification ultérieure ne détourne rien.
-- Le dossier KYC reste obligatoire avant un retrait et n'est pas modifié. Les numéros des dossiers existants
-- deviennent le numéro principal, À VÉRIFIER (aucun n'avait été vérifié par code).
-- Additive : aucune donnée existante n'est supprimée ni modifiée.

CREATE TABLE payout_destinations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id),
  slot          text NOT NULL CHECK (slot IN ('primary','secondary')),
  method        text NOT NULL CHECK (method IN ('mtn_momo','orange_money')),
  payout_phone  text NOT NULL CHECK (payout_phone ~ '^\+[1-9][0-9]{7,14}$'),   -- nom repris de creator_kyc : masqué dans le journal (audit_redact)
  account_name  text NOT NULL CHECK (length(btrim(account_name)) BETWEEN 2 AND 160),
  verified_at   timestamptz,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payout_destination_deleted_not_verified CHECK (deleted_at IS NULL OR verified_at IS NULL)
);
-- Un seul numéro actif par emplacement et par organisateur.
CREATE UNIQUE INDEX uq_payout_destination_slot ON payout_destinations (user_id, slot) WHERE deleted_at IS NULL;

CREATE FUNCTION payout_destinations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.verified_at := NULL;                                  -- jamais vérifié à la création
  ELSIF NEW.payout_phone IS DISTINCT FROM OLD.payout_phone OR NEW.method IS DISTINCT FROM OLD.method
        OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.slot IS DISTINCT FROM OLD.slot THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.slot IS DISTINCT FROM OLD.slot THEN
      RAISE EXCEPTION 'Le propriétaire et l''emplacement d''un numéro de retrait ne changent pas' USING ERRCODE = 'check_violation';
    END IF;
    NEW.verified_at := NULL;                                  -- numéro ou opérateur modifié : nouvelle vérification obligatoire
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN NEW.verified_at := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_payout_destinations_guard BEFORE INSERT OR UPDATE ON payout_destinations
  FOR EACH ROW EXECUTE FUNCTION payout_destinations_guard();
CREATE TRIGGER trg_payout_destinations_updated BEFORE UPDATE ON payout_destinations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payout_destinations_no_delete BEFORE DELETE ON payout_destinations
  FOR EACH ROW EXECUTE FUNCTION block_mutation();
CREATE TRIGGER trg_audit_payout_destinations AFTER INSERT OR UPDATE ON payout_destinations
  FOR EACH ROW EXECUTE FUNCTION audit_row_change('payout.destination_changed');

-- Numéro figé sur chaque retrait (NULL pour les retraits antérieurs : ils utilisaient creator_kyc.payout_phone).
ALTER TABLE payouts
  ADD COLUMN destination_id uuid REFERENCES payout_destinations(id),
  ADD COLUMN payout_phone   text CHECK (payout_phone IS NULL OR payout_phone ~ '^\+[1-9][0-9]{7,14}$'),
  ADD COLUMN payout_account_name text;

-- Reprise : le numéro du dernier dossier KYC actif devient le numéro principal, à vérifier.
INSERT INTO payout_destinations (user_id, slot, method, payout_phone, account_name)
SELECT DISTINCT ON (k.user_id) k.user_id, 'primary', k.payout_method, k.payout_phone, k.payout_account_name
  FROM creator_kyc k
 WHERE k.status IN ('pending','approved')
 ORDER BY k.user_id, k.submitted_at DESC;

-- Codes de vérification des numéros de retrait.
ALTER TABLE otp_codes DROP CONSTRAINT otp_codes_purpose_check;
ALTER TABLE otp_codes ADD CONSTRAINT otp_codes_purpose_check
  CHECK (purpose IN ('signup','login','password_reset','free_vote','payout','contact','payout_destination'));
