-- 044 — Retrait vers un numéro vérifié d'un autre opérateur que celui du dossier KYC.
-- Depuis 037, l'organisateur peut enregistrer et vérifier par code un numéro MTN ou Orange, mais la base comparait encore
-- l'opérateur du retrait à celui du dossier KYC : un retrait vers un numéro Orange vérifié était refusé, après saisie
-- du code, dès que le dossier avait été déposé avec un numéro MTN (et inversement).
-- Désormais la base exige que le numéro, l'opérateur et le propriétaire soient ceux d'un numéro de retrait VÉRIFIÉ.
-- Sans destination (anciens retraits), la règle d'origine reste. Aucune donnée n'est modifiée.
CREATE OR REPLACE FUNCTION payouts_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k creator_kyc%ROWTYPE; d payout_destinations%ROWTYPE; v_min bigint := COALESCE(setting_int('min_payout_xaf'), 5000);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('payout:' || NEW.user_id::text, 0));   -- évite les retraits simultanés
  SELECT * INTO k FROM creator_kyc WHERE id = NEW.kyc_id;
  IF NOT FOUND OR k.user_id <> NEW.user_id OR k.status <> 'approved' THEN
    RAISE EXCEPTION 'Retrait impossible : KYC non validé' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.destination_id IS NOT NULL THEN
    SELECT * INTO d FROM payout_destinations WHERE id = NEW.destination_id;
    IF NOT FOUND OR d.user_id <> NEW.user_id OR d.deleted_at IS NOT NULL OR d.verified_at IS NULL
       OR d.method <> NEW.method OR d.payout_phone IS DISTINCT FROM NEW.payout_phone THEN
      RAISE EXCEPTION 'Le retrait doit partir vers un numéro de retrait vérifié' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.method <> k.payout_method THEN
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
