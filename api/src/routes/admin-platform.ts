import { Router } from 'express';
import { z } from 'zod';
import { ah, HttpError, toCamel, uuidParam } from '../http.js';
import { q, withTx } from '../db.js';
import { requireAdmin } from '../security.js';
import { can, PERMISSIONS, requirePermission as perm, STAFF_ROLES, type StaffRole } from '../permissions.js';
import { TICKET_COMMISSION_BPS } from '../payments/payment.service.js';

/**
 * Administration VOTALLY, phase 6 : équipe et rôles, organisateurs, types d'événements, catégories,
 * transactions, commissions, litiges, modération, mini-sites et paramètres globaux.
 * Les routes historiques (KYC, remboursements, gel des fonds, fraude, retraits) restent dans admin.ts.
 */
export const adminPlatformRouter = Router();
adminPlatformRouter.use(requireAdmin);

const rows = (r: { rows: any[] }) => r.rows.map((x) => toCamel(x));
const term = (v: unknown) => z.string().trim().max(80).default('').parse(v ?? '');
const page = (v: unknown) => z.coerce.number().int().min(1).max(500).default(1).parse(v ?? 1);

// ---------- Mon rôle ----------
adminPlatformRouter.get('/me', ah(async (req, res) => {
  const role = (await q('SELECT staff_role FROM users WHERE id = $1', [req.user!.id])).rows[0]?.staff_role as StaffRole;
  res.json({ staffRole: role, permissions: PERMISSIONS.filter((p) => can(role, p)) });
}));

// ---------- Utilisateurs : rôle dans l'équipe ----------
adminPlatformRouter.patch('/users/:id/staff-role', perm('staff.manage'), ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const { staffRole } = z.object({ staffRole: z.enum(STAFF_ROLES).nullable() }).strict().parse(req.body);
  const user = await withTx(req.user!.id, async (c) => {
    const target = (await c.query('SELECT id, role, staff_role, account_status FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
    if (!target) throw new HttpError(404, 'Utilisateur introuvable', 'not_found');
    if (target.id === req.user!.id && staffRole !== 'super_admin') {
      throw new HttpError(409, 'Vous ne pouvez pas réduire vos propres droits', 'self_lockout');
    }
    if (target.staff_role === 'super_admin' && staffRole !== 'super_admin') {
      const supers = await c.query(`SELECT id FROM users WHERE staff_role = 'super_admin' AND account_status = 'active' AND deleted_at IS NULL FOR UPDATE`);
      if (supers.rows.filter((x) => x.id !== id).length === 0) throw new HttpError(409, 'Impossible de retirer le dernier super administrateur actif', 'last_admin');
    }
    return (await c.query(
      `UPDATE users SET role = $2, staff_role = $3 WHERE id = $1 RETURNING id, email, full_name, role, staff_role`,
      [id, staffRole ? 'admin' : 'creator', staffRole])).rows[0];
  });
  res.json({ user: toCamel(user) });
}));

// ---------- Organisateurs ----------
adminPlatformRouter.get('/organizers', perm('users.read'), ah(async (req, res) => {
  const t = term(req.query.q);
  const r = await q(
    `SELECT u.id, u.email, u.phone, u.full_name, u.kyc_status, u.account_status, u.created_at,
            count(c.id)::int AS events_count,
            count(c.id) FILTER (WHERE c.status IN ('active','paused'))::int AS live_events_count,
            COALESCE((SELECT sum(CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END)
                        FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
                       WHERE a.owner_user_id = u.id AND a.kind = 'liability'), 0)::bigint AS balance_xaf
       FROM users u JOIN contests c ON c.owner_id = u.id
      WHERE u.deleted_at IS NULL
        AND ($1 = '' OR u.email::text ILIKE '%' || $1 || '%' OR u.phone ILIKE '%' || $1 || '%' OR u.full_name ILIKE '%' || $1 || '%')
      GROUP BY u.id ORDER BY max(c.created_at) DESC LIMIT 100`, [t]);
  res.json({ items: rows(r) });
}));

// ---------- Types d'événements ----------
const MODULES = ['participants', 'categories', 'voting', 'results', 'ticketing'] as const;
const label = z.object({ fr: z.string().trim().min(2).max(60), en: z.string().trim().max(60).optional() });
const typeShape = {
  label,
  description: z.object({ fr: z.string().trim().max(300).optional(), en: z.string().trim().max(300).optional() }).default({}),
  vocabulary: z.object({ participant: z.object({ fr: z.string().trim().min(2).max(40), fr_pl: z.string().trim().min(2).max(40) }).optional() }).default({}),
  defaultModules: z.array(z.enum(MODULES)).max(5).default([]),
  allowedModules: z.array(z.enum(MODULES)).max(5).default([]),
  sortOrder: z.number().int().min(0).max(10_000).default(500),
  isActive: z.boolean().default(true),
};
const typeCreate = z.object({ code: z.string().regex(/^[a-z][a-z0-9_]{2,39}$/, 'Code : 3 à 40 caractères minuscules, chiffres ou _'), ...typeShape }).strict();
const typePatch = z.object(typeShape).partial().strict();
const modulesOk = (d?: string[], a?: string[]) => {
  if (d && a && d.some((m) => a.includes(m))) throw new HttpError(422, 'Un module ne peut pas être à la fois activé par défaut et proposé', 'modules_overlap');
};

adminPlatformRouter.get('/event-types', perm('events.read'), ah(async (_req, res) => {
  const r = await q(`SELECT t.*, (SELECT count(*) FROM contests c WHERE c.event_type = t.code)::int AS events_count
                       FROM event_types t ORDER BY t.sort_order, t.code`);
  res.json({ items: rows(r), modules: MODULES });
}));
adminPlatformRouter.post('/event-types', perm('catalog.manage'), ah(async (req, res) => {
  const b = typeCreate.parse(req.body);
  modulesOk(b.defaultModules, b.allowedModules);
  const r = await withTx(req.user!.id, (c) => c.query(
    `INSERT INTO event_types (code, label, description, vocabulary, default_modules, allowed_modules, sort_order, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [b.code, b.label, b.description, b.vocabulary, b.defaultModules, b.allowedModules, b.sortOrder, b.isActive]));
  await q(`SELECT audit($1, 'admin', 'event_type.create', 'event_types', $2, NULL, $3)`, [req.user!.id, b.code, JSON.stringify(b)]);
  res.status(201).json({ eventType: toCamel(r.rows[0]) });
}));
adminPlatformRouter.patch('/event-types/:code', perm('catalog.manage'), ah(async (req, res) => {
  const code = z.string().regex(/^[a-z][a-z0-9_]{2,39}$/).parse(req.params.code);
  const b = typePatch.parse(req.body);
  const r = await withTx(req.user!.id, async (c) => {
    const cur = (await c.query('SELECT default_modules, allowed_modules FROM event_types WHERE code = $1 FOR UPDATE', [code])).rows[0];
    if (!cur) throw new HttpError(404, 'Type introuvable', 'not_found');
    modulesOk(b.defaultModules ?? cur.default_modules, b.allowedModules ?? cur.allowed_modules);
    const cols: Record<string, string> = { label: 'label', description: 'description', vocabulary: 'vocabulary', defaultModules: 'default_modules',
      allowedModules: 'allowed_modules', sortOrder: 'sort_order', isActive: 'is_active' };
    const sets: string[] = []; const vals: unknown[] = [code];
    for (const [k, col] of Object.entries(cols)) {
      const v = (b as Record<string, unknown>)[k];
      if (v === undefined) continue;
      vals.push(v); sets.push(`${col} = $${vals.length}`);
    }
    if (!sets.length) throw new HttpError(400, 'Aucun champ à modifier', 'empty_patch');
    return c.query(`UPDATE event_types SET ${sets.join(', ')} WHERE code = $1 RETURNING *`, vals);
  });
  res.json({ eventType: toCamel(r.rows[0]) });
}));

// ---------- Catégories de la plateforme ----------
const catShape = { label: z.string().trim().min(2).max(60), sortOrder: z.number().int().min(0).max(10_000).default(500), isActive: z.boolean().default(true) };
adminPlatformRouter.get('/categories', perm('events.read'), ah(async (_req, res) => {
  const r = await q(`SELECT p.*, (SELECT count(*) FROM contests c WHERE c.category_code = p.code)::int AS events_count
                       FROM platform_categories p ORDER BY p.sort_order, p.label`);
  res.json({ items: rows(r) });
}));
adminPlatformRouter.post('/categories', perm('catalog.manage'), ah(async (req, res) => {
  const b = z.object({ code: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, 'Code : 2 à 40 caractères minuscules, chiffres ou _'), ...catShape }).strict().parse(req.body);
  const r = await withTx(req.user!.id, (c) => c.query(
    'INSERT INTO platform_categories (code, label, sort_order, is_active) VALUES ($1,$2,$3,$4) RETURNING *', [b.code, b.label, b.sortOrder, b.isActive]));
  await q(`SELECT audit($1, 'admin', 'category.create', 'platform_categories', $2, NULL, $3)`, [req.user!.id, b.code, JSON.stringify(b)]);
  res.status(201).json({ category: toCamel(r.rows[0]) });
}));
adminPlatformRouter.patch('/categories/:code', perm('catalog.manage'), ah(async (req, res) => {
  const code = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).parse(req.params.code);
  const b = z.object(catShape).partial().strict().parse(req.body);
  const before = (await q('SELECT * FROM platform_categories WHERE code = $1', [code])).rows[0];
  if (!before) throw new HttpError(404, 'Catégorie introuvable', 'not_found');
  const r = await withTx(req.user!.id, (c) => c.query(
    `UPDATE platform_categories SET label = COALESCE($2, label), sort_order = COALESCE($3, sort_order), is_active = COALESCE($4, is_active)
      WHERE code = $1 RETURNING *`, [code, b.label ?? null, b.sortOrder ?? null, b.isActive ?? null]));
  await q(`SELECT audit($1, 'admin', 'category.update', 'platform_categories', $2, $3, $4)`,
    [req.user!.id, code, JSON.stringify(before), JSON.stringify(r.rows[0])]);
  res.json({ category: toCamel(r.rows[0]) });
}));

// ---------- Événements (vue enrichie) ----------
adminPlatformRouter.get('/events', perm('events.read'), ah(async (req, res) => {
  const t = term(req.query.q);
  const status = z.enum(['draft', 'active', 'paused', 'closed', 'archived']).optional().parse(req.query.status || undefined);
  const r = await q(
    `SELECT c.id, c.name, c.slug, c.status, c.event_type, et.label AS event_type_label, c.ticketing_enabled, c.created_at,
            c.starts_at, c.ends_at, c.payout_frozen_at, c.payout_frozen_reason, c.moderation_hidden_at, c.moderation_reason,
            u.full_name AS owner_name, u.email AS owner_email,
            (SELECT count(*) FROM candidates WHERE contest_id = c.id AND is_active)::int AS participants_count,
            (SELECT COALESCE(sum(valid_votes), 0) FROM candidate_vote_counts WHERE contest_id = c.id)::bigint AS total_votes,
            (SELECT count(*) FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE o.contest_id = c.id AND o.status = 'confirmed')::int AS tickets_sold,
            (SELECT COALESCE(sum(subtotal_xaf), 0) FROM vote_orders WHERE contest_id = c.id AND kind = 'paid' AND status = 'confirmed')::bigint AS vote_gross_xaf,
            (SELECT COALESCE(sum(subtotal_xaf), 0) FROM ticket_orders WHERE contest_id = c.id AND status = 'confirmed')::bigint AS ticket_gross_xaf
       FROM contests c JOIN users u ON u.id = c.owner_id JOIN event_types et ON et.code = c.event_type
      WHERE ($1 = '' OR c.name ILIKE '%' || $1 || '%' OR c.slug::text ILIKE '%' || $1 || '%' OR u.email::text ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR c.status = $2)
      ORDER BY c.created_at DESC LIMIT 100`, [t, status ?? null]);
  res.json({ items: rows(r) });
}));

// ---------- Modération ----------
adminPlatformRouter.post('/events/:id/hide', perm('events.moderate'), ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).strict().parse(req.body);
  const r = await withTx(req.user!.id, (c) => c.query(
    `UPDATE contests SET moderation_hidden_at = now(), moderation_reason = $2, moderated_by = $3
      WHERE id = $1 AND moderation_hidden_at IS NULL RETURNING id`, [id, reason, req.user!.id]));
  if (!r.rows[0]) throw new HttpError(409, 'Événement introuvable ou déjà masqué', 'not_visible');
  res.json({ ok: true });
}));
adminPlatformRouter.post('/events/:id/unhide', perm('events.moderate'), ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const r = await withTx(req.user!.id, (c) => c.query(
    `UPDATE contests SET moderation_hidden_at = NULL, moderation_reason = NULL, moderated_by = $2
      WHERE id = $1 AND moderation_hidden_at IS NOT NULL RETURNING id`, [id, req.user!.id]));
  if (!r.rows[0]) throw new HttpError(409, 'Événement introuvable ou non masqué', 'not_hidden');
  res.json({ ok: true });
}));

// ---------- Mini-sites ----------
adminPlatformRouter.get('/websites', perm('events.read'), ah(async (req, res) => {
  const t = term(req.query.q);
  const r = await q(
    `SELECT c.id AS contest_id, c.name, c.slug, c.status, c.moderation_hidden_at, w.theme_code, w.draft_version, w.published_version,
            w.published_at, w.custom_domain, w.domain_verified_at, w.updated_at, u.full_name AS owner_name, u.email AS owner_email
       FROM event_websites w JOIN contests c ON c.id = w.contest_id JOIN users u ON u.id = c.owner_id
      WHERE ($1 = '' OR c.name ILIKE '%' || $1 || '%' OR c.slug::text ILIKE '%' || $1 || '%' OR w.custom_domain::text ILIKE '%' || $1 || '%')
      ORDER BY w.updated_at DESC LIMIT 100`, [t]);
  res.json({ items: rows(r) });
}));

// ---------- Transactions (votes VT- et billets TK- séparés par leur type) ----------
adminPlatformRouter.get('/transactions', perm('finance.read'), ah(async (req, res) => {
  const type = z.enum(['vote', 'ticket']).optional().parse(req.query.type || undefined);
  const status = z.enum(['pending', 'succeeded', 'failed', 'expired', 'refunded', 'cancelled']).optional().parse(req.query.status || undefined);
  const t = term(req.query.q); const p = page(req.query.page);
  const r = await q(
    `SELECT pt.transaction_type, pt.payment_id, pt.order_reference, pt.contest_id, c.name AS contest_name, pt.provider,
            pt.provider_reference, pt.status, pt.amount_xaf, pt.fee_xaf, pt.subtotal_xaf, pt.commission_rate_bps, pt.commission_xaf,
            pt.creator_net_xaf, pt.needs_refund, pt.initiated_at, pt.completed_at
       FROM payment_transactions pt JOIN contests c ON c.id = pt.contest_id
      WHERE ($1::text IS NULL OR pt.transaction_type = $1) AND ($2::text IS NULL OR pt.status = $2)
        AND ($3 = '' OR pt.order_reference ILIKE '%' || $3 || '%' OR pt.provider_reference ILIKE '%' || $3 || '%' OR c.name ILIKE '%' || $3 || '%')
      ORDER BY pt.initiated_at DESC LIMIT 51 OFFSET $4`, [type ?? null, status ?? null, t, (p - 1) * 50]);
  res.json({ items: rows(r).slice(0, 50), page: p, hasMore: r.rows.length > 50 });
}));

// ---------- Commissions (lues dans le grand livre : comptes de revenu distincts votes / billets) ----------
adminPlatformRouter.get('/commissions', perm('finance.read'), ah(async (_req, res) => {
  const totals = (await q(
    `SELECT a.code, COALESCE(sum(CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END), 0)::bigint AS amount_xaf
       FROM ledger_accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id
      WHERE a.code IN ('REVENUE:COMMISSION', 'REVENUE:COMMISSION:TICKETING') GROUP BY a.code`)).rows;
  const by = (code: string) => Number(totals.find((x) => x.code === code)?.amount_xaf ?? 0);
  const monthly = await q(
    `SELECT to_char(date_trunc('month', e.created_at AT TIME ZONE 'Africa/Douala'), 'YYYY-MM') AS month,
            COALESCE(sum(CASE WHEN a.code = 'REVENUE:COMMISSION' THEN (CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END) END), 0)::bigint AS votes_xaf,
            COALESCE(sum(CASE WHEN a.code = 'REVENUE:COMMISSION:TICKETING' THEN (CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END) END), 0)::bigint AS tickets_xaf
       FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
      WHERE a.code IN ('REVENUE:COMMISSION', 'REVENUE:COMMISSION:TICKETING') AND e.created_at > now() - interval '12 months'
      GROUP BY 1 ORDER BY 1 DESC`);
  const events = await q(
    `SELECT c.id, c.name, c.slug,
            COALESCE(sum(CASE WHEN a.code = 'REVENUE:COMMISSION' THEN (CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END) END), 0)::bigint AS votes_xaf,
            COALESCE(sum(CASE WHEN a.code = 'REVENUE:COMMISSION:TICKETING' THEN (CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END) END), 0)::bigint AS tickets_xaf
       FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id JOIN contests c ON c.id = e.contest_id
      WHERE a.code IN ('REVENUE:COMMISSION', 'REVENUE:COMMISSION:TICKETING')
      GROUP BY c.id ORDER BY sum(e.amount_xaf) DESC LIMIT 20`);
  const voteBps = Number((await q('SELECT current_commission_bps() AS v')).rows[0].v);
  res.json({
    rates: { voteBps, ticketBps: TICKET_COMMISSION_BPS },
    totals: { votesXaf: by('REVENUE:COMMISSION'), ticketsXaf: by('REVENUE:COMMISSION:TICKETING') },
    monthly: rows(monthly).map((m: any) => ({ ...m, votesXaf: Number(m.votesXaf), ticketsXaf: Number(m.ticketsXaf) })),
    events: rows(events).map((m: any) => ({ ...m, votesXaf: Number(m.votesXaf), ticketsXaf: Number(m.ticketsXaf) })),
  });
}));

// ---------- Litiges ----------
const DISPUTE_STATUS = ['open', 'investigating', 'resolved', 'rejected'] as const;
adminPlatformRouter.get('/disputes', perm('disputes.read'), ah(async (req, res) => {
  const status = z.enum(DISPUTE_STATUS).optional().parse(req.query.status || undefined);
  const r = await q(
    `SELECT d.id, d.reference, d.transaction_type, d.transaction_reference, d.subject, d.status, d.opened_at, d.closed_at,
            c.name AS contest_name, a.full_name AS assigned_name, a.email AS assigned_email
       FROM disputes d LEFT JOIN contests c ON c.id = d.contest_id LEFT JOIN users a ON a.id = d.assigned_to
      WHERE ($1::text IS NULL OR d.status = $1) ORDER BY d.opened_at DESC LIMIT 100`, [status ?? null]);
  res.json({ items: rows(r) });
}));

/** Retrouve la transaction visée : commande de votes (VT-…), de billets (TK-…) ou retrait (identifiant). */
async function resolveTransaction(type: 'vote' | 'ticket' | 'payout' | 'other', ref: string | undefined) {
  if (type === 'other') return { contestId: null, vote: null, ticket: null, payout: null };
  if (!ref) throw new HttpError(422, 'Référence de la transaction requise', 'reference_required');
  if (type === 'payout') {
    const p = /^[0-9a-f-]{36}$/i.test(ref) ? (await q('SELECT id FROM payouts WHERE id = $1', [ref])).rows[0] : null;
    if (!p) throw new HttpError(404, 'Retrait introuvable', 'transaction_not_found');
    return { contestId: null, vote: null, ticket: null, payout: p.id };
  }
  const r = (await q(
    `SELECT payment_id, contest_id FROM payment_transactions WHERE transaction_type = $1 AND (order_reference = $2 OR provider_reference = $2)
      ORDER BY initiated_at DESC LIMIT 1`, [type, ref])).rows[0];
  if (!r) throw new HttpError(404, type === 'vote' ? 'Aucun paiement de votes avec cette référence' : 'Aucun paiement de billets avec cette référence', 'transaction_not_found');
  return { contestId: r.contest_id, vote: type === 'vote' ? r.payment_id : null, ticket: type === 'ticket' ? r.payment_id : null, payout: null };
}

adminPlatformRouter.post('/disputes', perm('disputes.manage'), ah(async (req, res) => {
  const b = z.object({
    transactionType: z.enum(['vote', 'ticket', 'payout', 'other']),
    transactionReference: z.string().trim().max(120).optional(),
    contestId: z.string().uuid().optional(),
    complainantName: z.string().trim().max(120).optional(),
    complainantContact: z.string().trim().max(160).optional(),
    subject: z.string().trim().min(5).max(200),
    description: z.string().trim().min(5).max(5000),
  }).strict().parse(req.body);
  const tx = await resolveTransaction(b.transactionType, b.transactionReference || undefined);
  const r = await withTx(req.user!.id, (c) => c.query(
    `INSERT INTO disputes (transaction_type, contest_id, vote_payment_id, ticket_payment_id, payout_id, transaction_reference,
                           complainant_name, complainant_contact, subject, description, opened_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id, reference`,
    [b.transactionType, tx.contestId ?? b.contestId ?? null, tx.vote, tx.ticket, tx.payout, b.transactionReference || null,
     b.complainantName || null, b.complainantContact || null, b.subject, b.description, req.user!.id]));
  res.status(201).json({ dispute: toCamel(r.rows[0]) });
}));

adminPlatformRouter.get('/disputes/:id', perm('disputes.read'), ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const d = (await q(
    `SELECT d.*, c.name AS contest_name, c.slug AS contest_slug, c.payout_frozen_at, o.full_name AS opened_by_name,
            pt.status AS payment_status, pt.amount_xaf AS payment_amount_xaf, pt.order_reference, pt.provider_reference AS payment_provider_reference,
            po.status AS payout_status, po.amount_xaf AS payout_amount_xaf
       FROM disputes d LEFT JOIN contests c ON c.id = d.contest_id LEFT JOIN users o ON o.id = d.opened_by
       LEFT JOIN payment_transactions pt ON pt.payment_id = COALESCE(d.vote_payment_id, d.ticket_payment_id)
                                         AND pt.transaction_type = d.transaction_type
       LEFT JOIN payouts po ON po.id = d.payout_id
      WHERE d.id = $1`, [id])).rows[0];
  if (!d) throw new HttpError(404, 'Litige introuvable', 'not_found');
  const notes = await q(`SELECT n.id, n.body, n.created_at, u.full_name AS author_name, u.email AS author_email
                           FROM dispute_notes n JOIN users u ON u.id = n.author_id WHERE n.dispute_id = $1 ORDER BY n.created_at`, [id]);
  const staff = await q(`SELECT id, full_name, email, staff_role FROM users WHERE role = 'admin' AND account_status = 'active' AND deleted_at IS NULL ORDER BY full_name`);
  res.json({ dispute: toCamel(d), notes: rows(notes), staff: rows(staff) });
}));

adminPlatformRouter.patch('/disputes/:id', perm('disputes.manage'), ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const b = z.object({
    status: z.enum(DISPUTE_STATUS).optional(),
    resolution: z.string().trim().min(5).max(3000).optional(),
    assignedTo: z.string().uuid().nullable().optional(),
  }).strict().parse(req.body);
  if (b.assignedTo) {
    const ok = (await q(`SELECT 1 FROM users WHERE id = $1 AND role = 'admin' AND account_status = 'active'`, [b.assignedTo])).rows[0];
    if (!ok) throw new HttpError(422, 'Le litige ne peut être assigné qu\'à un membre actif de l\'équipe', 'invalid_assignee');
  }
  const r = await withTx(req.user!.id, (c) => c.query(
    `UPDATE disputes SET status = COALESCE($2, status), resolution = COALESCE($3, resolution),
            assigned_to = CASE WHEN $4 THEN $5::uuid ELSE assigned_to END
      WHERE id = $1 RETURNING id, reference, status, resolution, assigned_to, closed_at`,
    [id, b.status ?? null, b.resolution ?? null, b.assignedTo !== undefined, b.assignedTo ?? null]));
  if (!r.rows[0]) throw new HttpError(404, 'Litige introuvable', 'not_found');
  res.json({ dispute: toCamel(r.rows[0]) });
}));

adminPlatformRouter.post('/disputes/:id/notes', perm('disputes.manage'), ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const { body } = z.object({ body: z.string().trim().min(2).max(3000) }).strict().parse(req.body);
  const r = await q('INSERT INTO dispute_notes (dispute_id, author_id, body) SELECT id, $2, $3 FROM disputes WHERE id = $1 RETURNING id', [id, req.user!.id, body]);
  if (!r.rows[0]) throw new HttpError(404, 'Litige introuvable', 'not_found');
  res.status(201).json({ ok: true });
}));

// ---------- Paramètres globaux ----------
/** Paramètres modifiables et bornes. Les taux de commission ne sont pas modifiables ici (décision : 8 % votes, 5 % billets, tous types). */
export const EDITABLE_SETTINGS: Record<string, { min: number; max: number; label: string }> = {
  min_payout_xaf: { min: 500, max: 1_000_000, label: 'Montant minimum d\'un retrait (FCFA)' },
  payout_delay_hours: { min: 0, max: 720, label: 'Délai de sécurité après clôture avant retrait (heures)' },
  paid_grace_minutes: { min: 0, max: 120, label: 'Délai de grâce des paiements après clôture (minutes)' },
  order_expiry_minutes: { min: 5, max: 120, label: 'Validité d\'une commande en attente de paiement (minutes)' },
  otp_ttl_minutes: { min: 2, max: 60, label: 'Validité d\'un code de vérification (minutes)' },
  max_votes_per_order: { min: 1, max: 100_000, label: 'Nombre maximum de votes par commande' },
};
adminPlatformRouter.get('/settings', perm('settings.read'), ah(async (_req, res) => {
  const r = await q('SELECT key, value, description, updated_at FROM platform_settings ORDER BY key');
  res.json({
    items: r.rows.map((x) => ({ ...toCamel(x), editable: !!EDITABLE_SETTINGS[x.key], bounds: EDITABLE_SETTINGS[x.key] ?? null })),
    fixed: { ticketCommissionBps: TICKET_COMMISSION_BPS },
  });
}));
adminPlatformRouter.patch('/settings/:key', perm('settings.manage'), ah(async (req, res) => {
  const key = String(req.params.key);
  const rule = EDITABLE_SETTINGS[key];
  if (!rule) throw new HttpError(403, 'Ce paramètre n\'est pas modifiable depuis l\'administration', 'setting_locked');
  const { value } = z.object({ value: z.number().int().min(rule.min).max(rule.max) }).strict().parse(req.body);
  // Le trigger trg_audit_settings journalise l'ancienne et la nouvelle valeur avec l'auteur.
  const r = await withTx(req.user!.id, (c) => c.query('UPDATE platform_settings SET value = to_jsonb($2::bigint) WHERE key = $1 RETURNING key, value, updated_at', [key, value]));
  if (!r.rows[0]) throw new HttpError(404, 'Paramètre introuvable', 'not_found');
  res.json({ setting: toCamel(r.rows[0]) });
}));
