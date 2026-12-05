-- 028 — Phase 4 : billetterie facultative par événement
-- Additive uniquement. Étend le socle 023 (types de billets, commandes, paiements, billets, check-in)
-- sans toucher aux tables et écritures du vote.
--   * contests.ticketing_enabled : interrupteur de la billetterie (vente publique), par événement ;
--   * ticket_types : conditions d'accès, visibilité, limites d'achat, fenêtre d'accès, ordre d'affichage ;
--   * ticket_orders.buyer_email : information facultative de l'acheteur (liste et export) ;
--   * check_in_ticket : refuse un billet hors de sa fenêtre d'accès (« expiré » / « pas encore valable ») ;
--   * reserve_ticket_inventory : applique les limites d'achat ;
--   * payment_transactions : vue unifiée vote/billet qui garde type, référence et règle comptable distincts.

-- 1. Interrupteur par événement. Rétrocompatibilité : un événement qui vend déjà des billets reste ouvert.
ALTER TABLE contests ADD COLUMN ticketing_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE contests ADD COLUMN ticketing_enabled_at timestamptz;
UPDATE contests c SET ticketing_enabled = true, ticketing_enabled_at = now()
 WHERE EXISTS (SELECT 1 FROM ticket_types t WHERE t.contest_id = c.id AND t.is_active);

-- 2. Catégories de billets libres (aucune liste imposée) : champs complémentaires.
ALTER TABLE ticket_types
  ADD COLUMN access_conditions text CHECK (access_conditions IS NULL OR length(access_conditions) <= 2000),
  ADD COLUMN visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','code')),
  ADD COLUMN access_code text CHECK (access_code IS NULL OR access_code ~ '^[A-Z0-9-]{4,40}$'),
  ADD COLUMN min_per_order integer NOT NULL DEFAULT 1 CHECK (min_per_order BETWEEN 1 AND 100),
  ADD COLUMN max_per_order integer CHECK (max_per_order IS NULL OR max_per_order BETWEEN 1 AND 100),
  ADD COLUMN max_per_buyer integer CHECK (max_per_buyer IS NULL OR max_per_buyer BETWEEN 1 AND 1000),
  ADD COLUMN access_starts_at timestamptz,
  ADD COLUMN access_ends_at timestamptz,
  ADD COLUMN sort_order integer NOT NULL DEFAULT 0;
ALTER TABLE ticket_types
  ADD CONSTRAINT ticket_types_order_limits CHECK (max_per_order IS NULL OR max_per_order >= min_per_order),
  ADD CONSTRAINT ticket_types_code_visibility CHECK ((visibility = 'code') = (access_code IS NOT NULL)),
  ADD CONSTRAINT ticket_types_access_window CHECK (access_ends_at IS NULL OR access_starts_at IS NULL OR access_ends_at > access_starts_at);

-- 3. E-mail facultatif de l'acheteur (le téléphone reste haché + masqué comme en 023).
ALTER TABLE ticket_orders
  ADD COLUMN buyer_email text CHECK (buyer_email IS NULL OR (length(buyer_email) <= 254 AND buyer_email LIKE '%_@_%'));

-- 4. Réservation : mêmes contrôles qu'en 023 + limites d'achat par commande et par acheteur.
CREATE OR REPLACE FUNCTION reserve_ticket_inventory_limited(p_ticket_type uuid, p_quantity integer, p_buyer_hash bytea)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE t ticket_types%ROWTYPE; v_bought bigint;
BEGIN
  PERFORM reserve_ticket_inventory(p_ticket_type, p_quantity);   -- verrou, période de vente et stock (023)
  SELECT * INTO t FROM ticket_types WHERE id = p_ticket_type;
  IF p_quantity < t.min_per_order THEN
    RAISE EXCEPTION 'Minimum % billet(s) « % » par commande', t.min_per_order, t.name USING ERRCODE = 'check_violation';
  END IF;
  IF t.max_per_order IS NOT NULL AND p_quantity > t.max_per_order THEN
    RAISE EXCEPTION 'Maximum % billet(s) « % » par commande', t.max_per_order, t.name USING ERRCODE = 'check_violation';
  END IF;
  IF t.max_per_buyer IS NOT NULL THEN
    SELECT COALESCE(sum(i.quantity),0) INTO v_bought
      FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
     WHERE i.ticket_type_id = t.id AND o.buyer_phone_hash = p_buyer_hash
       AND (o.status = 'confirmed' OR (o.status = 'pending' AND o.expires_at > now()));
    IF v_bought + p_quantity > t.max_per_buyer THEN
      RAISE EXCEPTION 'Limite de % billet(s) « % » par acheteur atteinte', t.max_per_buyer, t.name USING ERRCODE = 'check_violation';
    END IF;
  END IF;
END $$;

-- 5. Contrôle d'entrée : la fenêtre d'accès du billet est vérifiée avant de le consommer.
CREATE OR REPLACE FUNCTION check_in_ticket(p_token_hash bytea, p_actor uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t tickets%ROWTYPE; o ticket_orders%ROWTYPE; tt ticket_types%ROWTYPE;
BEGIN
  SELECT * INTO t FROM tickets WHERE qr_token_hash=p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF t.status='checked_in' THEN
    RETURN jsonb_build_object('status','already_used','ticketCode',t.ticket_code,'checkedInAt',t.checked_in_at);
  END IF;
  IF t.status<>'valid' THEN RETURN jsonb_build_object('status','invalidated','ticketCode',t.ticket_code); END IF;
  SELECT * INTO o FROM ticket_orders WHERE id=t.order_id;
  IF o.status<>'confirmed' THEN RETURN jsonb_build_object('status','payment_not_confirmed'); END IF;
  SELECT * INTO tt FROM ticket_types WHERE id=t.ticket_type_id;
  IF tt.access_ends_at IS NOT NULL AND now() >= tt.access_ends_at THEN
    RETURN jsonb_build_object('status','expired','ticketCode',t.ticket_code);
  END IF;
  IF tt.access_starts_at IS NOT NULL AND now() < tt.access_starts_at THEN
    RETURN jsonb_build_object('status','not_yet_valid','ticketCode',t.ticket_code,'accessStartsAt',tt.access_starts_at);
  END IF;
  UPDATE tickets SET status='checked_in', checked_in_at=now(), checked_in_by=p_actor WHERE id=t.id;
  RETURN jsonb_build_object('status','checked_in','ticketCode',t.ticket_code);
END $$;

-- 6. Statut affiché d'un billet (cahier des charges 4.4), dérivé sans modifier les lignes :
--    pending_payment, paid, cancelled, refunded, used, expired.
CREATE FUNCTION ticket_display_status(p_ticket_status text, p_order_status text, p_access_ends_at timestamptz)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_ticket_status = 'checked_in' THEN 'used'
    WHEN p_ticket_status = 'refunded' OR p_order_status = 'refunded' THEN 'refunded'
    WHEN p_ticket_status = 'cancelled' OR p_order_status = 'cancelled' THEN 'cancelled'
    WHEN p_order_status = 'expired' THEN 'expired'
    WHEN p_order_status = 'pending' THEN 'pending_payment'
    WHEN p_access_ends_at IS NOT NULL AND p_access_ends_at <= now() THEN 'expired'
    ELSE 'paid'
  END
$$;

-- 7. Vue unifiée des transactions de paiement : un seul agrégateur, deux flux comptables distincts.
CREATE VIEW payment_transactions AS
  SELECT 'vote'::text AS transaction_type, p.id AS payment_id, o.reference AS order_reference,
         o.contest_id, p.provider, p.provider_reference, p.status, p.amount_xaf, p.fee_xaf,
         o.subtotal_xaf, o.commission_rate_bps, o.commission_xaf, o.creator_net_xaf,
         'REVENUE:COMMISSION'::text AS revenue_account, p.needs_refund, p.initiated_at, p.completed_at
    FROM payments p JOIN vote_orders o ON o.id = p.order_id
  UNION ALL
  SELECT 'ticket'::text, p.id, o.reference, o.contest_id, p.provider, p.provider_reference, p.status,
         p.amount_xaf, p.fee_xaf, o.subtotal_xaf, o.commission_rate_bps, o.commission_xaf, o.creator_net_xaf,
         'REVENUE:COMMISSION:TICKETING'::text, p.needs_refund, p.initiated_at, p.completed_at
    FROM ticket_payments p JOIN ticket_orders o ON o.id = p.order_id;
