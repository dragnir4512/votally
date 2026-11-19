-- 023 — Billetterie : inventaire, commandes, paiements et contrôle d'accès
-- Les commandes/paiements de vote restent inchangés : isolation volontaire pour préserver le flux existant.
-- Le moteur applicatif et le fournisseur NotchPay sont partagés ; les règles métier et écritures restent séparées.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE ticket_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL REFERENCES contests(id),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description text,
  price_xaf integer NOT NULL CHECK (price_xaf > 0),
  capacity integer CHECK (capacity IS NULL OR capacity > 0),
  sales_start_at timestamptz,
  sales_end_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, contest_id),
  CHECK (sales_end_at IS NULL OR sales_start_at IS NULL OR sales_end_at > sales_start_at)
);
CREATE INDEX idx_ticket_types_contest ON ticket_types(contest_id, is_active);
CREATE TRIGGER trg_ticket_types_updated BEFORE UPDATE ON ticket_types
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION ticket_types_guard_update() RETURNS trigger LANGUAGE plpgsql AS $ticket_types_guard$
DECLARE v_used bigint;
BEGIN
  IF NEW.id <> OLD.id OR NEW.contest_id <> OLD.contest_id THEN
    RAISE EXCEPTION 'Identité du type de billet immuable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.capacity IS NOT NULL THEN
    SELECT COALESCE(sum(i.quantity),0) INTO v_used
      FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
     WHERE i.ticket_type_id = OLD.id
       AND (o.status IN ('pending','confirmed') OR (o.status = 'expired' AND o.expires_at > now() - interval '15 minutes'))
       AND (o.status = 'confirmed' OR o.expires_at > now() - interval '15 minutes');
    IF v_used > NEW.capacity THEN
      RAISE EXCEPTION 'La capacité ne peut pas être inférieure aux places déjà réservées ou vendues' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $ticket_types_guard$;
CREATE TRIGGER trg_ticket_types_guard BEFORE UPDATE ON ticket_types
  FOR EACH ROW EXECUTE FUNCTION ticket_types_guard_update();
CREATE TABLE ticket_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE DEFAULT 'TK-' || upper(encode(gen_random_bytes(16), 'hex')),
  contest_id uuid NOT NULL REFERENCES contests(id),
  buyer_name text NOT NULL CHECK (length(btrim(buyer_name)) BETWEEN 1 AND 120),
  buyer_phone_hash bytea NOT NULL,
  buyer_phone_masked text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','expired','cancelled','refunded')),
  subtotal_xaf integer NOT NULL CHECK (subtotal_xaf > 0),
  fee_xaf integer NOT NULL DEFAULT 0 CHECK (fee_xaf >= 0),
  total_xaf integer NOT NULL CHECK (total_xaf = subtotal_xaf + fee_xaf),
  commission_rate_bps smallint NOT NULL DEFAULT 500 CHECK (commission_rate_bps = 500),
  commission_xaf integer NOT NULL CHECK (commission_xaf = ((subtotal_xaf::bigint * 500 + 5000) / 10000)),
  creator_net_xaf integer NOT NULL CHECK (creator_net_xaf = subtotal_xaf - commission_xaf),
  idempotency_key text UNIQUE,
  expires_at timestamptz NOT NULL,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, contest_id)
);
CREATE INDEX idx_ticket_orders_contest_status ON ticket_orders(contest_id, status, created_at DESC);
CREATE INDEX idx_ticket_orders_expiry ON ticket_orders(expires_at) WHERE status = 'pending';
CREATE TRIGGER trg_ticket_orders_updated BEFORE UPDATE ON ticket_orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION ticket_orders_guard_update() RETURNS trigger LANGUAGE plpgsql AS $ticket_orders_guard$
BEGIN
  IF NEW.contest_id <> OLD.contest_id OR NEW.buyer_name <> OLD.buyer_name
     OR NEW.buyer_phone_hash IS DISTINCT FROM OLD.buyer_phone_hash
     OR NEW.buyer_phone_masked <> OLD.buyer_phone_masked
     OR NEW.subtotal_xaf <> OLD.subtotal_xaf OR NEW.fee_xaf <> OLD.fee_xaf
     OR NEW.total_xaf <> OLD.total_xaf OR NEW.commission_rate_bps <> OLD.commission_rate_bps
     OR NEW.commission_xaf <> OLD.commission_xaf OR NEW.creator_net_xaf <> OLD.creator_net_xaf THEN
    RAISE EXCEPTION 'Les données et montants de commande sont immuables' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (
    ('pending','confirmed'), ('pending','expired'), ('pending','cancelled'),
    ('expired','confirmed'), ('confirmed','refunded')) THEN
    RAISE EXCEPTION 'Transition de commande de billets interdite : % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'confirmed' THEN NEW.confirmed_at := COALESCE(NEW.confirmed_at, now()); END IF;
  RETURN NEW;
END $ticket_orders_guard$;
CREATE TRIGGER trg_ticket_orders_guard BEFORE UPDATE ON ticket_orders
  FOR EACH ROW EXECUTE FUNCTION ticket_orders_guard_update();
CREATE TRIGGER trg_ticket_orders_no_delete BEFORE DELETE ON ticket_orders
  FOR EACH ROW EXECUTE FUNCTION block_mutation();

CREATE TABLE ticket_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  contest_id uuid NOT NULL,
  ticket_type_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  unit_price_xaf integer NOT NULL CHECK (unit_price_xaf > 0),
  line_total_xaf integer NOT NULL CHECK (line_total_xaf = quantity * unit_price_xaf),
  FOREIGN KEY (order_id, contest_id) REFERENCES ticket_orders(id, contest_id),
  FOREIGN KEY (ticket_type_id, contest_id) REFERENCES ticket_types(id, contest_id)
);
CREATE INDEX idx_ticket_order_items_order ON ticket_order_items(order_id);
CREATE TRIGGER trg_ticket_order_items_no_mutation BEFORE UPDATE OR DELETE ON ticket_order_items
  FOR EACH ROW EXECUTE FUNCTION block_mutation();

CREATE FUNCTION ticket_order_items_check_total() RETURNS trigger LANGUAGE plpgsql AS $ticket_items_total$
DECLARE v_order uuid; v_expected integer; v_actual bigint; v_count integer;
BEGIN
  IF TG_TABLE_NAME = 'ticket_orders' THEN v_order := NEW.id; ELSE v_order := NEW.order_id; END IF;
  SELECT subtotal_xaf INTO v_expected FROM ticket_orders WHERE id = v_order;
  SELECT COALESCE(sum(line_total_xaf),0), count(*) INTO v_actual, v_count
    FROM ticket_order_items WHERE order_id = v_order;
  IF v_count < 1 OR v_actual <> v_expected THEN
    RAISE EXCEPTION 'Lignes de billets incohérentes avec le sous-total de la commande' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END $ticket_items_total$;
CREATE CONSTRAINT TRIGGER ctrg_ticket_items_total_order
  AFTER INSERT ON ticket_orders DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ticket_order_items_check_total();
CREATE CONSTRAINT TRIGGER ctrg_ticket_items_total_item
  AFTER INSERT ON ticket_order_items DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ticket_order_items_check_total();


-- Paiements de billets isolés des paiements de votes. Le fournisseur et le webhook sont mutualisés.
CREATE TABLE ticket_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES ticket_orders(id),
  provider text NOT NULL,
  method text NOT NULL CHECK (method IN ('mtn_momo','orange_money','card')),
  provider_reference text,
  status text NOT NULL DEFAULT 'initiated'
    CHECK (status IN ('initiated','pending','succeeded','failed','expired','refunded')),
  amount_xaf integer NOT NULL CHECK (amount_xaf > 0),
  fee_xaf integer NOT NULL DEFAULT 0 CHECK (fee_xaf >= 0),
  currency char(3) NOT NULL DEFAULT 'XAF' CHECK (currency = 'XAF'),
  payer_phone_masked text,
  authorization_url text,
  failure_reason text,
  needs_refund boolean NOT NULL DEFAULT false,
  raw_response jsonb,
  initiated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider, provider_reference)
);
CREATE UNIQUE INDEX uq_ticket_payment_one_success ON ticket_payments(order_id) WHERE status = 'succeeded';
CREATE INDEX idx_ticket_payments_order ON ticket_payments(order_id);
CREATE TRIGGER trg_ticket_payments_updated BEFORE UPDATE ON ticket_payments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION ticket_payments_check_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o ticket_orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM ticket_orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Commande de billets introuvable'; END IF;
  IF NEW.amount_xaf <> o.total_xaf OR NEW.fee_xaf <> o.fee_xaf THEN
    RAISE EXCEPTION 'Montant du paiement différent du total de la commande' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ticket_payments_check BEFORE INSERT ON ticket_payments
  FOR EACH ROW EXECUTE FUNCTION ticket_payments_check_insert();

CREATE FUNCTION ticket_payments_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_id <> OLD.order_id OR NEW.amount_xaf <> OLD.amount_xaf
     OR NEW.fee_xaf <> OLD.fee_xaf OR NEW.provider <> OLD.provider THEN
    RAISE EXCEPTION 'Commande, montant et agrégateur du paiement non modifiables' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (
    ('initiated','pending'), ('initiated','succeeded'), ('initiated','failed'), ('initiated','expired'),
    ('pending','succeeded'), ('pending','failed'), ('pending','expired'),
    ('expired','succeeded'), ('succeeded','refunded')) THEN
    RAISE EXCEPTION 'Transition de paiement de billet interdite : % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ticket_payments_guard BEFORE UPDATE ON ticket_payments
  FOR EACH ROW EXECUTE FUNCTION ticket_payments_guard_update();
CREATE TRIGGER trg_ticket_payments_no_delete BEFORE DELETE ON ticket_payments
  FOR EACH ROW EXECUTE FUNCTION block_mutation();

CREATE FUNCTION ticket_orders_require_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'confirmed' AND OLD.status <> 'confirmed'
     AND NOT EXISTS (SELECT 1 FROM ticket_payments
                      WHERE order_id = NEW.id AND status = 'succeeded' AND amount_xaf = NEW.total_xaf) THEN
    RAISE EXCEPTION 'Commande de billets sans paiement réussi correspondant' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ticket_orders_require_payment BEFORE UPDATE OF status ON ticket_orders
  FOR EACH ROW EXECUTE FUNCTION ticket_orders_require_payment();

-- Un billet individuel par unité achetée. Le jeton aléatoire ne contient aucune donnée personnelle.
CREATE TABLE tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES ticket_orders(id),
  order_item_id uuid NOT NULL REFERENCES ticket_order_items(id),
  ticket_type_id uuid NOT NULL REFERENCES ticket_types(id),
  ticket_code text NOT NULL UNIQUE DEFAULT 'VTL-' || upper(encode(gen_random_bytes(8), 'hex')),
  qr_token text NOT NULL UNIQUE,
  qr_token_hash bytea NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','checked_in','cancelled','refunded')),
  checked_in_at timestamptz,
  checked_in_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'checked_in') = (checked_in_at IS NOT NULL))
);
CREATE INDEX idx_tickets_order ON tickets(order_id);
CREATE INDEX idx_tickets_type_status ON tickets(ticket_type_id, status);

-- Contrôle de capacité sous verrou : empêche les ventes concurrentes au-delà du quota.
CREATE FUNCTION reserve_ticket_inventory(p_ticket_type uuid, p_quantity integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE t ticket_types%ROWTYPE; v_reserved bigint;
BEGIN
  UPDATE ticket_orders SET status = 'expired' WHERE status = 'pending' AND expires_at < now();
  IF p_quantity < 1 OR p_quantity > 100 THEN RAISE EXCEPTION 'Quantité de billets invalide'; END IF;
  SELECT * INTO t FROM ticket_types WHERE id = p_ticket_type AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Type de billet indisponible' USING ERRCODE = 'check_violation'; END IF;
  IF (t.sales_start_at IS NOT NULL AND now() < t.sales_start_at)
     OR (t.sales_end_at IS NOT NULL AND now() >= t.sales_end_at) THEN
    RAISE EXCEPTION 'Vente de ce billet fermée' USING ERRCODE = 'check_violation';
  END IF;
  IF t.capacity IS NOT NULL THEN
    SELECT COALESCE(sum(i.quantity),0) INTO v_reserved
      FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
     WHERE i.ticket_type_id = t.id AND (o.status IN ('pending','confirmed') OR (o.status = 'expired' AND o.expires_at > now() - interval '15 minutes'))
       AND (o.status = 'confirmed' OR o.expires_at > now() - interval '15 minutes');
    IF v_reserved + p_quantity > t.capacity THEN
      RAISE EXCEPTION 'Stock insuffisant pour ce type de billet' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
END $$;

-- Ledger : on étend le journal existant sans changer les écritures de vote.
ALTER TABLE ledger_transactions
  ADD COLUMN ticket_order_id uuid REFERENCES ticket_orders(id);
ALTER TABLE ledger_transactions
  DROP CONSTRAINT ledger_transactions_kind_check;
ALTER TABLE ledger_transactions
  ADD CONSTRAINT ledger_transactions_kind_check
  CHECK (kind IN ('payment','unallocated','refund','payout','adjustment','ticket_payment'));
CREATE UNIQUE INDEX uq_ledger_ticket_order ON ledger_transactions(ticket_order_id)
  WHERE ticket_order_id IS NOT NULL AND kind = 'ticket_payment';

CREATE FUNCTION ledger_post_ticket_payment(p_payment uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE pay ticket_payments%ROWTYPE; o ticket_orders%ROWTYPE; v_owner uuid; v_tx uuid;
BEGIN
  SELECT * INTO pay FROM ticket_payments WHERE id = p_payment;
  IF NOT FOUND OR pay.status <> 'succeeded' THEN RAISE EXCEPTION 'Paiement de billet non réussi'; END IF;
  SELECT * INTO o FROM ticket_orders WHERE id = pay.order_id;
  SELECT owner_id INTO v_owner FROM contests WHERE id = o.contest_id;
  INSERT INTO ledger_transactions(kind, ticket_order_id, payment_id, contest_id, description, idempotency_key)
  VALUES ('ticket_payment', o.id, NULL, o.contest_id, 'Billetterie ' || o.reference, 'ticket-payment:' || pay.id)
  ON CONFLICT(idempotency_key) DO NOTHING RETURNING id INTO v_tx;
  IF v_tx IS NULL THEN
    SELECT id INTO v_tx FROM ledger_transactions WHERE idempotency_key = 'ticket-payment:' || pay.id;
    RETURN v_tx;
  END IF;
  PERFORM ledger_add(v_tx, ledger_account('CLEARING:' || pay.provider, 'asset', NULL, pay.provider), o.contest_id, 'debit', pay.amount_xaf);
  PERFORM ledger_add(v_tx, ledger_account('LIABILITY:CREATOR:' || v_owner, 'liability', v_owner), o.contest_id, 'credit', o.creator_net_xaf);
  PERFORM ledger_add(v_tx, ledger_account('REVENUE:COMMISSION:TICKETING', 'revenue'), o.contest_id, 'credit', o.commission_xaf);
  PERFORM ledger_add(v_tx, ledger_account('LIABILITY:PROVIDER_FEES', 'liability'), o.contest_id, 'credit', o.fee_xaf);
  RETURN v_tx;
END $$;

CREATE FUNCTION confirm_ticket_payment(p_payment uuid, p_provider_reference text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pay ticket_payments%ROWTYPE; o ticket_orders%ROWTYPE; i record; v_token text; v_tx uuid;
BEGIN
  SELECT * INTO pay FROM ticket_payments WHERE id = p_payment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paiement de billet introuvable'; END IF;
  SELECT * INTO o FROM ticket_orders WHERE id = pay.order_id FOR UPDATE;
  IF pay.status = 'succeeded' AND o.status = 'confirmed' THEN
    RETURN jsonb_build_object('status','already_confirmed','reference',o.reference);
  END IF;
  IF pay.status = 'succeeded' AND pay.needs_refund THEN
    RETURN jsonb_build_object('status','needs_refund','reference',o.reference);
  END IF;
  IF pay.status NOT IN ('initiated','pending','expired','succeeded') THEN
    RAISE EXCEPTION 'Paiement non confirmable';
  END IF;

  -- Un paiement arrivé après l'expiration doit suivre la règle de grâce, même si le job
  -- d'expiration n'a pas encore été exécuté.
  UPDATE ticket_orders SET status = 'expired'
   WHERE id = o.id AND status = 'pending' AND expires_at < now();
  SELECT * INTO o FROM ticket_orders WHERE id = pay.order_id FOR UPDATE;

  -- Une commande annulée ou expirée depuis plus de 15 minutes n'a plus de stock réservé.
  -- L'argent encaissé est donc placé dans la dette de remboursement, sans émettre de billet.
  IF o.status = 'cancelled' OR (o.status = 'expired' AND o.expires_at < now() - interval '15 minutes') THEN
    UPDATE ticket_payments SET status='succeeded', needs_refund=true,
      provider_reference=COALESCE(p_provider_reference,provider_reference), completed_at=now()
      WHERE id=pay.id;
    INSERT INTO ledger_transactions(kind, ticket_order_id, contest_id, description, idempotency_key)
    VALUES ('unallocated', o.id, o.contest_id, 'Paiement tardif à rembourser ' || o.reference,
      'ticket-unallocated:' || pay.id)
    ON CONFLICT(idempotency_key) DO NOTHING;
    SELECT id INTO v_tx FROM ledger_transactions WHERE idempotency_key='ticket-unallocated:' || pay.id;
    PERFORM ledger_add(v_tx, ledger_account('CLEARING:' || pay.provider, 'asset', NULL, pay.provider),
      o.contest_id, 'debit', pay.amount_xaf);
    PERFORM ledger_add(v_tx, ledger_account('LIABILITY:REFUNDS_DUE', 'liability'),
      o.contest_id, 'credit', pay.amount_xaf);
    RETURN jsonb_build_object('status','needs_refund','reference',o.reference);
  END IF;

  IF o.status = 'refunded' THEN
    RAISE EXCEPTION 'Commande déjà remboursée : paiement tardif à examiner';
  END IF;

  UPDATE ticket_payments SET status='succeeded', provider_reference=COALESCE(p_provider_reference,provider_reference),
    completed_at=now() WHERE id=pay.id;
  UPDATE ticket_orders SET status='confirmed', confirmed_at=now()
    WHERE id=o.id AND status IN ('pending','expired');
  IF NOT EXISTS (SELECT 1 FROM tickets WHERE order_id=o.id) THEN
    FOR i IN SELECT id, ticket_type_id, quantity FROM ticket_order_items WHERE order_id=o.id LOOP
      FOR v_token IN SELECT encode(gen_random_bytes(32),'hex') FROM generate_series(1,i.quantity) LOOP
        INSERT INTO tickets(order_id, order_item_id, ticket_type_id, qr_token, qr_token_hash)
        VALUES (o.id, i.id, i.ticket_type_id, v_token, digest(v_token,'sha256'));
      END LOOP;
    END LOOP;
  END IF;
  PERFORM ledger_post_ticket_payment(pay.id);
  RETURN jsonb_build_object('status','confirmed','reference',o.reference);
END $$;
CREATE FUNCTION check_in_ticket(p_token_hash bytea, p_actor uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t tickets%ROWTYPE; o ticket_orders%ROWTYPE;
BEGIN
  SELECT * INTO t FROM tickets WHERE qr_token_hash=p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF t.status='checked_in' THEN RETURN jsonb_build_object('status','already_used','ticketCode',t.ticket_code); END IF;
  IF t.status<>'valid' THEN RETURN jsonb_build_object('status','invalidated','ticketCode',t.ticket_code); END IF;
  SELECT * INTO o FROM ticket_orders WHERE id=t.order_id;
  IF o.status<>'confirmed' THEN RETURN jsonb_build_object('status','payment_not_confirmed'); END IF;
  UPDATE tickets SET status='checked_in', checked_in_at=now(), checked_in_by=p_actor WHERE id=t.id;
  RETURN jsonb_build_object('status','checked_in','ticketCode',t.ticket_code);
END $$;

CREATE FUNCTION expire_pending_ticket_orders() RETURNS integer LANGUAGE sql AS $$
  WITH x AS (
    UPDATE ticket_orders SET status='expired'
     WHERE status='pending' AND expires_at < now()
    RETURNING 1
  ) SELECT count(*)::integer FROM x
$$;
