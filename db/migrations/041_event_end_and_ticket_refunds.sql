-- 041 — Audit du 20/12 (points validés par l'organisatrice : 1, 5, 6, 8)
--   1. Clôture automatique : à la date de fin, les votes se ferment ET l'événement passe « clos »
--      (les résultats « dévoilés à la clôture » deviennent visibles). Billetterie seule : clos le
--      lendemain du jour de l'événement.
--   5. Événement avec vote : mettre les votes en pause ou clore l'événement n'arrête plus la billetterie.
--      Billetterie seule : la pause et la clôture arrêtent toujours la vente (inchangé).
--   6. La vente des billets s'arrête d'elle-même à la fin du jour de l'événement (heure de Douala).
--   8. Annulation d'un événement : ventes arrêtées, commandes en attente annulées, billets payés marqués
--      « à rembourser », retraits de l'événement gelés. Le remboursement est enregistré par l'administration
--      APRÈS le renvoi de l'argent chez l'agrégateur (même principe que refund_payment pour les votes) :
--      écriture inverse dans le journal, commande et billets « remboursés ».
-- Additive : aucune table ni écriture existante n'est modifiée. Retour arrière : down/041.

-- ---------- Annulation ----------
ALTER TABLE contests
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancellation_reason text CHECK (cancellation_reason IS NULL OR length(cancellation_reason) <= 500);

-- ---------- 6. Fin de l'événement (date des réglages des billets, 033) ----------
-- Vrai quand le jour de l'événement est passé à Douala (la vente reste ouverte toute la journée).
CREATE FUNCTION ticket_event_ended(p_settings jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_settings #>> '{event,date}' ~ '^\d{4}-\d{2}-\d{2}$'
    THEN now() >= (((p_settings #>> '{event,date}')::date + 1)::timestamp AT TIME ZONE 'Africa/Douala')
    ELSE false END
$$;

-- ---------- 5 + 6 + 8. État de la vente des billets d'un événement ----------
--   open      : billets en vente
--   paused    : billetterie seule mise en pause
--   ended     : événement passé, clos (billetterie seule) ou archivé
--   cancelled : événement annulé
--   disabled  : billetterie désactivée par l'organisateur
--   draft     : événement non publié
CREATE FUNCTION ticket_sales_state(p_mode text, p_status text, p_enabled boolean, p_cancelled timestamptz, p_settings jsonb)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_status = 'draft' THEN 'draft'
    WHEN p_cancelled IS NOT NULL THEN 'cancelled'
    WHEN NOT COALESCE(p_enabled, false) THEN 'disabled'
    WHEN p_status = 'archived' OR ticket_event_ended(p_settings) THEN 'ended'
    WHEN p_mode = 'ticketing_only' AND p_status = 'closed' THEN 'ended'
    WHEN p_mode = 'ticketing_only' AND p_status = 'paused' THEN 'paused'
    ELSE 'open' END
$$;

CREATE FUNCTION contest_ticket_sales_state(p_contest uuid) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT ticket_sales_state(event_mode, status, ticketing_enabled, cancelled_at, ticket_settings) FROM contests WHERE id = p_contest
$$;

-- Dernier rempart : aucune nouvelle commande de billets quand la vente est fermée.
CREATE FUNCTION ticket_orders_require_open_sales() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_state text := contest_ticket_sales_state(NEW.contest_id);
BEGIN
  IF v_state IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'La vente de billets de cet événement est fermée (%)', COALESCE(v_state, 'inconnu') USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ticket_orders_open_sales BEFORE INSERT ON ticket_orders
  FOR EACH ROW EXECUTE FUNCTION ticket_orders_require_open_sales();

-- ---------- 1. Clôture automatique (appelée chaque minute par l'API) ----------
CREATE FUNCTION close_ended_events() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v_n integer := 0; v_k integer;
BEGIN
  -- Événements avec vote : la date de fin est celle de la session principale (synchronisée sur contests).
  UPDATE contests SET status = 'closed'
   WHERE event_mode = 'voting' AND status IN ('active','paused') AND ends_at IS NOT NULL AND ends_at <= now();
  GET DIAGNOSTICS v_k = ROW_COUNT; v_n := v_n + v_k;

  -- Sessions secondaires dont la date de fermeture est passée.
  UPDATE voting_sessions SET status = 'closed'
   WHERE status IN ('open','paused') AND ends_at IS NOT NULL AND ends_at <= now();
  GET DIAGNOSTICS v_k = ROW_COUNT; v_n := v_n + v_k;

  -- Billetterie seule : close le lendemain du jour de l'événement.
  UPDATE contests SET status = 'closed'
   WHERE event_mode = 'ticketing_only' AND status IN ('active','paused') AND ticket_event_ended(ticket_settings);
  GET DIAGNOSTICS v_k = ROW_COUNT; v_n := v_n + v_k;
  RETURN v_n;
END $$;

-- ---------- 8. Annulation de l'événement ----------
CREATE FUNCTION cancel_event(p_contest uuid, p_actor uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE c contests%ROWTYPE; v_flagged integer; v_pending integer;
BEGIN
  SELECT * INTO c FROM contests WHERE id = p_contest FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Événement introuvable' USING ERRCODE = 'check_violation'; END IF;
  IF c.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Cet événement est déjà annulé' USING ERRCODE = 'check_violation'; END IF;
  IF c.status NOT IN ('active','paused','closed') THEN
    RAISE EXCEPTION 'Seul un événement publié peut être annulé' USING ERRCODE = 'check_violation';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Indique la raison de l''annulation' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE contests SET cancelled_at = now(), cancellation_reason = btrim(p_reason),
         status = CASE WHEN status IN ('active','paused') THEN 'closed' ELSE status END
   WHERE id = c.id;

  -- Commandes en attente : annulées (un paiement qui arriverait ensuite part en remboursement, cf. 023).
  UPDATE ticket_orders SET status = 'cancelled' WHERE contest_id = c.id AND status = 'pending';
  GET DIAGNOSTICS v_pending = ROW_COUNT;

  -- Billets payés : à rembourser.
  UPDATE ticket_payments p SET needs_refund = true
    FROM ticket_orders o
   WHERE o.id = p.order_id AND o.contest_id = c.id AND o.status = 'confirmed' AND p.status = 'succeeded' AND NOT p.needs_refund;
  GET DIAGNOSTICS v_flagged = ROW_COUNT;

  -- L'argent des billets doit rester disponible pour les remboursements : retraits de l'événement gelés.
  IF v_flagged > 0 AND c.payout_frozen_at IS NULL THEN
    UPDATE contests SET payout_frozen_at = now(), payout_frozen_reason = 'Événement annulé : remboursement des billets en cours'
     WHERE id = c.id;
  END IF;

  INSERT INTO audit_logs (actor_user_id, actor_type, action, object_type, object_id, after_data)
  VALUES (p_actor, CASE WHEN p_actor IS NULL THEN 'system' ELSE 'user' END, 'contest.cancel', 'contests', c.id::text,
          jsonb_build_object('reason', btrim(p_reason), 'ticketPaymentsToRefund', v_flagged, 'pendingOrdersCancelled', v_pending));
  RETURN jsonb_build_object('ticketPaymentsToRefund', v_flagged, 'pendingOrdersCancelled', v_pending);
END $$;

-- ---------- 8. Remboursement d'un paiement de billets ----------
ALTER TABLE ledger_transactions DROP CONSTRAINT ledger_transactions_kind_check;
ALTER TABLE ledger_transactions ADD CONSTRAINT ledger_transactions_kind_check
  CHECK (kind IN ('payment','unallocated','refund','payout','adjustment','ticket_payment','ticket_refund'));

-- Écriture inverse de la comptabilisation d'origine (ledger_post_ticket_payment ou paiement tardif « à rembourser »).
CREATE FUNCTION ledger_post_ticket_refund(p_payment uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE pay ticket_payments%ROWTYPE; o ticket_orders%ROWTYPE; v_owner uuid; v_tx uuid; v_unalloc boolean;
BEGIN
  SELECT * INTO pay FROM ticket_payments WHERE id = p_payment;
  IF NOT FOUND OR pay.status <> 'refunded' THEN RAISE EXCEPTION 'Paiement de billet % non remboursé', p_payment; END IF;
  SELECT * INTO o FROM ticket_orders WHERE id = pay.order_id;
  SELECT owner_id INTO v_owner FROM contests WHERE id = o.contest_id;
  v_unalloc := EXISTS (SELECT 1 FROM ledger_transactions WHERE idempotency_key = 'ticket-unallocated:' || pay.id);

  INSERT INTO ledger_transactions (kind, ticket_order_id, contest_id, description, idempotency_key)
  VALUES ('ticket_refund', o.id, o.contest_id, 'Remboursement billetterie ' || o.reference, 'ticket-refund:' || pay.id)
  ON CONFLICT (idempotency_key) DO NOTHING RETURNING id INTO v_tx;
  IF v_tx IS NULL THEN
    SELECT id INTO v_tx FROM ledger_transactions WHERE idempotency_key = 'ticket-refund:' || pay.id;
    RETURN v_tx;
  END IF;

  IF v_unalloc THEN
    PERFORM ledger_add(v_tx, ledger_account('LIABILITY:REFUNDS_DUE', 'liability'), o.contest_id, 'debit', pay.amount_xaf);
  ELSE
    PERFORM ledger_add(v_tx, ledger_account('LIABILITY:CREATOR:' || v_owner, 'liability', v_owner), o.contest_id, 'debit', o.creator_net_xaf);
    PERFORM ledger_add(v_tx, ledger_account('REVENUE:COMMISSION:TICKETING', 'revenue'),               o.contest_id, 'debit', o.commission_xaf);
    PERFORM ledger_add(v_tx, ledger_account('LIABILITY:PROVIDER_FEES', 'liability'),                  o.contest_id, 'debit', o.fee_xaf);
  END IF;
  PERFORM ledger_add(v_tx, ledger_account('CLEARING:' || pay.provider, 'asset', NULL, pay.provider), o.contest_id, 'credit', pay.amount_xaf);
  RETURN v_tx;
END $$;

-- À appeler APRÈS avoir renvoyé l'argent à l'acheteur chez l'agrégateur.
CREATE FUNCTION refund_ticket_payment(p_payment uuid, p_actor uuid, p_reason text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE pay ticket_payments%ROWTYPE; o ticket_orders%ROWTYPE; c contests%ROWTYPE; v_tx uuid;
BEGIN
  SELECT * INTO pay FROM ticket_payments WHERE id = p_payment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paiement de billet introuvable' USING ERRCODE = 'check_violation'; END IF;

  IF pay.status = 'refunded' THEN
    IF EXISTS (SELECT 1 FROM ledger_transactions WHERE idempotency_key = 'ticket-refund:' || pay.id) THEN
      RETURN ledger_post_ticket_refund(pay.id);
    END IF;
    RAISE EXCEPTION 'Remboursement déjà marqué mais écriture comptable absente' USING ERRCODE = 'check_violation';
  END IF;
  IF pay.status <> 'succeeded' THEN
    RAISE EXCEPTION 'Seul un paiement confirmé peut être remboursé (statut : %)', pay.status USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ledger_transactions
                  WHERE idempotency_key IN ('ticket-payment:' || pay.id, 'ticket-unallocated:' || pay.id)) THEN
    RAISE EXCEPTION 'Aucune écriture d''encaissement correspondante : remboursement bloqué' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO o FROM ticket_orders WHERE id = pay.order_id FOR UPDATE;
  -- Hors annulation, seuls les paiements signalés « à rembourser » (paiement tardif) le sont.
  SELECT * INTO c FROM contests WHERE id = o.contest_id FOR UPDATE;
  IF NOT pay.needs_refund AND c.cancelled_at IS NULL THEN
    RAISE EXCEPTION 'Ce paiement n''est pas à rembourser (événement non annulé)' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE ticket_payments SET status = 'refunded', needs_refund = false WHERE id = pay.id;
  IF o.status = 'confirmed' THEN
    UPDATE tickets SET status = 'refunded' WHERE order_id = o.id AND status = 'valid';
    UPDATE ticket_orders SET status = 'refunded' WHERE id = o.id;
  END IF;
  v_tx := ledger_post_ticket_refund(pay.id);

  INSERT INTO audit_logs (actor_user_id, actor_type, action, object_type, object_id, after_data)
  VALUES (p_actor, CASE WHEN p_actor IS NULL THEN 'system' ELSE 'user' END, 'ticket_payment.refund', 'ticket_payments', pay.id::text,
          jsonb_build_object('reason', p_reason, 'orderReference', o.reference, 'amountXaf', pay.amount_xaf));

  -- Tous les billets de l'événement annulé sont remboursés : le gel posé par cancel_event est levé.
  IF c.cancelled_at IS NOT NULL AND c.payout_frozen_reason = 'Événement annulé : remboursement des billets en cours'
     AND NOT EXISTS (SELECT 1 FROM ticket_payments p JOIN ticket_orders x ON x.id = p.order_id
                      WHERE x.contest_id = c.id AND p.needs_refund) THEN
    UPDATE contests SET payout_frozen_at = NULL, payout_frozen_reason = NULL WHERE id = c.id;
  END IF;
  RETURN v_tx;
END $$;
