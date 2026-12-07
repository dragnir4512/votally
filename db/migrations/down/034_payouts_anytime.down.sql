-- Retour à la règle précédente : fonds retirables 72 h (payout_delay_hours) après la clôture de l'événement.
CREATE OR REPLACE FUNCTION creator_withdrawable_xaf(p_user uuid) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT GREATEST(0,
    COALESCE((SELECT sum(CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END)
                FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
               WHERE a.owner_user_id = p_user AND a.kind = 'liability'), 0)
    - COALESCE((SELECT sum(b.balance_xaf)
                  FROM creator_contest_balances b JOIN contests c ON c.id = b.contest_id
                 WHERE b.user_id = p_user
                   AND NOT (c.status IN ('closed','archived')
                            AND c.closed_at + make_interval(hours => COALESCE(setting_int('payout_delay_hours'), 72)::int) <= now()
                            AND c.payout_frozen_at IS NULL)), 0)
    - COALESCE((SELECT sum(amount_xaf) FROM payouts WHERE user_id = p_user AND status IN ('requested','processing')), 0)
  )
$$;
UPDATE platform_settings SET description = 'Délai de sécurité entre la clôture et le premier retrait' WHERE key = 'payout_delay_hours';
