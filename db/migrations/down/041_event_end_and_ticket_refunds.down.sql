-- Retour arrière de 041. Refusé si un événement a été annulé ou un billet remboursé : ces informations
-- (annulation, écritures « ticket_refund ») seraient perdues.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM contests WHERE cancelled_at IS NOT NULL)
     OR EXISTS (SELECT 1 FROM ledger_transactions WHERE kind = 'ticket_refund') THEN
    RAISE EXCEPTION 'Des événements annulés ou des billets remboursés existent : annulation de 041 refusée pour ne pas les perdre';
  END IF;
END $$;

DROP FUNCTION refund_ticket_payment(uuid, uuid, text);
DROP FUNCTION ledger_post_ticket_refund(uuid);
ALTER TABLE ledger_transactions DROP CONSTRAINT ledger_transactions_kind_check;
ALTER TABLE ledger_transactions ADD CONSTRAINT ledger_transactions_kind_check
  CHECK (kind IN ('payment','unallocated','refund','payout','adjustment','ticket_payment'));
DROP FUNCTION cancel_event(uuid, uuid, text);
DROP FUNCTION close_ended_events();
DROP TRIGGER trg_ticket_orders_open_sales ON ticket_orders;
DROP FUNCTION ticket_orders_require_open_sales();
DROP FUNCTION contest_ticket_sales_state(uuid);
DROP FUNCTION ticket_sales_state(text, text, boolean, timestamptz, jsonb);
DROP FUNCTION ticket_event_ended(jsonb);
ALTER TABLE contests DROP COLUMN cancellation_reason, DROP COLUMN cancelled_at;
