/**
 * Espace organisateur — module « vote » (phase 2) : catégories, sessions de vote et leurs règles,
 * résultats par session (globaux et par catégorie), historique des votes.
 * Monté sous /contests et sous l'alias /events. Droits : docs/permissions.md + docs/ARCHITECTURE_PHASE1.md §4.3.
 */
import { Router } from 'express';
import { z } from 'zod';
import { ah, HttpError, toCamel, uuidParam } from '../http.js';
import { q, withTx } from '../db.js';
import { requireAuth } from '../security.js';
import { needRole } from './contests.js';
import { resolveSession, sessionResults, resultsVisible, isOpenNow, type VotingSession } from '../voting/engine.js';

export const votingRouter = Router();
votingRouter.use(requireAuth);

// ---------- Catégories ----------
const categoryBody = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(2000).nullish(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
});

votingRouter.get('/:id/categories', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  const r = await q(`SELECT g.*, (SELECT count(*) FROM candidates c WHERE c.category_id = g.id AND c.is_active)::int AS candidates_count
                       FROM event_categories g WHERE g.contest_id = $1 ORDER BY g.sort_order, g.name`, [id]);
  res.json({ categories: r.rows.map((x) => toCamel(x)) });
}));

votingRouter.post('/:id/categories', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager']);
  const list = z.union([categoryBody, z.array(categoryBody).min(1).max(100)]).parse(req.body);
  const items = Array.isArray(list) ? list : [list];
  const rows = await withTx(req.user!.id, async (c) => {
    const out = [];
    for (const [i, it] of items.entries()) {
      out.push((await c.query('INSERT INTO event_categories (contest_id, name, description, sort_order) VALUES ($1,$2,$3,$4) RETURNING *',
        [id, it.name, it.description ?? null, it.sortOrder ?? i])).rows[0]);
    }
    return out;
  });
  res.status(201).json({ categories: rows.map((x) => toCamel(x)) });
}));

votingRouter.patch('/:id/categories/:catId', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const catId = uuidParam(req, 'catId');
  await needRole(req, id, ['owner', 'manager']);
  const b = categoryBody.partial().extend({ isActive: z.boolean().optional() }).parse(req.body);
  const r = await q(
    `UPDATE event_categories SET name = COALESCE($3, name),
            description = CASE WHEN $4::boolean THEN $5 ELSE description END,
            sort_order = COALESCE($6, sort_order), is_active = COALESCE($7, is_active)
      WHERE id = $2 AND contest_id = $1 RETURNING *`,
    [id, catId, b.name ?? null, b.description !== undefined, b.description ?? null, b.sortOrder ?? null, b.isActive ?? null]);
  if (!r.rows[0]) throw new HttpError(404, 'Catégorie introuvable', 'not_found');
  res.json({ category: toCamel(r.rows[0]) });
}));

votingRouter.delete('/:id/categories/:catId', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const catId = uuidParam(req, 'catId');
  await needRole(req, id, ['owner', 'manager']);
  // Refusé par la base si des éléments y sont rattachés : désactiver à la place.
  const r = await withTx(req.user!.id, (c) => c.query('DELETE FROM event_categories WHERE id = $2 AND contest_id = $1 RETURNING id', [id, catId]));
  if (!r.rows[0]) throw new HttpError(404, 'Catégorie introuvable', 'not_found');
  res.status(204).end();
}));

// ---------- Sessions de vote (« règles de vote ») ----------
const sessionShape = {
  name: z.string().trim().min(1).max(120),
  description: z.string().max(5000).nullish(),
  categoryId: z.string().uuid().nullish(),
  opensWithEvent: z.boolean(),                                    // false : votes ouverts plus tard, à la main
  voteType: z.enum(['free', 'paid', 'mixed']),
  votePriceXaf: z.number().int().min(0),
  maxChoicesPerVote: z.number().int().min(1).max(50),
  maxVotesPerOrder: z.number().int().min(1).max(100000).nullish(),
  maxVotesPerVoter: z.number().int().min(1).max(10000000).nullish(),
  freeVotesPerPeriod: z.number().int().min(0).max(100).nullable(),   // null : illimité (vote 100 % gratuit seulement)
  freeVotePeriodHours: z.number().int().min(1).max(720),
  resultsDisplay: z.enum(['realtime', 'on_close', 'hidden']),
  showVoteCounts: z.boolean(),
  participationConditions: z.string().max(5000).nullish(),
  specificRules: z.string().max(20000).nullish(),
  settings: z.record(z.string().max(60), z.union([z.string().max(500), z.number(), z.boolean(), z.null()]))
    .refine((o) => Object.keys(o).length <= 30, 'Trop de réglages spécifiques'),
  startsAt: z.coerce.date().nullish(),
  endsAt: z.coerce.date().nullish(),
  sortOrder: z.number().int().min(0).max(100000),
};
const SESSION_COLUMNS: Record<string, string> = {
  name: 'name', description: 'description', categoryId: 'category_id', opensWithEvent: 'follows_event_status',
  voteType: 'vote_type', votePriceXaf: 'vote_price_xaf', maxChoicesPerVote: 'max_choices_per_vote',
  maxVotesPerOrder: 'max_votes_per_order', maxVotesPerVoter: 'max_votes_per_voter', freeVotesPerPeriod: 'free_votes_per_period',
  freeVotePeriodHours: 'free_vote_period_hours', resultsDisplay: 'results_display', showVoteCounts: 'show_vote_counts',
  participationConditions: 'participation_conditions', specificRules: 'specific_rules', settings: 'settings',
  startsAt: 'starts_at', endsAt: 'ends_at', sortOrder: 'sort_order',
};
// Champs purement éditoriaux : le co-organisateur (manager) peut les modifier ; le reste est réservé au propriétaire.
const EDITORIAL = new Set(['name', 'description', 'participationConditions', 'specificRules', 'sortOrder']);

/** Cohérence de l'état FINAL (les champs absents du PATCH gardent leur valeur). */
function checkSessionState(next: { voteType: string; votePriceXaf: number; startsAt?: unknown; endsAt?: unknown }) {
  if (next.voteType === 'free' && next.votePriceXaf !== 0) throw new HttpError(422, 'Un vote gratuit ne peut pas avoir de prix.', 'invalid_vote_price');
  if (next.voteType !== 'free' && next.votePriceXaf < 100) throw new HttpError(422, 'Le prix minimum d’un vote payant est de 100 FCFA.', 'invalid_vote_price');
  if (next.startsAt && next.endsAt && new Date(next.endsAt as any).getTime() <= new Date(next.startsAt as any).getTime()) {
    throw new HttpError(422, 'La date de fermeture doit être postérieure à la date d’ouverture.', 'invalid_session_dates');
  }
}

const sessionView = (contest: { status: string }, s: VotingSession) => ({
  ...toCamel({ ...s, follows_event_status: undefined }),
  opensWithEvent: s.follows_event_status,
  isOpenNow: isOpenNow(contest, s),
  resultsPublic: resultsVisible(contest, s),
});

async function contestStatus(id: string): Promise<{ status: string }> {
  return (await q('SELECT status FROM contests WHERE id = $1', [id])).rows[0];
}

votingRouter.get('/:id/voting-sessions', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  const c = await contestStatus(id);
  const r = await q(`SELECT s.*, (SELECT COALESCE(sum(valid_votes), 0) FROM voting_session_counts k WHERE k.voting_session_id = s.id) AS total_votes
                       FROM voting_sessions s WHERE s.contest_id = $1 ORDER BY s.is_primary DESC, s.sort_order, s.created_at`, [id]);
  res.json({ votingSessions: r.rows.map((s) => ({ ...sessionView(c, s), totalVotes: Number(s.total_votes) })) });
}));

votingRouter.post('/:id/voting-sessions', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  const b = z.object({
    ...sessionShape,
    opensWithEvent: sessionShape.opensWithEvent.default(false),
    voteType: sessionShape.voteType.default('free'),
    votePriceXaf: sessionShape.votePriceXaf.default(0),
    maxChoicesPerVote: sessionShape.maxChoicesPerVote.default(1),
    freeVotesPerPeriod: sessionShape.freeVotesPerPeriod.default(1),
    freeVotePeriodHours: sessionShape.freeVotePeriodHours.default(24),
    resultsDisplay: sessionShape.resultsDisplay.default('realtime'),
    showVoteCounts: sessionShape.showVoteCounts.default(true),
    settings: sessionShape.settings.default({}),
    sortOrder: sessionShape.sortOrder.default(0),
  }).parse(req.body);
  checkSessionState(b);
  const row = await withTx(req.user!.id, async (c) => (await c.query(
    `INSERT INTO voting_sessions (contest_id, name, description, category_id, follows_event_status, vote_type, vote_price_xaf,
       max_choices_per_vote, max_votes_per_order, max_votes_per_voter, free_votes_per_period, free_vote_period_hours,
       results_display, show_vote_counts, participation_conditions, specific_rules, settings, starts_at, ends_at, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
    [id, b.name, b.description ?? null, b.categoryId ?? null, b.opensWithEvent, b.voteType, b.votePriceXaf, b.maxChoicesPerVote,
     b.maxVotesPerOrder ?? null, b.maxVotesPerVoter ?? null, b.freeVotesPerPeriod, b.freeVotePeriodHours, b.resultsDisplay,
     b.showVoteCounts, b.participationConditions ?? null, b.specificRules ?? null, JSON.stringify(b.settings),
     b.startsAt ?? null, b.endsAt ?? null, b.sortOrder])).rows[0]);
  res.status(201).json({ votingSession: sessionView(await contestStatus(id), row) });
}));

votingRouter.get('/:id/voting-sessions/:sid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const sid = uuidParam(req, 'sid');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  const s = await resolveSession(id, sid);
  const packs = await q('SELECT * FROM vote_packs WHERE voting_session_id = $1 AND is_active ORDER BY votes_count', [s.id]);
  res.json({ votingSession: sessionView(await contestStatus(id), s), packs: packs.rows.map((x) => toCamel(x)) });
}));

votingRouter.patch('/:id/voting-sessions/:sid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const sid = uuidParam(req, 'sid');
  const role = await needRole(req, id, ['owner', 'manager']);
  const b = z.object(sessionShape).partial().parse(req.body) as Record<string, any>;
  const keys = Object.keys(b).filter((k) => b[k] !== undefined);
  if (!keys.length) throw new HttpError(400, 'Aucun champ à modifier', 'empty_patch');
  if (role !== 'owner' && keys.some((k) => !EDITORIAL.has(k))) {
    throw new HttpError(403, 'Seul le propriétaire peut modifier les règles du vote', 'owner_permission_required');
  }
  const cur = await resolveSession(id, sid);
  checkSessionState({
    voteType: b.voteType ?? cur.vote_type, votePriceXaf: b.votePriceXaf ?? cur.vote_price_xaf,
    startsAt: b.startsAt === undefined ? cur.starts_at : b.startsAt, endsAt: b.endsAt === undefined ? cur.ends_at : b.endsAt,
  });
  const sets: string[] = []; const vals: unknown[] = [];
  for (const k of keys) {
    vals.push(k === 'settings' ? JSON.stringify(b[k]) : b[k]);
    sets.push(`${SESSION_COLUMNS[k]} = $${vals.length}`);
  }
  vals.push(sid, id);
  // Verrous après ouverture, limites plateforme, synchronisation avec le concours : portés par la base.
  const row = await withTx(req.user!.id, async (c) => (await c.query(
    `UPDATE voting_sessions SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND contest_id = $${vals.length} RETURNING *`, vals)).rows[0]);
  res.json({ votingSession: sessionView(await contestStatus(id), row) });
}));

votingRouter.delete('/:id/voting-sessions/:sid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const sid = uuidParam(req, 'sid');
  await needRole(req, id, ['owner']);
  // La base refuse la session principale et toute session déjà ouverte.
  const r = await withTx(req.user!.id, (c) => c.query('DELETE FROM voting_sessions WHERE id = $2 AND contest_id = $1 RETURNING id', [id, sid]));
  if (!r.rows[0]) throw new HttpError(404, 'Session de vote introuvable', 'voting_session_not_found');
  res.status(204).end();
}));

// Ouvrir / mettre en pause / reprendre / clore les votes, publier le classement.
// Ouvrir ou mettre en pause à la main fait passer la session en pilotage manuel (elle ne suit plus l'événement).
const SESSION_ACTIONS: Record<string, string> = {
  open: `status = 'open', follows_event_status = false`,
  pause: `status = 'paused', follows_event_status = false`,
  resume: `status = 'open', follows_event_status = false`,
  close: `status = 'closed'`,
  'publish-results': `results_published_at = COALESCE(results_published_at, now())`,
  'unpublish-results': `results_published_at = NULL`,
};
votingRouter.post('/:id/voting-sessions/:sid/actions/:action', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const sid = uuidParam(req, 'sid');
  await needRole(req, id, ['owner']);
  const set = SESSION_ACTIONS[req.params.action as string];
  if (!set) throw new HttpError(404, 'Action inconnue', 'not_found');
  await resolveSession(id, sid);
  const row = await withTx(req.user!.id, async (c) => (await c.query(
    `UPDATE voting_sessions SET ${set} WHERE id = $1 AND contest_id = $2 RETURNING *`, [sid, id])).rows[0]);
  res.json({ votingSession: sessionView(await contestStatus(id), row) });
}));

// ---------- Résultats et historique (équipe de l'événement) ----------
votingRouter.get('/:id/voting-sessions/:sid/results', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const sid = uuidParam(req, 'sid');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  const s = await resolveSession(id, sid);
  const out = await sessionResults(s, { activeOnly: false, withCounts: true });
  res.json({ session: { id: s.id, name: s.name, status: s.status, resultsPublic: resultsVisible(await contestStatus(id), s) }, ...out });
}));

votingRouter.get('/:id/voting-sessions/:sid/history', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const sid = uuidParam(req, 'sid');
  const role = await needRole(req, id, ['owner', 'manager']);
  const s = await resolveSession(id, sid);
  const bucket = req.query.bucket === 'day' ? 'day' : 'hour';
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const [timeline, orders] = await Promise.all([
    q(`SELECT date_trunc('${bucket}', v.created_at) AS bucket, sum(v.quantity)::bigint AS valid_votes,
              COALESCE(sum(v.quantity) FILTER (WHERE o.kind = 'paid'), 0)::bigint AS paid_votes,
              COALESCE(sum(v.quantity) FILTER (WHERE o.kind = 'free'), 0)::bigint AS free_votes,
              count(DISTINCT v.order_id)::int AS orders
         FROM votes v JOIN vote_orders o ON o.id = v.order_id
        WHERE v.voting_session_id = $1 AND v.is_valid
        GROUP BY 1 ORDER BY 1`, [s.id]),
    q(`SELECT o.reference, o.kind, o.status, o.votes_count${role === 'owner' ? ', o.subtotal_xaf, o.total_xaf' : ''},
              o.voter_phone_masked, o.created_at, o.confirmed_at,
              COALESCE(json_agg(json_build_object('number', c.number, 'name', c.name, 'quantity', ch.quantity) ORDER BY c.number)
                       FILTER (WHERE ch.candidate_id IS NOT NULL), '[]') AS choices
         FROM vote_orders o
         LEFT JOIN vote_order_choices ch ON ch.order_id = o.id
         LEFT JOIN candidates c ON c.id = ch.candidate_id
        WHERE o.voting_session_id = $1
        GROUP BY o.id ORDER BY o.created_at DESC LIMIT $2`, [s.id, limit]),
  ]);
  res.json({ bucket, timeline: timeline.rows.map((x) => toCamel(x)), operations: orders.rows.map((x) => toCamel(x)) });
}));
