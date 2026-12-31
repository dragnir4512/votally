import { Router, type Request } from 'express';
import { z } from 'zod';
import { ah, HttpError, toCamel } from '../http.js';
import { q, withTx } from '../db.js';
import { requireAuth } from '../security.js';
import { TICKET_COMMISSION_BPS } from '../payments/payment.service.js';
import { TICKET_STATUS_LABELS } from './ticketing.js';
import { ensureTicketsSection } from '../website/service.js';
import { ticketSettingsSchema, type TicketSettings } from '../ticketing/look.js';
import { loadTicketContext, ticketBrand } from '../ticketing/context.js';
import { createTicketPdf } from '../ticket-pdf.js';

export const creatorTicketingRouter = Router();
creatorTicketingRouter.use(requireAuth);

type Role = 'owner' | 'manager' | 'viewer';

async function requireContestRole(req: Request, contestId: string, allowed: Role[]) {
  const result = await q(
    `SELECT role FROM contest_members
      WHERE contest_id = $1 AND user_id = $2 AND status = 'active'`,
    [contestId, req.user!.id],
  );
  const role = result.rows[0]?.role as Role | undefined;
  if (!role) throw new HttpError(404, 'Concours introuvable', 'not_found');
  if (!allowed.includes(role)) throw new HttpError(403, 'Droits insuffisants', 'forbidden');
  return role;
}

const nullableText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const ticketTypeShape = {
  name: z.string().trim().min(1).max(120),
  description: nullableText(2000),
  priceXaf: z.number().int().min(0).max(100_000_000),
  capacity: z.number().int().min(1).max(1_000_000).nullish(),
  salesStartAt: z.coerce.date().nullish(),
  salesEndAt: z.coerce.date().nullish(),
  accessConditions: nullableText(2000),
  visibility: z.enum(['public', 'code']),
  accessCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,40}$/, 'Code : 4 à 40 lettres, chiffres ou tirets').nullish(),
  minPerOrder: z.number().int().min(1).max(100),
  maxPerOrder: z.number().int().min(1).max(100).nullish(),
  maxPerBuyer: z.number().int().min(1).max(1000).nullish(),
  accessStartsAt: z.coerce.date().nullish(),
  accessEndsAt: z.coerce.date().nullish(),
  sortOrder: z.number().int().min(-1000).max(1000),
};
type TicketTypeInput = Partial<{ [K in keyof typeof ticketTypeShape]: z.infer<(typeof ticketTypeShape)[K]> }>;

/** Règles croisées vérifiées avant la base (qui les revérifie par CHECK) pour des messages clairs. */
function crossCheck(v: TicketTypeInput, ctx: z.RefinementCtx) {
  if (v.salesStartAt && v.salesEndAt && v.salesEndAt <= v.salesStartAt) {
    ctx.addIssue({ code: 'custom', message: 'La fin des ventes doit être postérieure au début.', path: ['salesEndAt'] });
  }
  if (v.accessStartsAt && v.accessEndsAt && v.accessEndsAt <= v.accessStartsAt) {
    ctx.addIssue({ code: 'custom', message: 'La fin de validité doit être postérieure au début.', path: ['accessEndsAt'] });
  }
  if (v.minPerOrder && v.maxPerOrder && v.maxPerOrder < v.minPerOrder) {
    ctx.addIssue({ code: 'custom', message: 'Le maximum par commande doit être au moins égal au minimum.', path: ['maxPerOrder'] });
  }
  if (v.visibility === 'code' && !v.accessCode) {
    ctx.addIssue({ code: 'custom', message: 'Un code d’accès est requis pour une offre réservée.', path: ['accessCode'] });
  }
}
const createSchema = z.object({
  ...ticketTypeShape,
  visibility: ticketTypeShape.visibility.default('public'),
  minPerOrder: ticketTypeShape.minPerOrder.default(1),
  sortOrder: ticketTypeShape.sortOrder.default(0),
}).superRefine(crossCheck);
const patchSchema = z.object({
  ...Object.fromEntries(Object.entries(ticketTypeShape).map(([k, v]) => [k, (v as z.ZodTypeAny).optional()])),
  isActive: z.boolean().optional(),
} as { [K in keyof typeof ticketTypeShape]: z.ZodOptional<(typeof ticketTypeShape)[K]> } & { isActive: z.ZodOptional<z.ZodBoolean> })
  .superRefine((v, ctx) => crossCheck(v as TicketTypeInput, ctx));

const COLUMNS: Record<string, string> = {
  name: 'name', description: 'description', priceXaf: 'price_xaf', capacity: 'capacity',
  salesStartAt: 'sales_start_at', salesEndAt: 'sales_end_at', isActive: 'is_active',
  accessConditions: 'access_conditions', visibility: 'visibility', accessCode: 'access_code',
  minPerOrder: 'min_per_order', maxPerOrder: 'max_per_order', maxPerBuyer: 'max_per_buyer',
  accessStartsAt: 'access_starts_at', accessEndsAt: 'access_ends_at', sortOrder: 'sort_order',
};

/** Places comptées comme prises : commandes confirmées + réservations encore actives (même règle que 023). */
const HELD = `(o.status IN ('pending','confirmed') OR (o.status = 'expired' AND o.expires_at > now() - interval '15 minutes'))
          AND (o.status = 'confirmed' OR o.expires_at > now() - interval '15 minutes')`;

// ---------- Activation de la billetterie (4.1) ----------
creatorTicketingRouter.get('/:contestId/ticketing', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager', 'viewer']);
  const r = (await q(
    `SELECT c.ticketing_enabled, c.ticketing_enabled_at, c.status,
            (SELECT count(*)::int FROM ticket_types t WHERE t.contest_id = c.id AND t.is_active) AS active_types
       FROM contests c WHERE c.id = $1`, [contestId])).rows[0];
  res.json({ ticketing: toCamel(r) });
}));

creatorTicketingRouter.patch('/:contestId/ticketing', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  if (enabled) {
    const n = (await q('SELECT count(*)::int AS n FROM ticket_types WHERE contest_id = $1 AND is_active', [contestId])).rows[0].n;
    if (n === 0) throw new HttpError(409, 'Crée au moins une offre de billet active avant d’ouvrir la billetterie', 'no_ticket_types');
  }
  const { r, siteSections } = await withTx(req.user!.id, async (c) => {
    const row = (await c.query(
      `UPDATE contests SET ticketing_enabled = $2,
              ticketing_enabled_at = CASE WHEN $2 AND NOT ticketing_enabled THEN now() ELSE ticketing_enabled_at END
        WHERE id = $1
        RETURNING ticketing_enabled, ticketing_enabled_at, status`, [contestId, enabled])).rows[0];
    // Mini-site déjà créé sans section « Billets » : on l'ajoute pour que l'achat soit possible depuis le site (phase 8).
    return { r: row, siteSections: enabled ? await ensureTicketsSection(c, contestId) : [] };
  });
  await q(
    `INSERT INTO audit_logs (actor_user_id, actor_type, action, object_type, object_id, after_data, ip)
     VALUES ($1, 'user', $2, 'contest', $3, $4, $5)`,
    [req.user!.id, enabled ? 'ticketing.enabled' : 'ticketing.disabled', contestId,
      JSON.stringify({ ticketingEnabled: enabled, websiteTicketsSectionAddedTo: siteSections }), req.ip ?? null]);
  res.json({ ticketing: toCamel(r), websiteTicketsSectionAddedTo: siteSections });
}));

// ---------- Billets personnalisés : informations de l'événement et apparence (033) ----------
/** Images du billet : uniquement des fichiers publics déposés par un membre actif de l'événement. */
async function assertTicketImages(contestId: string, s: TicketSettings) {
  const keys = [s.logoKey, s.design.backgroundImageKey, s.design.artImageKey].filter((k): k is string => !!k);
  if (!keys.length) return;
  const ok = (await q(
    `SELECT count(DISTINCT u.key)::int AS n FROM uploads u
       JOIN contest_members m ON m.user_id = u.owner_user_id AND m.contest_id = $1 AND m.status = 'active'
      WHERE u.key = ANY($2) AND u.visibility = 'public'`, [contestId, [...new Set(keys)]])).rows[0].n;
  if (ok !== new Set(keys).size) throw new HttpError(400, 'Image introuvable pour cet événement', 'invalid_image');
}

const settingsPayload = (ctx: NonNullable<Awaited<ReturnType<typeof loadTicketContext>>>) =>
  ({ settings: ctx.settings, look: ctx.look, event: ctx.event, inherited: ctx.inherited, contest: ctx.contest });

creatorTicketingRouter.get('/:contestId/ticket-settings', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager', 'viewer']);
  const ctx = await loadTicketContext(contestId);
  if (!ctx) throw new HttpError(404, 'Concours introuvable', 'not_found');
  res.json(settingsPayload(ctx));
}));

creatorTicketingRouter.put('/:contestId/ticket-settings', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const settings = ticketSettingsSchema.parse(req.body ?? {});
  await assertTicketImages(contestId, settings);
  const before = (await q('SELECT ticket_settings FROM contests WHERE id = $1', [contestId])).rows[0]?.ticket_settings ?? {};
  await q('UPDATE contests SET ticket_settings = $2 WHERE id = $1', [contestId, JSON.stringify(settings)]);
  await q(
    `INSERT INTO audit_logs (actor_user_id, actor_type, action, object_type, object_id, before_data, after_data, ip)
     VALUES ($1, 'user', 'ticketing.settings_updated', 'contest', $2, $3, $4, $5)`,
    [req.user!.id, contestId, JSON.stringify(before), JSON.stringify(settings), req.ip ?? null]);
  const ctx = await loadTicketContext(contestId);
  res.json(settingsPayload(ctx!));
}));

/** Aperçu sans enregistrer : apparence et informations calculées pour un brouillon de réglages. */
creatorTicketingRouter.post('/:contestId/ticket-settings/preview', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager', 'viewer']);
  const draft = ticketSettingsSchema.parse(req.body ?? {});
  const ctx = await loadTicketContext(contestId, draft);
  if (!ctx) throw new HttpError(404, 'Concours introuvable', 'not_found');
  res.json(settingsPayload(ctx));
}));

/** Billet d'exemple en PDF : acheteur fictif, QR de démonstration non valable (aucun billet n'est créé). */
creatorTicketingRouter.post('/:contestId/ticket-settings/specimen.pdf', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager', 'viewer']);
  const draft = ticketSettingsSchema.parse(req.body ?? {});
  await assertTicketImages(contestId, draft);
  const ctx = await loadTicketContext(contestId, draft);
  if (!ctx) throw new HttpError(404, 'Concours introuvable', 'not_found');
  const type = (await q('SELECT name, access_conditions FROM ticket_types WHERE contest_id = $1 AND is_active ORDER BY sort_order, created_at LIMIT 1', [contestId])).rows[0];
  const pdf = await createTicketPdf([{
    ticketCode: 'VTL-SPECIMEN', qrToken: 'VOTALLY-SPECIMEN-NON-VALABLE', ticketType: type?.name ?? 'Standard',
    contestName: ctx.contest.name, buyerName: 'Prénom Nom', orderReference: 'TK-EXEMPLE', purchasedAt: new Date(), location: ctx.event.venue,
    accessConditions: type?.access_conditions ?? null,
  }], await ticketBrand(ctx, true));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="billet-exemple.pdf"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}));

creatorTicketingRouter.get('/:contestId/ticket-types', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager', 'viewer']);
  const result = await q(
    `SELECT t.*,
      COALESCE((SELECT sum(i.quantity) FROM ticket_order_items i
        JOIN ticket_orders o ON o.id = i.order_id
        WHERE i.ticket_type_id = t.id AND ${HELD}), 0)::int AS reserved_or_sold
      FROM ticket_types t WHERE t.contest_id = $1 ORDER BY t.sort_order, t.created_at`,
    [contestId],
  );
  res.json({ ticketTypes: result.rows.map((row) => toCamel(row)) });
}));

creatorTicketingRouter.post('/:contestId/ticket-types', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const body = createSchema.parse(req.body);
  if (body.visibility === 'public') body.accessCode = null;
  const keys = Object.keys(COLUMNS).filter((k) => k !== 'isActive' && k in body);
  const values = keys.map((k) => (body as Record<string, unknown>)[k] ?? null);
  const result = await q(
    `INSERT INTO ticket_types (contest_id, ${keys.map((k) => COLUMNS[k]).join(', ')})
     VALUES ($1, ${keys.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING *`,
    [contestId, ...values],
  );
  res.status(201).json({ ticketType: toCamel(result.rows[0]) });
}));

creatorTicketingRouter.patch('/:contestId/ticket-types/:ticketTypeId', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  const ticketTypeId = req.params.ticketTypeId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const body = patchSchema.parse(req.body);
  if (Object.keys(body).length === 0) throw new HttpError(400, 'Aucune modification fournie', 'empty_patch');
  const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as Record<string, unknown>;
  if (patch.visibility === 'public') patch.accessCode = null;
  // Le prix n'est jamais réécrit dans les commandes existantes : chaque ligne garde son prix unitaire (023).
  const values: unknown[] = [ticketTypeId, contestId];
  const assignments = Object.entries(patch).map(([key, value]) => {
    values.push(value ?? null);
    return `${COLUMNS[key]} = $${values.length}`;
  });
  if (assignments.length === 0) throw new HttpError(400, 'Aucune modification fournie', 'empty_patch');
  // withTx : l'auteur de la modification (prix, capacité…) est inscrit au journal d'audit (migration 032).
  const result = await withTx(req.user!.id, (c) => c.query(
    `UPDATE ticket_types SET ${assignments.join(', ')}
      WHERE id = $1 AND contest_id = $2 RETURNING *`,
    values,
  )).catch((error: any) => {
    if (error?.code === '23514' && !error.constraint) throw new HttpError(422, error.message, 'ticket_type_rule');
    throw error;
  });
  if (!result.rows[0]) throw new HttpError(404, 'Type de billet introuvable', 'not_found');
  res.json({ ticketType: toCamel(result.rows[0]) });
}));

// ---------- Historique des ventes et liste des acheteurs (4.5) ----------
const orderFilters = z.object({
  status: z.enum(['pending', 'confirmed', 'expired', 'cancelled', 'refunded']).optional(),
  q: z.string().trim().max(80).optional(),
  ticketTypeId: z.string().uuid().optional(),
});

creatorTicketingRouter.get('/:contestId/ticket-orders', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner']);
  const f = orderFilters.parse(req.query);
  const result = await q(
    `SELECT o.reference, o.buyer_name, o.buyer_phone_masked, o.buyer_email, o.status,
            o.subtotal_xaf, o.fee_xaf, o.total_xaf, o.commission_xaf,
            o.creator_net_xaf, o.created_at, o.confirmed_at,
            EXISTS (SELECT 1 FROM ticket_payments p WHERE p.order_id = o.id AND p.needs_refund) AS needs_refund,
            (SELECT method FROM ticket_payments p WHERE p.order_id = o.id ORDER BY p.initiated_at DESC LIMIT 1) AS method,
            (SELECT count(*)::int FROM tickets t WHERE t.order_id = o.id) AS tickets_issued,
            (SELECT count(*)::int FROM tickets t WHERE t.order_id = o.id AND t.status = 'checked_in') AS tickets_used,
            COALESCE(jsonb_agg(jsonb_build_object(
              'ticketType', tt.name, 'ticketTypeId', tt.id, 'quantity', i.quantity, 'unitPriceXaf', i.unit_price_xaf
            ) ORDER BY tt.sort_order, tt.name) FILTER (WHERE i.id IS NOT NULL), '[]'::jsonb) AS items
       FROM ticket_orders o
       LEFT JOIN ticket_order_items i ON i.order_id = o.id
       LEFT JOIN ticket_types tt ON tt.id = i.ticket_type_id
      WHERE o.contest_id = $1
        AND ($2::text IS NULL OR o.status = $2)
        AND ($3::text IS NULL OR o.buyer_name ILIKE '%' || $3 || '%' OR o.reference ILIKE '%' || $3 || '%'
             OR o.buyer_email ILIKE '%' || $3 || '%' OR o.buyer_phone_masked LIKE '%' || $3 || '%')
        AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM ticket_order_items x WHERE x.order_id = o.id AND x.ticket_type_id = $4))
      GROUP BY o.id ORDER BY o.created_at DESC LIMIT 500`,
    [contestId, f.status ?? null, f.q || null, f.ticketTypeId ?? null],
  );
  res.json({ orders: result.rows.map((row) => toCamel(row)) });
}));

// ---------- Tableau de bord : vendus, restants, recettes, par catégorie, par jour, entrées (4.5) ----------
creatorTicketingRouter.get('/:contestId/ticketing/summary', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  const role = await requireContestRole(req, contestId, ['owner', 'manager', 'viewer']);
  const showMoney = role === 'owner';
  const [types, days, totals] = await Promise.all([
    q(`SELECT t.id, t.name, t.price_xaf, t.capacity, t.is_active, t.visibility,
              COALESCE(s.sold, 0)::int AS sold, COALESCE(s.revenue, 0)::bigint AS revenue_xaf,
              COALESCE(h.pending, 0)::int AS pending,
              (SELECT count(*)::int FROM tickets k WHERE k.ticket_type_id = t.id AND k.status = 'checked_in') AS checked_in,
              CASE WHEN t.capacity IS NULL THEN NULL
                   ELSE GREATEST(0, t.capacity - COALESCE(s.sold, 0) - COALESCE(h.pending, 0))::int END AS remaining
         FROM ticket_types t
         LEFT JOIN LATERAL (SELECT sum(i.quantity) AS sold, sum(i.line_total_xaf) AS revenue
                              FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
                             WHERE i.ticket_type_id = t.id AND o.status = 'confirmed') s ON true
         LEFT JOIN LATERAL (SELECT sum(i.quantity) AS pending
                              FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id
                             WHERE i.ticket_type_id = t.id AND o.status <> 'confirmed' AND ${HELD}) h ON true
        WHERE t.contest_id = $1 ORDER BY t.sort_order, t.created_at`, [contestId]),
    q(`SELECT to_char(date_trunc('day', o.confirmed_at AT TIME ZONE 'Africa/Douala'), 'YYYY-MM-DD') AS day,
              count(DISTINCT o.id)::int AS orders, sum(i.quantity)::int AS tickets, sum(i.line_total_xaf)::bigint AS revenue_xaf
         FROM ticket_orders o JOIN ticket_order_items i ON i.order_id = o.id
        WHERE o.contest_id = $1 AND o.status = 'confirmed' AND o.confirmed_at > now() - interval '60 days'
        GROUP BY 1 ORDER BY 1`, [contestId]),
    q(`SELECT count(*) FILTER (WHERE o.status = 'confirmed')::int AS orders_confirmed,
              count(*) FILTER (WHERE o.status = 'pending')::int AS orders_pending,
              count(DISTINCT o.buyer_phone_hash) FILTER (WHERE o.status = 'confirmed')::int AS buyers,
              COALESCE(sum(o.subtotal_xaf) FILTER (WHERE o.status = 'confirmed'), 0)::bigint AS gross_xaf,
              COALESCE(sum(o.commission_xaf) FILTER (WHERE o.status = 'confirmed'), 0)::bigint AS commission_xaf,
              COALESCE(sum(o.creator_net_xaf) FILTER (WHERE o.status = 'confirmed'), 0)::bigint AS net_xaf,
              COALESCE(sum(o.fee_xaf) FILTER (WHERE o.status = 'confirmed'), 0)::bigint AS fees_xaf,
              (SELECT count(*)::int FROM ticket_payments p JOIN ticket_orders x ON x.id = p.order_id
                WHERE x.contest_id = $1 AND p.needs_refund) AS refunds_due
         FROM ticket_orders o WHERE o.contest_id = $1`, [contestId]),
  ]);
  const byType = types.rows.map((row) => {
    const out = toCamel(row) as Record<string, unknown>;
    out.revenueXaf = Number(row.revenue_xaf);
    if (!showMoney) delete out.revenueXaf;
    return out;
  });
  const t = totals.rows[0];
  const sold = types.rows.reduce((n, r) => n + Number(r.sold), 0);
  const checkedIn = types.rows.reduce((n, r) => n + Number(r.checked_in), 0);
  const capped = types.rows.every((r) => r.capacity !== null);
  res.json({
    summary: {
      sold, checkedIn, pending: types.rows.reduce((n, r) => n + Number(r.pending), 0),
      remaining: capped && types.rows.length ? types.rows.reduce((n, r) => n + Number(r.remaining), 0) : null,
      ordersConfirmed: t.orders_confirmed, ordersPending: t.orders_pending, buyers: t.buyers,
      ...(showMoney ? {
        grossXaf: Number(t.gross_xaf), commissionXaf: Number(t.commission_xaf), netXaf: Number(t.net_xaf),
        feesXaf: Number(t.fees_xaf), refundsDue: t.refunds_due, commissionRateBps: TICKET_COMMISSION_BPS,
      } : {}),
    },
    byType,
    daily: days.rows.map((d) => ({ day: d.day, orders: d.orders, tickets: d.tickets, ...(showMoney ? { revenueXaf: Number(d.revenue_xaf) } : {}) })),
  });
}));

// ---------- Export des ventes : une ligne par billet émis ou commandé (4.5) ----------
const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;              // neutralise les formules dans un tableur
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

creatorTicketingRouter.get('/:contestId/ticket-sales.csv', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner']);
  const rows = (await q(
    `SELECT o.reference, o.created_at, o.confirmed_at, o.status AS order_status, o.buyer_name,
            o.buyer_phone_masked, o.buyer_email, tt.name AS ticket_type, i.unit_price_xaf,
            k.ticket_code, k.checked_in_at,
            CASE WHEN k.id IS NULL THEN ticket_display_status('valid', o.status, tt.access_ends_at)
                 ELSE ticket_display_status(k.status, o.status, tt.access_ends_at) END AS display_status,
            o.subtotal_xaf, o.fee_xaf, o.total_xaf, o.commission_xaf, o.creator_net_xaf,
            (SELECT method FROM ticket_payments p WHERE p.order_id = o.id ORDER BY p.initiated_at DESC LIMIT 1) AS method
       FROM ticket_orders o
       JOIN ticket_order_items i ON i.order_id = o.id
       JOIN ticket_types tt ON tt.id = i.ticket_type_id
       LEFT JOIN tickets k ON k.order_item_id = i.id
      WHERE o.contest_id = $1
      ORDER BY o.created_at, o.reference, tt.name, k.ticket_code`, [contestId])).rows;
  const header = ['Référence commande', 'Type de transaction', 'Créée le', 'Payée le', 'Statut commande', 'Acheteur', 'Téléphone',
    'E-mail', 'Catégorie', 'Prix unitaire (FCFA)', 'Numéro de billet', 'Statut billet', 'Entrée validée le',
    'Sous-total commande', 'Frais paiement', 'Total payé', 'Commission VOTALLY 5 %', 'Net organisateur', 'Moyen de paiement'];
  const lines = rows.map((r) => [r.reference, 'billet', r.created_at, r.confirmed_at, r.order_status, r.buyer_name,
    r.buyer_phone_masked, r.buyer_email, r.ticket_type, r.unit_price_xaf, r.ticket_code,
    r.display_status === 'paid' && Number(r.unit_price_xaf) === 0 ? 'Gratuit' : TICKET_STATUS_LABELS[r.display_status] ?? r.display_status, r.checked_in_at, r.subtotal_xaf, r.fee_xaf,
    r.total_xaf, r.commission_xaf, r.creator_net_xaf, r.method ?? (Number(r.total_xaf) === 0 ? 'gratuit' : null)].map(csvCell).join(';'));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="billetterie-${contestId.slice(0, 8)}.csv"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send('﻿' + [header.join(';'), ...lines].join('\r\n') + '\r\n');
}));

creatorTicketingRouter.post('/:contestId/tickets/check-in', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const body = z.object({ qrToken: z.string().min(32).max(256) }).parse(req.body);
  // Vérifier l'appartenance AVANT de consommer le billet : un membre d'un concours
  // ne doit jamais pouvoir invalider le billet d'un autre organisateur.
  const belongs = (await q(
    `SELECT 1 FROM tickets t JOIN ticket_orders o ON o.id = t.order_id
      WHERE t.qr_token_hash = digest($1, 'sha256') AND o.contest_id = $2`,
    [body.qrToken, contestId],
  )).rows[0];
  if (!belongs) throw new HttpError(404, 'Billet introuvable pour cet événement', 'ticket_not_found');

  const result = await q(
    `SELECT check_in_ticket(digest($1, 'sha256'), $2) AS result`,
    [body.qrToken, req.user!.id],
  );
  const outcome = result.rows[0].result;
  const when = (v: string) => new Date(v).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'short', timeStyle: 'short' });
  if (outcome.status === 'invalid') throw new HttpError(404, 'Billet invalide', 'ticket_invalid');
  if (outcome.status === 'payment_not_confirmed') throw new HttpError(409, 'Paiement non confirmé', 'ticket_unpaid');
  if (outcome.status === 'already_used') {
    throw new HttpError(409, `Billet ${outcome.ticketCode} déjà utilisé le ${when(outcome.checkedInAt)}`, 'ticket_already_checked_in');
  }
  if (outcome.status === 'invalidated') throw new HttpError(409, 'Ce billet est annulé', 'ticket_invalidated');
  if (outcome.status === 'expired') throw new HttpError(409, `Billet ${outcome.ticketCode} expiré`, 'ticket_expired');
  if (outcome.status === 'not_yet_valid') {
    throw new HttpError(409, `Billet ${outcome.ticketCode} valable à partir du ${when(outcome.accessStartsAt)}`, 'ticket_not_yet_valid');
  }
  // Détails affichés au contrôleur pour vérifier l'identité et la catégorie.
  const detail = (await q(
    `SELECT k.ticket_code, k.checked_in_at, tt.name AS ticket_type, tt.access_conditions, o.buyer_name, o.reference
       FROM tickets k JOIN ticket_types tt ON tt.id = k.ticket_type_id JOIN ticket_orders o ON o.id = k.order_id
      WHERE k.qr_token_hash = digest($1, 'sha256')`, [body.qrToken])).rows[0];
  res.json({ checkIn: { ...outcome, ...toCamel(detail) } });
}));

// Entrées récentes (contrôle des entrées en direct)
creatorTicketingRouter.get('/:contestId/tickets/check-ins', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const r = await q(
    `SELECT k.ticket_code, k.checked_in_at, tt.name AS ticket_type, o.buyer_name, u.full_name AS checked_in_by
       FROM tickets k JOIN ticket_orders o ON o.id = k.order_id JOIN ticket_types tt ON tt.id = k.ticket_type_id
       LEFT JOIN users u ON u.id = k.checked_in_by
      WHERE o.contest_id = $1 AND k.status = 'checked_in'
      ORDER BY k.checked_in_at DESC LIMIT 50`, [contestId]);
  res.json({ checkIns: r.rows.map((x) => toCamel(x)) });
}));
