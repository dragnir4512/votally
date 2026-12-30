-- 042 — Audit du 20/12, points 4 et 7 (validés par l'organisatrice le 31/12)
--   4. Publication refusée si une catégorie active compte moins de 2 candidats actifs.
--   7. Billets gratuits : une offre peut être à 0 FCFA. Une commande dont le total est nul est confirmée
--      tout de suite, sans paiement ni écriture comptable. Une commande qui mélange gratuit et payant
--      suit le circuit de paiement habituel.
-- Les événements déjà publiés ne sont pas touchés. Retour arrière : db/migrations/down/042_*.down.sql

-- ---------- 4. Catégories complètes avant publication (035 + contrôle des catégories) ----------
CREATE OR REPLACE FUNCTION contests_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_from_session boolean := COALESCE(current_setting('votally.vote_sync', true), '') = 'session'; v_short text;
BEGIN
  IF NEW.status <> OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (
         ('draft','active'), ('draft','archived'),
         ('active','paused'), ('active','closed'),
         ('paused','active'), ('paused','closed'),
         ('closed','archived')) THEN
      RAISE EXCEPTION 'Transition interdite : % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'draft' AND NEW.status = 'active' THEN
      IF NEW.event_mode = 'ticketing_only' THEN
        IF NOT EXISTS (SELECT 1 FROM ticket_types WHERE contest_id = NEW.id AND is_active) THEN
          RAISE EXCEPTION 'Au moins une offre de billet active est requise avant publication' USING ERRCODE = 'check_violation';
        END IF;
        IF NOT NEW.ticketing_enabled THEN
          RAISE EXCEPTION 'Ouvre la billetterie avant de publier l''événement' USING ERRCODE = 'check_violation';
        END IF;
      ELSE
        IF NEW.rules IS NULL OR btrim(NEW.rules) = '' THEN
          RAISE EXCEPTION 'Le règlement du concours est obligatoire avant activation' USING ERRCODE = 'check_violation';
        END IF;
        IF (SELECT count(*) FROM candidates WHERE contest_id = NEW.id AND is_active) < 2 THEN
          RAISE EXCEPTION 'Au moins 2 candidats actifs sont requis avant activation' USING ERRCODE = 'check_violation';
        END IF;
        -- 042 : un classement par catégorie n'a de sens qu'avec au moins 2 candidats dans chacune.
        SELECT string_agg(format('« %s » (%s)', x.name, x.n), ', ' ORDER BY x.sort_order, x.name) INTO v_short
          FROM (SELECT k.name, k.sort_order, count(d.id) AS n
                  FROM event_categories k LEFT JOIN candidates d ON d.category_id = k.id AND d.is_active
                 WHERE k.contest_id = NEW.id AND k.is_active
                 GROUP BY k.id HAVING count(d.id) < 2) x;
        IF v_short IS NOT NULL THEN
          RAISE EXCEPTION 'Chaque catégorie doit compter au moins 2 candidats actifs. À compléter ou à masquer : %', v_short
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;
      IF NEW.ends_at IS NOT NULL AND NEW.ends_at <= now() THEN
        RAISE EXCEPTION 'La date de fin est déjà passée' USING ERRCODE = 'check_violation';
      END IF;
      NEW.activated_at := now();
    END IF;

    IF NEW.status = 'closed' THEN NEW.closed_at := now(); END IF;
  END IF;

  IF OLD.status <> 'draft' AND (
       NEW.slug     IS DISTINCT FROM OLD.slug
    OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
    OR (NOT v_from_session AND (
          NEW.vote_type            IS DISTINCT FROM OLD.vote_type
       OR NEW.vote_price_xaf       IS DISTINCT FROM OLD.vote_price_xaf
       OR NEW.max_choices_per_vote IS DISTINCT FROM OLD.max_choices_per_vote))) THEN
    RAISE EXCEPTION 'Prix, type de vote, nombre de choix, slug et propriétaire sont verrouillés après le lancement'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- ---------- 7. Prix à 0 autorisé ----------
ALTER TABLE ticket_types DROP CONSTRAINT ticket_types_price_xaf_check;
ALTER TABLE ticket_types ADD CONSTRAINT ticket_types_price_xaf_check CHECK (price_xaf >= 0);
ALTER TABLE ticket_orders DROP CONSTRAINT ticket_orders_subtotal_xaf_check;
ALTER TABLE ticket_orders ADD CONSTRAINT ticket_orders_subtotal_xaf_check CHECK (subtotal_xaf >= 0);
ALTER TABLE ticket_order_items DROP CONSTRAINT ticket_order_items_unit_price_xaf_check;
ALTER TABLE ticket_order_items ADD CONSTRAINT ticket_order_items_unit_price_xaf_check CHECK (unit_price_xaf >= 0);

-- Sans paiement, rien ne freine une réservation massive : à défaut de limite choisie par l'organisateur,
-- 10 billets gratuits par numéro de téléphone.
CREATE FUNCTION ticket_max_per_buyer(p_price integer, p_max integer, p_min integer) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(p_max, CASE WHEN p_price = 0 THEN GREATEST(10, p_min) END)
$$;

CREATE OR REPLACE FUNCTION reserve_ticket_inventory_limited(p_ticket_type uuid, p_quantity integer, p_buyer_hash bytea)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE t ticket_types%ROWTYPE; v_bought bigint; v_max integer;
BEGIN
  PERFORM reserve_ticket_inventory(p_ticket_type, p_quantity);   -- verrou, période de vente et stock (023)
  SELECT * INTO t FROM ticket_types WHERE id = p_ticket_type;
  IF p_quantity < t.min_per_order THEN
    RAISE EXCEPTION 'Minimum % billet(s) « % » par commande', t.min_per_order, t.name USING ERRCODE = 'check_violation';
  END IF;
  IF t.max_per_order IS NOT NULL AND p_quantity > t.max_per_order THEN
    RAISE EXCEPTION 'Maximum % billet(s) « % » par commande', t.max_per_order, t.name USING ERRCODE = 'check_violation';
  END IF;
  v_max := ticket_max_per_buyer(t.price_xaf, t.max_per_buyer, t.min_per_order);
  IF v_max IS NOT NULL THEN
    SELECT COALESCE(sum(i.quantity),0) INTO v_bought
      FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
     WHERE i.ticket_type_id = t.id AND o.buyer_phone_hash = p_buyer_hash
       AND (o.status = 'confirmed' OR (o.status = 'pending' AND o.expires_at > now()));
    IF v_bought + p_quantity > v_max THEN
      RAISE EXCEPTION 'Limite de % billet(s) « % » par acheteur atteinte', v_max, t.name USING ERRCODE = 'check_violation';
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ticket_orders_require_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'confirmed' AND OLD.status <> 'confirmed'
     AND NEW.total_xaf > 0   -- 042 : une commande gratuite n'a pas de paiement
     AND NOT EXISTS (SELECT 1 FROM ticket_payments
                      WHERE order_id = NEW.id AND status = 'succeeded' AND amount_xaf = NEW.total_xaf) THEN
    RAISE EXCEPTION 'Commande de billets sans paiement réussi correspondant' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- Confirmation d'une commande gratuite : même émission de billets que confirm_ticket_payment (023).
CREATE FUNCTION confirm_free_ticket_order(p_order uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE o ticket_orders%ROWTYPE; i record; v_token text;
BEGIN
  SELECT * INTO o FROM ticket_orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Commande de billets introuvable' USING ERRCODE = 'check_violation'; END IF;
  IF o.total_xaf <> 0 THEN RAISE EXCEPTION 'Commande payante : un paiement est requis' USING ERRCODE = 'check_violation'; END IF;
  IF o.status = 'confirmed' THEN RETURN; END IF;
  UPDATE ticket_orders SET status = 'confirmed', confirmed_at = now() WHERE id = o.id;
  FOR i IN SELECT id, ticket_type_id, quantity FROM ticket_order_items WHERE order_id = o.id LOOP
    FOR v_token IN SELECT encode(gen_random_bytes(32), 'hex') FROM generate_series(1, i.quantity) LOOP
      INSERT INTO tickets (order_id, order_item_id, ticket_type_id, qr_token, qr_token_hash)
      VALUES (o.id, i.id, i.ticket_type_id, v_token, digest(v_token, 'sha256'));
    END LOOP;
  END LOOP;
END $$;

-- ---------- 7. Annulation de l'événement : billets gratuits annulés (041 + billets gratuits) ----------
CREATE OR REPLACE FUNCTION cancel_event(p_contest uuid, p_actor uuid, p_reason text) RETURNS jsonb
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

  -- 042 : billets gratuits, rien à rembourser : ils sont simplement annulés (refusés à l'entrée).
  UPDATE tickets t SET status = 'cancelled'
    FROM ticket_orders o
   WHERE o.id = t.order_id AND o.contest_id = c.id AND o.status = 'confirmed' AND o.total_xaf = 0 AND t.status = 'valid';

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
