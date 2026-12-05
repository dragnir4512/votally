-- 030 — Retraits des organisateurs branchés sur Mercy Pay (POST /api/v1/payouts).
-- Additif uniquement : aucune colonne existante n'est supprimée, aucune donnée effacée.
--   1. Traçabilité du retrait chez Mercy Pay : statut brut (requested, approved, processing, paid,
--      failed, rejected, canceled), précision (delayed, pending_processing), code d'échec,
--      commission et montant net réellement appliqués par Mercy Pay, date de la dernière vérification,
--      nombre d'envois (toujours avec la même clé d'idempotence).
--   2. La référence Mercy Pay (po_…) et les montants Mercy Pay ne changent plus une fois connus.
--   3. complete_payout() comptabilise les montants réellement appliqués par Mercy Pay quand ils sont
--      connus (la commission Mercy Pay est de 2 % ; l'arrondi peut différer d'1 FCFA de l'estimation).

ALTER TABLE payouts
  ADD COLUMN provider_status        text CHECK (provider_status IS NULL OR provider_status ~ '^[a-z_]{2,40}$'),
  ADD COLUMN provider_status_detail text CHECK (provider_status_detail IS NULL OR provider_status_detail ~ '^[a-z_]{2,40}$'),
  ADD COLUMN provider_failure_code  text CHECK (provider_failure_code IS NULL OR length(provider_failure_code) <= 80),
  ADD COLUMN provider_fee_xaf       integer CHECK (provider_fee_xaf IS NULL OR provider_fee_xaf >= 0),
  ADD COLUMN provider_net_xaf       integer CHECK (provider_net_xaf IS NULL OR provider_net_xaf > 0),
  ADD COLUMN provider_checked_at    timestamptz,
  ADD COLUMN dispatch_attempts      integer NOT NULL DEFAULT 0 CHECK (dispatch_attempts >= 0),
  ADD COLUMN last_dispatch_at       timestamptz,
  ADD CONSTRAINT payouts_provider_amounts CHECK (
    (provider_fee_xaf IS NULL AND provider_net_xaf IS NULL)
    OR (provider_fee_xaf IS NOT NULL AND provider_net_xaf IS NOT NULL AND provider_fee_xaf + provider_net_xaf = amount_xaf));

CREATE INDEX idx_payouts_pending_provider ON payouts (requested_at) WHERE status IN ('requested','processing');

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
  -- Une fois connue, la référence de l'agrégateur ne peut plus être remplacée (pas de rattachement à un autre retrait).
  IF OLD.provider_reference IS NOT NULL AND NEW.provider_reference IS DISTINCT FROM OLD.provider_reference THEN
    RAISE EXCEPTION 'Référence agrégateur d''un retrait non modifiable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.provider_fee_xaf IS NOT NULL AND (NEW.provider_fee_xaf IS DISTINCT FROM OLD.provider_fee_xaf
       OR NEW.provider_net_xaf IS DISTINCT FROM OLD.provider_net_xaf) THEN
    RAISE EXCEPTION 'Montants appliqués par l''agrégateur non modifiables' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.dispatch_attempts < OLD.dispatch_attempts THEN
    RAISE EXCEPTION 'Compteur d''envois non décroissant' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION complete_payout(
  p_payout uuid,
  p_provider text,
  p_provider_reference text
) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  po payouts%ROWTYPE;
  v_tx uuid;
  v_net integer;
  v_fee integer;
BEGIN
  SELECT * INTO po FROM payouts WHERE id = p_payout FOR UPDATE;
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
     SET status = 'succeeded', provider = p_provider, provider_reference = p_provider_reference, completed_at = now()
   WHERE id = po.id;

  -- Montants réellement appliqués par l'agrégateur s'ils sont connus, sinon ceux annoncés à l'organisateur.
  v_net := COALESCE(po.provider_net_xaf, po.net_xaf);
  v_fee := COALESCE(po.provider_fee_xaf, po.fee_xaf);

  INSERT INTO ledger_transactions (kind, payout_id, description, idempotency_key)
  VALUES ('payout', po.id, 'Retrait ' || po.id, 'payout:' || po.id)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_tx;

  IF v_tx IS NOT NULL THEN
    PERFORM ledger_add(v_tx, ledger_account('LIABILITY:CREATOR:' || po.user_id, 'liability', po.user_id), NULL, 'debit', po.amount_xaf);
    PERFORM ledger_add(v_tx, ledger_account('CLEARING:' || p_provider, 'asset', NULL, p_provider), NULL, 'credit', v_net);
    IF v_fee > 0 THEN
      PERFORM ledger_add(v_tx, ledger_account('LIABILITY:PROVIDER_FEES', 'liability'), NULL, 'credit', v_fee);
    END IF;
  END IF;

  RETURN jsonb_build_object('status', 'completed', 'net_xaf', v_net);
END;
$$;
