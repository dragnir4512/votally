-- Retour arrière de 030. Refuse s'il ferait perdre la trace d'un retrait envoyé à Mercy Pay.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM payouts WHERE provider_status IS NOT NULL OR provider_fee_xaf IS NOT NULL OR dispatch_attempts > 0) THEN
    RAISE EXCEPTION 'Retour arrière 030 refusé : des retraits portent déjà une trace Mercy Pay';
  END IF;
END $$;

-- Version 006 du garde-fou.
CREATE OR REPLACE FUNCTION payouts_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id <> OLD.user_id OR NEW.amount_xaf <> OLD.amount_xaf OR NEW.fee_xaf <> OLD.fee_xaf
     OR NEW.net_xaf <> OLD.net_xaf OR NEW.kyc_id <> OLD.kyc_id THEN
    RAISE EXCEPTION 'Montants et bénéficiaire d''un retrait non modifiables' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (
       ('requested','processing'), ('requested','cancelled'), ('requested','failed'),
       ('processing','succeeded'), ('processing','failed')) THEN
    RAISE EXCEPTION 'Transition de retrait interdite : % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- Version 022 de complete_payout.
CREATE OR REPLACE FUNCTION complete_payout(
  p_payout uuid,
  p_provider text,
  p_provider_reference text
) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  po payouts%ROWTYPE;
  v_tx uuid;
BEGIN
  SELECT * INTO po
    FROM payouts
   WHERE id = p_payout
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Retrait introuvable';
  END IF;

  IF po.status = 'succeeded' THEN
    RETURN jsonb_build_object('status', 'already_completed');
  END IF;

  IF po.status = 'requested' THEN
    UPDATE payouts SET status = 'processing' WHERE id = po.id;
  END IF;

  UPDATE payouts
     SET status = 'succeeded',
         provider = p_provider,
         provider_reference = p_provider_reference,
         completed_at = now()
   WHERE id = po.id;

  INSERT INTO ledger_transactions (kind, payout_id, description, idempotency_key)
  VALUES ('payout', po.id, 'Retrait ' || po.id, 'payout:' || po.id)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_tx;

  IF v_tx IS NOT NULL THEN
    -- Débit du solde créateur : montant brut demandé.
    PERFORM ledger_add(
      v_tx,
      ledger_account('LIABILITY:CREATOR:' || po.user_id, 'liability', po.user_id),
      NULL,
      'debit',
      po.amount_xaf
    );

    -- Sortie de trésorerie : seul le montant net est transféré au bénéficiaire.
    PERFORM ledger_add(
      v_tx,
      ledger_account('CLEARING:' || p_provider, 'asset', NULL, p_provider),
      NULL,
      'credit',
      po.net_xaf
    );

    -- Les frais retenus restent identifiés comme montant dû au prestataire.
    PERFORM ledger_add(
      v_tx,
      ledger_account('LIABILITY:PROVIDER_FEES', 'liability'),
      NULL,
      'credit',
      po.fee_xaf
    );
  END IF;

  RETURN jsonb_build_object('status', 'completed', 'net_xaf', po.net_xaf);
END;
$$;

DROP INDEX idx_payouts_pending_provider;
ALTER TABLE payouts DROP CONSTRAINT payouts_provider_amounts,
  DROP COLUMN provider_status, DROP COLUMN provider_status_detail, DROP COLUMN provider_failure_code,
  DROP COLUMN provider_fee_xaf, DROP COLUMN provider_net_xaf, DROP COLUMN provider_checked_at,
  DROP COLUMN dispatch_attempts, DROP COLUMN last_dispatch_at;
