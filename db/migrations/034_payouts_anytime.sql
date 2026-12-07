-- 034 — Retraits possibles à tout moment, dès que le solde atteint le minimum (min_payout_xaf, 5 000 FCFA).
-- Avant : seuls les fonds des événements clos depuis payout_delay_hours (72 h) étaient retirables.
-- Restent en place : KYC validé, minimum de retrait, verrou contre les retraits simultanés (payouts_before_insert),
-- gel des fonds d'un événement par l'administration (litige, fraude : contests.payout_frozen_at),
-- déduction des retraits déjà en cours. Seuls des paiements CONFIRMÉS alimentent le grand livre.
CREATE OR REPLACE FUNCTION creator_withdrawable_xaf(p_user uuid) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT GREATEST(0,
    COALESCE((SELECT sum(CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END)
                FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
               WHERE a.owner_user_id = p_user AND a.kind = 'liability'), 0)
    - COALESCE((SELECT sum(b.balance_xaf)
                  FROM creator_contest_balances b JOIN contests c ON c.id = b.contest_id
                 WHERE b.user_id = p_user AND c.payout_frozen_at IS NOT NULL), 0)
    - COALESCE((SELECT sum(amount_xaf) FROM payouts WHERE user_id = p_user AND status IN ('requested','processing')), 0)
  )
$$;

-- Le réglage reste en base (historique, retour arrière possible) mais n'est plus utilisé.
UPDATE platform_settings
   SET description = 'Inutilisé depuis la migration 034 : les retraits sont possibles à tout moment dès le minimum atteint'
 WHERE key = 'payout_delay_hours';
