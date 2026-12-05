import { Router } from 'express';
import { z } from 'zod';
import { ah, toCamel, uuidParam } from '../http.js';
import { q } from '../db.js';
import { payoutMode } from '../providers.js';
import { requireAuth } from '../security.js';
import { TICKET_COMMISSION_BPS } from '../payments/payment.service.js';
import { needRole } from './contests.js';

/**
 * Gestion financière de l'organisateur (phase 6). Tous les montants sont calculés ici, côté serveur,
 * depuis les commandes confirmées (commission figée sur chaque commande) et le grand livre (soldes).
 * Votes et billets restent séparés : tables, références (VT- / TK-), comptes de commission et totaux distincts.
 * Seuls les événements dont l'utilisateur est PROPRIÉTAIRE sont pris en compte (REQ-TEAM-004).
 */
export const financeRouter = Router();
financeRouter.use(requireAuth);

const n = (v: unknown) => Number(v ?? 0);

/** Totaux votes / billets pour un ensemble d'événements (filtre : propriétaire, ou un événement précis). */
async function revenue(where: 'owner' | 'contest', id: string) {
  const filter = where === 'owner' ? 'c.owner_id = $1' : 'c.id = $1';
  const v = (await q(
    `SELECT COALESCE(sum(o.subtotal_xaf), 0) AS gross, COALESCE(sum(o.commission_xaf), 0) AS commission,
            COALESCE(sum(o.creator_net_xaf), 0) AS net, count(*) AS orders, COALESCE(sum(o.votes_count), 0) AS units
       FROM vote_orders o JOIN contests c ON c.id = o.contest_id
      WHERE ${filter} AND o.kind = 'paid' AND o.status = 'confirmed'`, [id])).rows[0];
  const t = (await q(
    `SELECT COALESCE(sum(o.subtotal_xaf), 0) AS gross, COALESCE(sum(o.commission_xaf), 0) AS commission,
            COALESCE(sum(o.creator_net_xaf), 0) AS net, count(*) AS orders,
            COALESCE((SELECT count(*) FROM tickets tk JOIN ticket_orders x ON x.id = tk.order_id JOIN contests c ON c.id = x.contest_id
                       WHERE ${filter} AND x.status = 'confirmed'), 0) AS units
       FROM ticket_orders o JOIN contests c ON c.id = o.contest_id
      WHERE ${filter} AND o.status = 'confirmed'`, [id])).rows[0];
  const shape = (r: any) => ({ grossXaf: n(r.gross), commissionXaf: n(r.commission), netXaf: n(r.net), ordersCount: n(r.orders) });
  return { votes: { ...shape(v), votesSold: n(v.units) }, tickets: { ...shape(t), ticketsSold: n(t.units) } };
}

async function rates() {
  return { voteBps: n((await q('SELECT current_commission_bps() AS v')).rows[0].v), ticketBps: TICKET_COMMISSION_BPS };
}

/** Disponibilité réelle des retraits : aucun fournisseur de décaissement n'est branché en production. */
const PAYOUT_MESSAGES = {
  live: 'Les retraits partent par Mercy Pay vers votre compte Mobile Money. Mercy Pay retient 2 % du montant demandé ; le montant net vous est indiqué avant confirmation.',
  sandbox: 'Mercy Pay en mode test (sandbox) : aucun argent réel n\'est envoyé. D\'après Mercy Pay, les retraits demandent une clé live : une demande peut être refusée ici.',
  simulation: 'Environnement de développement : les retraits passent par le simulateur, aucun argent réel n\'est envoyé.',
  unavailable: 'Les retraits ne sont pas disponibles : aucun agrégateur de décaissement n\'est configuré. Le solde retirable est calculé, mais aucun retrait ne peut être envoyé pour le moment.',
} as const;
const payoutsInfo = () => { const mode = payoutMode(); return { mode, message: PAYOUT_MESSAGES[mode] }; };

financeRouter.get('/summary', ah(async (req, res) => {
  const uid = req.user!.id;
  const [rev, r, bal, events] = await Promise.all([
    revenue('owner', uid),
    rates(),
    q(`SELECT
         COALESCE((SELECT sum(CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END)
                     FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
                    WHERE a.owner_user_id = $1 AND a.kind = 'liability'), 0) AS total_xaf,
         creator_withdrawable_xaf($1) AS withdrawable_xaf,
         COALESCE((SELECT sum(amount_xaf) FROM payouts WHERE user_id = $1 AND status IN ('requested','processing')), 0) AS in_flight_xaf,
         COALESCE((SELECT sum(b.balance_xaf) FROM creator_contest_balances b JOIN contests c ON c.id = b.contest_id
                    WHERE b.user_id = $1 AND c.payout_frozen_at IS NOT NULL), 0) AS frozen_xaf,
         COALESCE((SELECT sum(b.balance_xaf) FROM creator_contest_balances b JOIN contests c ON c.id = b.contest_id
                    WHERE b.user_id = $1 AND c.payout_frozen_at IS NULL AND NOT (c.status IN ('closed','archived')
                      AND c.closed_at + make_interval(hours => COALESCE(setting_int('payout_delay_hours'), 72)::int) <= now())), 0) AS awaiting_xaf,
         COALESCE(setting_int('min_payout_xaf'), 5000) AS min_payout_xaf, COALESCE(setting_int('payout_delay_hours'), 72) AS delay_hours,
         (SELECT kyc_status FROM users WHERE id = $1) AS kyc_status`, [uid]),
    q(`SELECT c.id, c.name, c.status, c.payout_frozen_at IS NOT NULL AS frozen, c.ticketing_enabled,
              COALESCE((SELECT sum(creator_net_xaf) FROM vote_orders WHERE contest_id = c.id AND kind = 'paid' AND status = 'confirmed'), 0) AS vote_net_xaf,
              COALESCE((SELECT sum(creator_net_xaf) FROM ticket_orders WHERE contest_id = c.id AND status = 'confirmed'), 0) AS ticket_net_xaf,
              COALESCE((SELECT sum(commission_xaf) FROM vote_orders WHERE contest_id = c.id AND kind = 'paid' AND status = 'confirmed'), 0) AS vote_commission_xaf,
              COALESCE((SELECT sum(commission_xaf) FROM ticket_orders WHERE contest_id = c.id AND status = 'confirmed'), 0) AS ticket_commission_xaf,
              COALESCE((SELECT balance_xaf FROM creator_contest_balances WHERE contest_id = c.id AND user_id = $1), 0) AS balance_xaf
         FROM contests c WHERE c.owner_id = $1 ORDER BY c.created_at DESC LIMIT 200`, [uid]),
  ]);
  const b = bal.rows[0];
  const total = n(b.total_xaf), inFlight = n(b.in_flight_xaf), frozen = n(b.frozen_xaf);
  res.json({
    revenue: rev,
    commissions: { votesXaf: rev.votes.commissionXaf, ticketsXaf: rev.tickets.commissionXaf, totalXaf: rev.votes.commissionXaf + rev.tickets.commissionXaf, rates: r },
    balances: {
      totalXaf: total,                                              // tout ce qui revient à l'organisateur, moins les retraits déjà versés
      availableXaf: Math.max(0, total - inFlight - frozen),         // non bloqué (ni gelé, ni en cours de retrait)
      withdrawableXaf: n(b.withdrawable_xaf),                       // retirable maintenant (événement clos + délai écoulé)
      inFlightXaf: inFlight, frozenXaf: frozen, awaitingClosureXaf: n(b.awaiting_xaf),
      minPayoutXaf: n(b.min_payout_xaf), delayHours: n(b.delay_hours), kycStatus: b.kyc_status,
    },
    payouts: payoutsInfo(),
    events: events.rows.map((x) => ({ ...toCamel(x), voteNetXaf: n(x.vote_net_xaf), ticketNetXaf: n(x.ticket_net_xaf),
      voteCommissionXaf: n(x.vote_commission_xaf), ticketCommissionXaf: n(x.ticket_commission_xaf), balanceXaf: n(x.balance_xaf) })),
  });
}));

const historyQuery = z.object({
  type: z.enum(['vote', 'ticket']).optional(),
  status: z.enum(['pending', 'succeeded', 'failed', 'expired', 'refunded', 'cancelled']).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

async function history(filter: 'owner' | 'contest', id: string, query: unknown) {
  const h = historyQuery.parse(query);
  const r = await q(
    `SELECT pt.transaction_type, pt.order_reference, pt.contest_id, c.name AS contest_name, pt.status, pt.amount_xaf, pt.fee_xaf,
            pt.subtotal_xaf, pt.commission_rate_bps, pt.commission_xaf, pt.creator_net_xaf, pt.initiated_at, pt.completed_at
       FROM payment_transactions pt JOIN contests c ON c.id = pt.contest_id
      WHERE ${filter === 'owner' ? 'c.owner_id = $1' : 'c.id = $1'}
        AND ($2::text IS NULL OR pt.transaction_type = $2) AND ($3::text IS NULL OR pt.status = $3)
      ORDER BY pt.initiated_at DESC LIMIT 51 OFFSET $4`, [id, h.type ?? null, h.status ?? null, (h.page - 1) * 50]);
  return { items: r.rows.slice(0, 50).map((x) => toCamel(x)), page: h.page, hasMore: r.rows.length > 50 };
}

financeRouter.get('/history', ah(async (req, res) => { res.json(await history('owner', req.user!.id, req.query)); }));

// ---------- Un événement (propriétaire uniquement) ----------
financeRouter.get('/events/:id', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  const [rev, r, c] = await Promise.all([revenue('contest', id), rates(), q(
    `SELECT c.status, c.closed_at, c.payout_frozen_at, c.payout_frozen_reason, c.ticketing_enabled, c.vote_type,
            COALESCE((SELECT balance_xaf FROM creator_contest_balances WHERE contest_id = c.id AND user_id = c.owner_id), 0) AS balance_xaf,
            (SELECT count(*) FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.contest_id = c.id AND p.needs_refund) +
            (SELECT count(*) FROM ticket_payments p JOIN ticket_orders o ON o.id = p.order_id WHERE o.contest_id = c.id AND p.needs_refund) AS refunds_due,
            c.closed_at + make_interval(hours => COALESCE(setting_int('payout_delay_hours'), 72)::int) AS payout_eligible_at
       FROM contests c WHERE c.id = $1`, [id])]);
  const x = c.rows[0];
  res.json({
    revenue: rev,
    commissions: { votesXaf: rev.votes.commissionXaf, ticketsXaf: rev.tickets.commissionXaf, totalXaf: rev.votes.commissionXaf + rev.tickets.commissionXaf, rates: r },
    event: { status: x.status, frozen: !!x.payout_frozen_at, frozenReason: x.payout_frozen_reason, balanceXaf: n(x.balance_xaf),
      refundsDue: n(x.refunds_due), payoutEligibleAt: x.payout_eligible_at, ticketingEnabled: x.ticketing_enabled, voteType: x.vote_type },
  });
}));

financeRouter.get('/events/:id/history', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  res.json(await history('contest', id, req.query));
}));
