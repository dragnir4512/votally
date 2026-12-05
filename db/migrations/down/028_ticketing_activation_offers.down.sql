-- Retour arrière de 028. Refuse s'il existe des données que le schéma 023 ne sait pas représenter.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM ticket_types
              WHERE access_conditions IS NOT NULL OR visibility <> 'public' OR min_per_order <> 1
                 OR max_per_order IS NOT NULL OR max_per_buyer IS NOT NULL
                 OR access_starts_at IS NOT NULL OR access_ends_at IS NOT NULL OR sort_order <> 0) THEN
    RAISE EXCEPTION 'Retour arrière 028 refusé : des types de billets utilisent les nouveaux réglages (conditions, visibilité, limites, accès)';
  END IF;
  IF EXISTS (SELECT 1 FROM ticket_orders WHERE buyer_email IS NOT NULL) THEN
    RAISE EXCEPTION 'Retour arrière 028 refusé : des commandes contiennent un e-mail d''acheteur';
  END IF;
  IF EXISTS (SELECT 1 FROM contests c WHERE NOT c.ticketing_enabled
              AND EXISTS (SELECT 1 FROM ticket_types t WHERE t.contest_id = c.id AND t.is_active)) THEN
    RAISE EXCEPTION 'Retour arrière 028 refusé : une billetterie désactivée serait rouverte au public';
  END IF;
END $$;

DROP VIEW payment_transactions;
DROP FUNCTION ticket_display_status(text, text, timestamptz);
DROP FUNCTION reserve_ticket_inventory_limited(uuid, integer, bytea);
CREATE OR REPLACE FUNCTION check_in_ticket(p_token_hash bytea, p_actor uuid DEFAULT NULL) RETURNS jsonb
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

ALTER TABLE ticket_orders DROP COLUMN buyer_email;
ALTER TABLE ticket_types
  DROP CONSTRAINT ticket_types_order_limits,
  DROP CONSTRAINT ticket_types_code_visibility,
  DROP CONSTRAINT ticket_types_access_window,
  DROP COLUMN access_conditions, DROP COLUMN visibility, DROP COLUMN access_code,
  DROP COLUMN min_per_order, DROP COLUMN max_per_order, DROP COLUMN max_per_buyer,
  DROP COLUMN access_starts_at, DROP COLUMN access_ends_at, DROP COLUMN sort_order;
ALTER TABLE contests DROP COLUMN ticketing_enabled_at;
ALTER TABLE contests DROP COLUMN ticketing_enabled;
