-- Annule 037. Refuse de s'exécuter si un retrait a déjà été envoyé vers un numéro géré ici
-- (le retirer ferait perdre le numéro réellement utilisé pour ce retrait).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM payouts WHERE destination_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Des retraits utilisent des numéros de retrait vérifiés : annulation refusée pour ne pas les perdre';
  END IF;
END $$;

-- Les codes de vérification de numéros (temporaires, 10 min) sont retirés avant de restaurer la contrainte d'origine.
DELETE FROM otp_codes WHERE purpose = 'payout_destination';
ALTER TABLE otp_codes DROP CONSTRAINT otp_codes_purpose_check;
ALTER TABLE otp_codes ADD CONSTRAINT otp_codes_purpose_check
  CHECK (purpose IN ('signup','login','password_reset','free_vote','payout','contact'));

ALTER TABLE payouts DROP COLUMN payout_account_name, DROP COLUMN payout_phone, DROP COLUMN destination_id;
DROP TABLE payout_destinations;
DROP FUNCTION payout_destinations_guard();
