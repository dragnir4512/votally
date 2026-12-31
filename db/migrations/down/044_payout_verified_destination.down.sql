-- Annule 044 : rétablit la comparaison avec l'opérateur du dossier KYC.
CREATE OR REPLACE FUNCTION payouts_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k creator_kyc%ROWTYPE; v_min bigint := COALESCE(setting_int('min_payout_xaf'), 5000);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('payout:' || NEW.user_id::text, 0));   -- évite les retraits simultanés
  SELECT * INTO k FROM creator_kyc WHERE id = NEW.kyc_id;
  IF NOT FOUND OR k.user_id <> NEW.user_id OR k.status <> 'approved' THEN
    RAISE EXCEPTION 'Retrait impossible : KYC non validé' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.method <> k.payout_method THEN
    RAISE EXCEPTION 'Le moyen de retrait doit correspondre au compte vérifié par le KYC' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.amount_xaf < v_min THEN
    RAISE EXCEPTION 'Montant inférieur au seuil minimum de retrait (% FCFA)', v_min USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.amount_xaf > creator_withdrawable_xaf(NEW.user_id) THEN
    RAISE EXCEPTION 'Montant supérieur au solde retirable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
