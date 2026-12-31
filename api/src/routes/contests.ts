import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { ah, HttpError, toCamel, uuidParam } from '../http.js';
import { q, withTx } from '../db.js';
import { config } from '../config.js';
import { randomToken, requireAuth, sha256 } from '../security.js';
import { processImage } from '../images.js';
import { bodyBuffer, checkQuota, rawFile, storeFile } from './media.js';
import { ticketSettingsSchema } from '../ticketing/look.js';

export const contestsRouter = Router();
contestsRouter.use(requireAuth);

export type Role = 'owner' | 'manager' | 'viewer';

export async function needRole(req: Request, contestId: string, allowed: Role[]): Promise<Role> {
  const r = await q('SELECT role FROM contest_members WHERE contest_id = $1 AND user_id = $2 AND status = \'active\'', [contestId, req.user!.id]);
  const role = r.rows[0]?.role as Role | undefined;
  if (!role) throw new HttpError(404, 'Concours introuvable', 'not_found');            // ne révèle pas l'existence
  if (!allowed.includes(role)) throw new HttpError(403, 'Droits insuffisants pour cette action', 'forbidden');
  return role;
}

export function slugify(s: string): string {
  const base = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');
  return base.length >= 3 ? base : 'concours';
}

// Forme des champs SANS valeur par défaut : sert au PATCH (seuls les champs envoyés changent).
const contestShape = {
  name: z.string().trim().min(3).max(120),
  slug: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/, 'Le slug doit contenir 3 à 32 caractères minuscules, chiffres ou tirets.').optional(),
  description: z.string().max(5000).nullish(),
  rules: z.string().max(20000).nullish(),
  organizerName: z.string().max(120).nullish(),
  category: z.string().max(80).nullish(),
  categoryCode: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).nullish(),
  eventType: z.string().regex(/^[a-z][a-z0-9_]{2,39}$/),
  voteType: z.enum(['free', 'paid', 'mixed']),
  votePriceXaf: z.number().int().min(0),
  startsAt: z.coerce.date().nullish(),
  endsAt: z.coerce.date().nullish(),
  visibility: z.enum(['public', 'private']),
  /** Phase 7 : apparaître dans « Découvrir » et les pages de catégories (jamais pour un événement privé). */
  listedInDiscovery: z.boolean(),
  accessPassword: z.string().min(4).max(100).nullish(),
  resultsDisplay: z.enum(['realtime', 'on_close', 'hidden']),
  maxChoicesPerVote: z.number().int().min(1).max(50),
  freeVotesPerPeriod: z.number().int().min(0).max(100).nullable(),   // null : illimité (vote 100 % gratuit seulement, migration 040)
  freeVotePeriodHours: z.number().int().min(1).max(720),
  defaultLocale: z.enum(['fr', 'en']),
  theme: z.record(z.string(), z.any()),
  siteContent: z.object({
    tagline: z.string().max(180).nullish(),
    concept: z.string().max(5000).nullish(),
    objectives: z.string().max(3000).nullish(),
    location: z.string().max(180).nullish(),
    eligibility: z.string().max(2000).nullish(),
    contactEmail: z.string().email().max(254).nullish(),
    contactPhone: z.string().max(32).nullish(),
    websiteUrl: z.string().max(500).url().refine((v) => /^https?:\/\//i.test(v), 'URL HTTP(S) requise').nullish(),
    instagramUrl: z.string().url().refine((v) => /^https?:\/\//i.test(v), 'URL HTTP(S) requise').max(500).nullish(),
    facebookUrl: z.string().url().refine((v) => /^https?:\/\//i.test(v), 'URL HTTP(S) requise').max(500).nullish(),
    /** 036 : concours de beauté, public du concours (Miss seulement, Mister seulement ou les deux) : adapte le vocabulaire. */
    audience: z.enum(['miss', 'mister', 'both']).nullish(),
  }),
};
// Création : les valeurs par défaut s'appliquent ici seulement.
const contestFields = z.object({
  ...contestShape,
  /** Format choisi à la création, jamais modifié ensuite : avec vote (historique) ou billetterie seule. */
  eventMode: z.enum(['voting', 'ticketing_only']).default('voting'),
  /** Billetterie seule : date, heures et lieu de l'événement (enregistrés dans les réglages des billets, 033). */
  eventInfo: ticketSettingsSchema.shape.event.optional(),
  eventType: contestShape.eventType.default('contest'),
  voteType: contestShape.voteType.default('free'),
  votePriceXaf: contestShape.votePriceXaf.default(0),
  visibility: contestShape.visibility.default('public'),
  listedInDiscovery: contestShape.listedInDiscovery.default(true),
  resultsDisplay: contestShape.resultsDisplay.default('realtime'),
  maxChoicesPerVote: contestShape.maxChoicesPerVote.default(1),
  freeVotesPerPeriod: contestShape.freeVotesPerPeriod.default(1),
  freeVotePeriodHours: contestShape.freeVotePeriodHours.default(24),
  defaultLocale: contestShape.defaultLocale.default('fr'),
  theme: contestShape.theme.default({}),
  siteContent: contestShape.siteContent.default({}),
}).superRefine((b, ctx) => {
  // Un concours privé doit toujours être protégé : le contrôle public se base sur ce hash.
  if (b.visibility === 'private' && !b.accessPassword) {
    ctx.addIssue({ code: 'custom', path: ['accessPassword'], message: 'Un mot de passe est obligatoire pour un concours privé.' });
  }
  if (b.startsAt && b.endsAt && b.endsAt <= b.startsAt) {
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'La date de fin doit être postérieure à la date de début.' });
  }
  if (b.eventMode === 'ticketing_only') {
    if (b.voteType !== 'free' || b.votePriceXaf !== 0) {
      ctx.addIssue({ code: 'custom', path: ['voteType'], message: 'Un événement en billetterie seule n’a pas de vote.' });
    }
    return;
  }
  if (Object.values(b.eventInfo ?? {}).some((v) => v != null)) ctx.addIssue({ code: 'custom', path: ['eventInfo'], message: 'Les informations de billetterie se règlent dans la rubrique « Billetterie ».' });
  if (b.voteType !== 'free' && b.votePriceXaf < 100) {
    ctx.addIssue({ code: 'custom', path: ['votePriceXaf'], message: 'Le prix minimum d’un vote payant est de 100 FCFA.' });
  }
  if (b.voteType === 'free' && b.votePriceXaf !== 0) {
    ctx.addIssue({ code: 'custom', path: ['votePriceXaf'], message: 'Un concours gratuit ne peut pas avoir de prix de vote.' });
  }
});
const contestPatch = z.object(contestShape).partial().superRefine((b, ctx) => {
  if (b.startsAt && b.endsAt && b.endsAt <= b.startsAt) {
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'La date de fin doit être postérieure à la date de début.' });
  }
  if (b.voteType !== undefined && b.voteType !== 'free' && b.votePriceXaf !== undefined && b.votePriceXaf < 100) {
    ctx.addIssue({ code: 'custom', path: ['votePriceXaf'], message: 'Le prix minimum d’un vote payant est de 100 FCFA.' });
  }
  if (b.voteType === 'free' && b.votePriceXaf !== undefined && b.votePriceXaf !== 0) {
    ctx.addIssue({ code: 'custom', path: ['votePriceXaf'], message: 'Un concours gratuit ne peut pas avoir de prix de vote.' });
  }
});


const COLUMNS: Record<string, string> = {
  name: 'name', description: 'description', rules: 'rules', organizerName: 'organizer_name', category: 'category', categoryCode: 'category_code', eventType: 'event_type',
  voteType: 'vote_type', votePriceXaf: 'vote_price_xaf', startsAt: 'starts_at', endsAt: 'ends_at', visibility: 'visibility',
  resultsDisplay: 'results_display', maxChoicesPerVote: 'max_choices_per_vote', freeVotesPerPeriod: 'free_votes_per_period',
  freeVotePeriodHours: 'free_vote_period_hours', listedInDiscovery: 'listed_in_discovery', defaultLocale: 'default_locale', theme: 'theme', siteContent: 'site_content', slug: 'slug',
};

const publicContest = (r: any) => { const { access_password_hash, ...rest } = r; return toCamel({ ...rest, has_password: !!access_password_hash }); };

// ---------- Concours ----------
contestsRouter.post('/', ah(async (req, res) => {
  const b = contestFields.parse(req.body);
  // Billetterie seule sans type précisé : « Spectacle, concert ou soirée » plutôt que « Concours ».
  if (b.eventMode === 'ticketing_only' && req.body?.eventType === undefined) b.eventType = 'show';
  const pwHash = b.accessPassword ? await bcrypt.hash(b.accessPassword, config.BCRYPT_COST) : null;
  const wantedSlug = b.slug ? b.slug.toLowerCase() : null;

  for (let attempt = 0; attempt < 4; attempt++) {
    const slug = wantedSlug ?? (attempt === 0 ? slugify(b.name) : `${slugify(b.name).slice(0, 30)}-${Math.random().toString(36).slice(2, 6)}`);
    try {
      const contest = await withTx(req.user!.id, async (c) => (await c.query(
        `INSERT INTO contests (owner_id, name, slug, description, rules, organizer_name, category, vote_type, vote_price_xaf,
           starts_at, ends_at, visibility, access_password_hash, results_display, max_choices_per_vote,
           free_votes_per_period, free_vote_period_hours, default_locale, theme, site_content, event_type, category_code, listed_in_discovery,
           event_mode, ticket_settings)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING *`,
        [req.user!.id, b.name, slug, b.description ?? null, b.rules ?? null, b.organizerName ?? null, b.category ?? null, b.voteType,
         b.votePriceXaf, b.startsAt ?? null, b.endsAt ?? null, b.visibility, pwHash, b.resultsDisplay, b.maxChoicesPerVote,
         b.freeVotesPerPeriod, b.freeVotePeriodHours, b.defaultLocale, JSON.stringify(b.theme), JSON.stringify(b.siteContent), b.eventType, b.categoryCode ?? null, b.listedInDiscovery,
         b.eventMode, JSON.stringify(b.eventInfo ? ticketSettingsSchema.parse({ event: b.eventInfo }) : {})])).rows[0]);
      return res.status(201).json({ contest: publicContest(contest), url: `https://${contest.slug}.votally.com` });
    } catch (e: any) {
      const taken = e.code === '23505' && e.constraint?.includes('slug');
      const reserved = e.code === '23514' && /Slug réservé/.test(String(e.message));
      if ((taken || reserved) && !wantedSlug) continue;   // slug automatique déjà pris ou réservé : on réessaie avec un suffixe
      throw e;
    }
  }
  throw new HttpError(409, 'Impossible de générer un slug unique, précise-en un', 'slug_taken');
}));

// Tableau de bord organisateur (phase 6) : tous mes événements avec type, statut, dates, participants, votes,
// meneur du classement, billetterie et mini-site. Les recettes (séparées votes / billets) ne sont
// renvoyées que pour les événements dont je suis propriétaire.
contestsRouter.get('/', ah(async (req, res) => {
  const r = await q(
    `SELECT c.*, m.role AS my_role, et.label AS event_type_label, jsonb_build_object('participant', COALESCE(et.setup #> ARRAY['audiences', c.site_content->>'audience', 'participant'], et.vocabulary->'participant')) AS event_type_vocabulary,
            et.default_modules AS event_type_default_modules, et.allowed_modules AS event_type_allowed_modules,
            pc.label AS category_label,
            (SELECT count(*) FROM candidates WHERE contest_id = c.id AND is_active) AS candidates_count,
            (SELECT COALESCE(sum(valid_votes), 0) FROM candidate_vote_counts WHERE contest_id = c.id) AS total_votes,
            (SELECT json_build_object('name', cr.name, 'number', cr.number, 'validVotes', cr.valid_votes)
               FROM contest_results cr WHERE cr.contest_id = c.id AND cr.valid_votes > 0 ORDER BY cr.rank, cr.number LIMIT 1) AS leader,
            -- Au moins deux catégories : un meneur par catégorie (pas de classement unique, demande du 18/12/2026).
            (SELECT CASE WHEN count(*) >= 2 THEN json_agg(json_build_object('category', x.cat_name, 'name', x.name, 'number', x.number, 'validVotes', x.valid_votes) ORDER BY x.sort_order, x.cat_name) END
               FROM (SELECT DISTINCT ON (cd.category_id) cd.category_id, ec.name AS cat_name, ec.sort_order, cr.name, cr.number, cr.valid_votes
                       FROM contest_results cr JOIN candidates cd ON cd.id = cr.candidate_id JOIN event_categories ec ON ec.id = cd.category_id
                      WHERE cr.contest_id = c.id AND cr.is_active
                      ORDER BY cd.category_id, cr.valid_votes DESC, cr.number) x) AS category_leaders,
            (SELECT count(*) FROM tickets t JOIN ticket_orders o ON o.id = t.order_id
              WHERE o.contest_id = c.id AND o.status = 'confirmed')::int AS tickets_sold,
            w.published_version IS NOT NULL AS site_published,
            CASE WHEN m.role = 'owner' THEN
              (SELECT COALESCE(sum(creator_net_xaf), 0) FROM vote_orders WHERE contest_id = c.id AND kind = 'paid' AND status = 'confirmed') END AS vote_revenue_xaf,
            CASE WHEN m.role = 'owner' THEN
              (SELECT COALESCE(sum(creator_net_xaf), 0) FROM ticket_orders WHERE contest_id = c.id AND status = 'confirmed') END AS ticket_revenue_xaf
       FROM contests c JOIN contest_members m ON m.contest_id = c.id AND m.user_id = $1 AND m.status = 'active'
       JOIN event_types et ON et.code = c.event_type
       LEFT JOIN platform_categories pc ON pc.code = c.category_code
       LEFT JOIN event_websites w ON w.contest_id = c.id
      ORDER BY c.created_at DESC LIMIT 200`, [req.user!.id]);
  res.json({ contests: r.rows.map((x) => {
    const out = publicContest(x) as Record<string, unknown>;
    for (const k of ['totalVotes', 'candidatesCount', 'voteRevenueXaf', 'ticketRevenueXaf']) if (out[k] != null) out[k] = Number(out[k]);
    return out;
  }) });
}));

contestsRouter.get('/:id', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const role = await needRole(req, id, ['owner', 'manager', 'viewer']);
  const c = (await q(
    `SELECT c.*, et.label AS event_type_label, jsonb_build_object('participant', COALESCE(et.setup #> ARRAY['audiences', c.site_content->>'audience', 'participant'], et.vocabulary->'participant')) AS event_type_vocabulary, et.default_modules AS event_type_default_modules,
            et.allowed_modules AS event_type_allowed_modules, pc.label AS category_label, w.published_version IS NOT NULL AS site_published,
            w.published_at AS site_published_at, w.draft_version AS site_draft_version,
            (SELECT count(*)::int FROM ticket_types t WHERE t.contest_id = c.id AND t.is_active) AS active_ticket_types,
            c.ticket_settings -> 'event' AS event_info,
            (SELECT COALESCE(json_agg(json_build_object('name', x.name, 'candidates', x.n) ORDER BY x.sort_order, x.name), '[]'::json)
               FROM (SELECT k.name, k.sort_order, count(d.id)::int AS n FROM event_categories k
                       LEFT JOIN candidates d ON d.category_id = k.id AND d.is_active
                      WHERE k.contest_id = c.id AND k.is_active GROUP BY k.id) x) AS active_categories
       FROM contests c JOIN event_types et ON et.code = c.event_type LEFT JOIN platform_categories pc ON pc.code = c.category_code
       LEFT JOIN event_websites w ON w.contest_id = c.id WHERE c.id = $1`, [id])).rows[0];
  res.json({ contest: publicContest(c), myRole: role });
}));

contestsRouter.patch('/:id', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const role = await needRole(req, id, ['owner', 'manager']);
  const b = contestPatch.parse(req.body) as Record<string, any>;
  const current = (await q(`SELECT slug, visibility, access_password_hash, starts_at, ends_at, vote_type, event_type,
      vote_price_xaf, max_choices_per_vote, free_votes_per_period, free_vote_period_hours, results_display, listed_in_discovery, event_mode
    FROM contests WHERE id = $1`, [id])).rows[0];
  if (!current) throw new HttpError(404, 'Concours introuvable', 'not_found');
  if (current.event_mode === 'ticketing_only' && ['voteType', 'votePriceXaf', 'maxChoicesPerVote', 'freeVotesPerPeriod', 'freeVotePeriodHours', 'resultsDisplay']
    .some((k) => b[k] !== undefined)) {
    throw new HttpError(422, 'Événement en billetterie seule : il n’a pas de réglages de vote.', 'ticketing_only');
  }
  if (role !== 'owner') {
    const sameDate = (a: unknown, b: unknown) => a == null && b == null ||
      a != null && b != null && new Date(a as any).getTime() === new Date(b as any).getTime();
    const restrictedChange =
      b.slug !== undefined && String(b.slug).toLowerCase() !== String(current.slug).toLowerCase() ||
      b.eventType !== undefined && b.eventType !== current.event_type ||
      b.voteType !== undefined && b.voteType !== current.vote_type ||
      b.votePriceXaf !== undefined && b.votePriceXaf !== Number(current.vote_price_xaf) ||
      b.maxChoicesPerVote !== undefined && b.maxChoicesPerVote !== Number(current.max_choices_per_vote) ||
      b.freeVotesPerPeriod !== undefined && b.freeVotesPerPeriod !== (current.free_votes_per_period == null ? null : Number(current.free_votes_per_period)) ||
      b.freeVotePeriodHours !== undefined && b.freeVotePeriodHours !== Number(current.free_vote_period_hours) ||
      b.startsAt !== undefined && !sameDate(b.startsAt, current.starts_at) ||
      b.endsAt !== undefined && !sameDate(b.endsAt, current.ends_at) ||
      b.visibility !== undefined && b.visibility !== current.visibility ||
      b.listedInDiscovery !== undefined && b.listedInDiscovery !== current.listed_in_discovery ||
      b.resultsDisplay !== undefined && b.resultsDisplay !== current.results_display ||
      b.accessPassword !== undefined && (b.accessPassword ? true : Boolean(current.access_password_hash));
    if (restrictedChange) throw new HttpError(403, 'Seul le propriétaire peut modifier les paramètres structurants du vote', 'owner_permission_required');
  }
  // Valide l'état final, pas seulement les champs présents dans le PATCH.
  const nextStartsAt = b.startsAt === undefined ? current.starts_at : b.startsAt;
  const nextEndsAt = b.endsAt === undefined ? current.ends_at : b.endsAt;
  if (nextStartsAt && nextEndsAt && new Date(nextEndsAt).getTime() <= new Date(nextStartsAt).getTime()) {
    throw new HttpError(422, 'La date de fin doit être postérieure à la date de début.', 'invalid_contest_dates');
  }
  const nextVoteType = b.voteType ?? current.vote_type;
  const nextVotePrice = b.votePriceXaf ?? Number(current.vote_price_xaf);
  if (nextVoteType === 'free' && nextVotePrice !== 0) {
    throw new HttpError(422, 'Un concours gratuit ne peut pas avoir de prix de vote.', 'invalid_vote_price');
  }
  if (nextVoteType !== 'free' && nextVotePrice < 100) {
    throw new HttpError(422, 'Le prix minimum d’un vote payant est de 100 FCFA.', 'invalid_vote_price');
  }
  const nextVisibility = b.visibility ?? current.visibility;
  const hasNextPassword = b.accessPassword === undefined ? Boolean(current.access_password_hash) : Boolean(b.accessPassword);
  if (nextVisibility === 'private' && !hasNextPassword) {
    throw new HttpError(422, 'Un mot de passe est obligatoire pour conserver un concours privé.', 'private_password_required');
  }
  const sets: string[] = []; const vals: unknown[] = [];
  for (const [k, col] of Object.entries(COLUMNS)) {
    if (b[k] === undefined) continue;
    vals.push(k === 'theme' || k === 'siteContent' ? JSON.stringify(b[k]) : k === 'slug' ? String(b[k]).toLowerCase() : b[k]);
    // Contenu public : fusion, pour qu'un formulaire qui n'envoie qu'une partie des champs (ex. le public Miss / Mister) n'efface pas le reste.
    sets.push(k === 'siteContent' ? `site_content = COALESCE(site_content, '{}'::jsonb) || $${vals.length}::jsonb` : `${col} = $${vals.length}`);
  }
  if (b.accessPassword !== undefined) {
    vals.push(b.accessPassword ? await bcrypt.hash(b.accessPassword, config.BCRYPT_COST) : null);
    sets.push(`access_password_hash = $${vals.length}`);
  }
  if (!sets.length) throw new HttpError(400, 'Aucun champ à modifier', 'empty_patch');
  vals.push(id);
  // Verrous après lancement (prix, type, slug) et règles d'activation : portés par les triggers de la base
  const row = await withTx(req.user!.id, async (c) => (await c.query(`UPDATE contests SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals)).rows[0]);
  res.json({ contest: publicContest(row) });
}));

// REQ-LIFE : activer, mettre en pause, reprendre, clore, archiver
const TRANSITIONS: Record<string, string> = { activate: 'active', pause: 'paused', resume: 'active', close: 'closed', archive: 'archived' };
contestsRouter.post('/:id/actions/:action', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  const to = TRANSITIONS[req.params.action as string];
  if (!to) throw new HttpError(404, 'Action inconnue', 'not_found');
  const row = await withTx(req.user!.id, async (c) => (await c.query('UPDATE contests SET status = $2 WHERE id = $1 RETURNING *', [id, to])).rows[0]).catch((e: any) => {
    // Conditions de publication et transitions levées par la base : messages rédigés par nous, à afficher aussi en production.
    if (e?.code === '23514' && !e.constraint) throw new HttpError(422, e.message, 'business_rule');
    throw e;
  });
  res.json({ contest: publicContest(row) });
}));

// Audit point 8 : annulation (définitive). Ventes arrêtées, billets payés à rembourser, retraits de l'événement gelés.
contestsRouter.post('/:id/cancel', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  const b = z.object({ reason: z.string().trim().min(3, 'Indique la raison de l’annulation').max(500) }).parse(req.body);
  const cur = (await q('SELECT status, cancelled_at FROM contests WHERE id = $1', [id])).rows[0];
  if (cur?.cancelled_at) throw new HttpError(409, 'Cet événement est déjà annulé', 'already_cancelled');
  if (!cur || !['active', 'paused', 'closed'].includes(cur.status)) throw new HttpError(409, 'Seul un événement publié peut être annulé', 'not_cancellable');
  const out = await withTx(req.user!.id, async (c) => {
    const r = (await c.query('SELECT cancel_event($1, $2, $3) AS r', [id, req.user!.id, b.reason])).rows[0].r;
    const row = (await c.query('SELECT * FROM contests WHERE id = $1', [id])).rows[0];
    return { r, row };
  });
  res.json({ contest: publicContest(out.row), ticketPaymentsToRefund: out.r.ticketPaymentsToRefund, pendingOrdersCancelled: out.r.pendingOrdersCancelled });
}));

contestsRouter.delete('/:id', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  await withTx(req.user!.id, (c) => c.query('DELETE FROM contests WHERE id = $1', [id]));   // brouillons uniquement (trigger)
  res.status(204).end();
}));

// ---------- Candidats = éléments soumis au vote (personne, équipe, artiste, projet, œuvre…) ----------
const CANDIDATE_KINDS = ['person', 'candidate', 'team', 'group', 'artist', 'project', 'artwork', 'participant', 'list', 'other'] as const;
const candidateFields = {
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).nullish(),
  sortOrder: z.number().int().optional(),
  kind: z.enum(CANDIDATE_KINDS).optional(),
  kindLabel: z.string().trim().min(1).max(40).nullish(),          // libellé libre (« Plat », « Startup »…), obligatoire pour « other »
  categoryId: z.string().uuid().nullish(),
  profile: z.record(z.string().max(60), z.union([z.string().max(1000), z.number(), z.boolean(), z.null()]))
    .refine((o) => Object.keys(o).length <= 30, 'Trop de champs de profil').optional(),
};
const otherNeedsLabel = (b: { kind?: string; kindLabel?: string | null }, ctx: z.RefinementCtx) => {
  if (b.kind === 'other' && !b.kindLabel) ctx.addIssue({ code: 'custom', path: ['kindLabel'], message: 'Indique ce qui est soumis au vote (ex. « Plat », « Startup »).' });
};
const candidateBody = z.object(candidateFields).superRefine(otherNeedsLabel);

contestsRouter.get('/:id/candidates', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  const r = await q('SELECT * FROM candidates WHERE contest_id = $1 ORDER BY sort_order, number', [id]);
  res.json({ candidates: r.rows.map((x) => toCamel(x)) });
}));

contestsRouter.post('/:id/candidates', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager']);
  const list = z.union([candidateBody, z.array(candidateBody).min(1).max(500)]).parse(req.body);   // import en lot (CSV converti côté client)
  const items = Array.isArray(list) ? list : [list];
  const rows = await withTx(req.user!.id, async (c) => {
    const out = [];
    for (const [i, it] of items.entries()) {
      out.push((await c.query(
        `INSERT INTO candidates (contest_id, name, description, sort_order, kind, kind_label, category_id, profile)
         VALUES ($1,$2,$3,$4,COALESCE($5,'candidate'),$6,$7,$8) RETURNING *`,
        [id, it.name, it.description ?? null, it.sortOrder ?? i, it.kind ?? null, it.kindLabel ?? null, it.categoryId ?? null,
         JSON.stringify(it.profile ?? {})])).rows[0]);
    }
    return out;
  });
  res.status(201).json({ candidates: rows.map((x) => toCamel(x)) });
}));

contestsRouter.patch('/:id/candidates/:cid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const cid = uuidParam(req, 'cid');
  await needRole(req, id, ['owner', 'manager']);
  const b = z.object(candidateFields).partial().extend({ isActive: z.boolean().optional() }).superRefine(otherNeedsLabel).parse(req.body);
  const cols: Record<string, string> = { name: 'name', description: 'description', sortOrder: 'sort_order', isActive: 'is_active',
    kind: 'kind', kindLabel: 'kind_label', categoryId: 'category_id', profile: 'profile' };
  const sets: string[] = []; const vals: unknown[] = [id, cid];
  for (const [k, col] of Object.entries(cols)) {
    const v = (b as Record<string, unknown>)[k];
    if (v === undefined || (k === 'name' && v === null)) continue;
    vals.push(k === 'profile' ? JSON.stringify(v ?? {}) : v);
    sets.push(`${col} = $${vals.length}`);
  }
  if (!sets.length) throw new HttpError(400, 'Aucun champ à modifier', 'empty_patch');
  const r = await q(`UPDATE candidates SET ${sets.join(', ')} WHERE id = $2 AND contest_id = $1 RETURNING *`, vals);
  if (!r.rows[0]) throw new HttpError(404, 'Candidat introuvable', 'not_found');
  res.json({ candidate: toCamel(r.rows[0]) });
}));

contestsRouter.delete('/:id/candidates/:cid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const cid = uuidParam(req, 'cid');
  await needRole(req, id, ['owner', 'manager']);
  await withTx(req.user!.id, (c) => c.query('DELETE FROM candidates WHERE id = $2 AND contest_id = $1', [id, cid]));  // avant lancement uniquement
  res.status(204).end();
}));

// ---------- Photos (traitées côté serveur : recadrage, WebP, métadonnées supprimées) ----------
contestsRouter.post('/:id/candidates/:cid/image', rawFile, ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const cid = uuidParam(req, 'cid');
  await needRole(req, id, ['owner', 'manager']);
  if (!(await q('SELECT 1 FROM candidates WHERE id = $2 AND contest_id = $1', [id, cid])).rows[0]) throw new HttpError(404, 'Candidat introuvable', 'not_found');
  await checkQuota(req.user!.id, ['candidate_image', 'contest_banner'], 300);
  const data = await processImage(bodyBuffer(req), 'candidate');
  const key = await storeFile({ userId: req.user!.id, data, ext: 'webp', contentType: 'image/webp', purpose: 'candidate_image', visibility: 'public' });
  await q('UPDATE candidates SET image_key = $3 WHERE id = $2 AND contest_id = $1', [id, cid, key]);
  res.status(201).json({ imageKey: key });
}));

contestsRouter.post('/:id/banner', rawFile, ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager']);
  await checkQuota(req.user!.id, ['candidate_image', 'contest_banner'], 300);
  const data = await processImage(bodyBuffer(req), 'banner');
  const key = await storeFile({ userId: req.user!.id, data, ext: 'webp', contentType: 'image/webp', purpose: 'contest_banner', visibility: 'public' });
  await q('UPDATE contests SET banner_key = $2 WHERE id = $1', [id, key]);
  res.status(201).json({ bannerKey: key });
}));

contestsRouter.post('/:id/logo', rawFile, ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager']);
  await checkQuota(req.user!.id, ['contest_logo', 'contest_banner', 'candidate_image'], 300);
  const data = await processImage(bodyBuffer(req), 'logo');
  const key = await storeFile({ userId: req.user!.id, data, ext: 'webp', contentType: 'image/webp', purpose: 'contest_logo', visibility: 'public' });
  const row = await q("UPDATE contests SET theme = jsonb_set(theme, '{logoKey}', to_jsonb($2::text), true) WHERE id = $1 RETURNING theme", [id, key]);
  res.status(201).json({ logoKey: row.rows[0].theme.logoKey });
}));

// Retirer le logo ou la bannière (depuis « Informations générales » comme depuis l'éditeur du mini-site : même donnée).
contestsRouter.delete('/:id/logo', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager']);
  await q(`UPDATE contests SET theme = theme - 'logoKey' WHERE id = $1`, [id]);
  res.json({ logoKey: null });
}));
contestsRouter.delete('/:id/banner', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager']);
  await q('UPDATE contests SET banner_key = NULL WHERE id = $1', [id]);
  res.json({ bannerKey: null });
}));

// ---------- Packs de votes ----------
contestsRouter.post('/:id/packs', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  const b = z.object({ votesCount: z.number().int().min(1).max(100000), priceXaf: z.number().int().min(1), label: z.string().max(60).nullish(),
    votingSessionId: z.string().uuid().optional() }).parse(req.body);   // session principale par défaut
  const r = await q('INSERT INTO vote_packs (contest_id, label, votes_count, price_xaf, voting_session_id) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [id, b.label ?? null, b.votesCount, b.priceXaf, b.votingSessionId ?? null]);
  res.status(201).json({ pack: toCamel(r.rows[0]) });
}));
contestsRouter.delete('/:id/packs/:pid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const pid = uuidParam(req, 'pid');
  await needRole(req, id, ['owner']);
  // Suppression douce : une commande passée peut référencer ce pack
  const r = await q('UPDATE vote_packs SET is_active = false WHERE id = $2 AND contest_id = $1 RETURNING id', [id, pid]);
  if (!r.rows[0]) throw new HttpError(404, 'Pack introuvable', 'not_found');
  res.status(204).end();
}));
contestsRouter.get('/:id/packs', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  res.json({ packs: (await q('SELECT * FROM vote_packs WHERE contest_id = $1 AND is_active ORDER BY votes_count', [id])).rows.map((x) => toCamel(x)) });
}));

// ---------- Co-gestion par invitation (REQ-TEAM) ----------
contestsRouter.post('/:id/members/invite', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  const b = z.object({ role: z.enum(['manager', 'viewer']) }).parse(req.body);
  const token = randomToken();
  // withTx : l'auteur est renseigné dans le journal d'audit (migration 032).
  await withTx(req.user!.id, (c) => c.query(`INSERT INTO contest_members (contest_id, role, status, invite_token_hash, invited_by, invite_expires_at)
           VALUES ($1, $2, 'invited', $3, $4, now() + interval '7 days')`, [id, b.role, sha256(token), req.user!.id]));
  res.status(201).json({ inviteToken: token, expiresInDays: 7 });    // à partager par lien (WhatsApp, email) ; seul le haché est conservé
}));

contestsRouter.post('/invitations/accept', ah(async (req, res) => {
  const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
  const r = await withTx(req.user!.id, (c) => c.query(
    `UPDATE contest_members SET user_id = $2, status = 'active', accepted_at = now(), invite_token_hash = NULL
      WHERE invite_token_hash = $1 AND status = 'invited' AND invite_expires_at > now() RETURNING contest_id, role`, [sha256(token), req.user!.id]));
  if (!r.rows[0]) throw new HttpError(400, 'Invitation invalide ou expirée', 'invalid_invitation');
  res.json(toCamel(r.rows[0]));
}));

contestsRouter.get('/:id/members', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager']);
  const r = await q(`SELECT m.id, m.role, m.status, m.accepted_at, u.full_name, u.email FROM contest_members m
                       LEFT JOIN users u ON u.id = m.user_id WHERE m.contest_id = $1 AND m.status <> 'revoked' ORDER BY m.created_at`, [id]);
  res.json({ members: r.rows.map((x) => toCamel(x)) });
}));

contestsRouter.patch('/:id/members/:mid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const mid = uuidParam(req, 'mid');
  await needRole(req, id, ['owner']);
  const { role } = z.object({ role: z.enum(['manager', 'viewer']) }).parse(req.body);
  const r = await withTx(req.user!.id, (c) => c.query(`UPDATE contest_members
    SET role = $3
    WHERE id = $2 AND contest_id = $1 AND role <> 'owner' AND status IN ('active', 'invited')
    RETURNING id, role, status`, [id, mid, role]));
  if (!r.rows[0]) throw new HttpError(404, 'Membre ou invitation introuvable', 'member_not_found');
  res.json({ member: toCamel(r.rows[0]) });
}));

contestsRouter.delete('/:id/members/:mid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const mid = uuidParam(req, 'mid');
  await needRole(req, id, ['owner']);
  const r = await withTx(req.user!.id, (c) => c.query(`UPDATE contest_members SET status = 'revoked', revoked_at = now(), invite_token_hash = NULL
                      WHERE id = $2 AND contest_id = $1 AND role <> 'owner' RETURNING id`, [id, mid]));
  if (!r.rows[0]) throw new HttpError(404, 'Membre introuvable', 'not_found');
  res.status(204).end();
}));

// ---------- Tableau de bord, résultats, commandes ----------
contestsRouter.get('/:id/dashboard', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const role = await needRole(req, id, ['owner', 'manager', 'viewer']);
  const s = (await q(
    `SELECT
       (SELECT COALESCE(sum(valid_votes), 0) FROM candidate_vote_counts WHERE contest_id = $1) AS valid_votes,
       (SELECT COALESCE(sum(paid_votes), 0)  FROM candidate_vote_counts WHERE contest_id = $1) AS paid_votes,
       (SELECT COALESCE(sum(free_votes), 0)  FROM candidate_vote_counts WHERE contest_id = $1) AS free_votes,
       (SELECT count(*) FROM vote_orders WHERE contest_id = $1 AND status = 'pending') AS pending_orders,
       (SELECT count(*) FROM fraud_flags WHERE contest_id = $1 AND status = 'open') AS open_fraud_flags`, [id])).rows[0];
  const dash: Record<string, unknown> = toCamel(s);
  if (role === 'owner') {                     // REQ-TEAM-004 : seul le propriétaire voit les finances
    const f = (await q(
      `SELECT COALESCE(sum(subtotal_xaf), 0) AS gross_xaf, COALESCE(sum(commission_xaf), 0) AS commission_xaf,
              COALESCE(sum(creator_net_xaf), 0) AS net_xaf
         FROM vote_orders WHERE contest_id = $1 AND kind = 'paid' AND status = 'confirmed'`, [id])).rows[0];
    const bal = (await q('SELECT COALESCE(sum(balance_xaf), 0) AS balance_xaf FROM creator_contest_balances WHERE contest_id = $1', [id])).rows[0];
    Object.assign(dash, toCamel(f), toCamel(bal));
  }
  res.json({ dashboard: dash });
}));

// Statistiques de l'événement (phase 6) : uniquement des volumes, jamais de montants (ceux-ci sont dans « Paiements »).
// Votes et billets sont présentés séparément.
contestsRouter.get('/:id/stats', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  const days = z.coerce.number().int().min(7).max(90).default(30).parse(req.query.days ?? 30);
  const [votes, tickets, byType, byCategory, totals] = await Promise.all([
    q(`SELECT to_char(d, 'YYYY-MM-DD') AS day,
              COALESCE(sum(v.quantity) FILTER (WHERE o.kind = 'paid'), 0)::int AS paid,
              COALESCE(sum(v.quantity) FILTER (WHERE o.kind = 'free'), 0)::int AS free
         FROM generate_series((now() AT TIME ZONE 'Africa/Douala')::date - ($2::int - 1), (now() AT TIME ZONE 'Africa/Douala')::date, interval '1 day') d
         LEFT JOIN votes v ON v.contest_id = $1 AND v.is_valid AND (v.created_at AT TIME ZONE 'Africa/Douala')::date = d::date
         LEFT JOIN vote_orders o ON o.id = v.order_id
        GROUP BY d ORDER BY d`, [id, days]),
    q(`SELECT to_char(d, 'YYYY-MM-DD') AS day, count(t.id)::int AS sold
         FROM generate_series((now() AT TIME ZONE 'Africa/Douala')::date - ($2::int - 1), (now() AT TIME ZONE 'Africa/Douala')::date, interval '1 day') d
         LEFT JOIN ticket_orders o ON o.contest_id = $1 AND o.status = 'confirmed' AND (o.confirmed_at AT TIME ZONE 'Africa/Douala')::date = d::date
         LEFT JOIN tickets t ON t.order_id = o.id
        GROUP BY d ORDER BY d`, [id, days]),
    q(`SELECT tt.id, tt.name, tt.capacity, tt.is_active,
              (SELECT count(*) FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE t.ticket_type_id = tt.id AND o.status = 'confirmed')::int AS sold,
              (SELECT count(*) FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE t.ticket_type_id = tt.id AND o.status = 'confirmed' AND t.status = 'checked_in')::int AS checked_in
         FROM ticket_types tt WHERE tt.contest_id = $1 ORDER BY tt.created_at`, [id]),
    q(`SELECT ec.id, ec.name, COALESCE(sum(cvc.valid_votes), 0)::bigint AS valid_votes, count(DISTINCT ca.id)::int AS participants
         FROM event_categories ec LEFT JOIN candidates ca ON ca.category_id = ec.id AND ca.is_active
         LEFT JOIN candidate_vote_counts cvc ON cvc.candidate_id = ca.id
        WHERE ec.contest_id = $1 AND ec.is_active GROUP BY ec.id ORDER BY ec.sort_order, ec.name`, [id]),
    q(`SELECT (SELECT count(*) FROM vote_orders WHERE contest_id = $1 AND status = 'confirmed' AND kind = 'paid')::int AS paid_orders,
              (SELECT count(*) FROM vote_orders WHERE contest_id = $1 AND status = 'confirmed' AND kind = 'free')::int AS free_orders,
              (SELECT count(*) FROM vote_orders WHERE contest_id = $1 AND status IN ('failed','expired'))::int AS failed_orders,
              (SELECT count(DISTINCT voter_phone_hash) FROM vote_orders WHERE contest_id = $1 AND status = 'confirmed')::int AS unique_voters,
              (SELECT count(*) FROM ticket_orders WHERE contest_id = $1 AND status = 'confirmed')::int AS ticket_orders,
              (SELECT count(*) FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE o.contest_id = $1 AND o.status = 'confirmed' AND t.status = 'checked_in')::int AS checked_in`, [id]),
  ]);
  res.json({ stats: {
    days, votesByDay: votes.rows, ticketsByDay: tickets.rows, ticketTypes: byType.rows.map((x) => toCamel(x)),
    categories: byCategory.rows.map((x) => ({ ...toCamel(x), validVotes: Number(x.valid_votes) })), totals: toCamel(totals.rows[0]),
  } });
}));

contestsRouter.get('/:id/results', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  res.json({ results: (await q(RESULTS_WITH_CATEGORIES + ' ORDER BY cr.rank, cr.number', [id])).rows.map((x) => toCamel(x)) });
}));

/**
 * Classement de l'organisateur avec la catégorie et le rang dans la catégorie : dès que l'événement a au moins deux
 * catégories, chaque catégorie a son propre classement (même règle que la page publique, web/lib/ranking.ts).
 */
const RESULTS_WITH_CATEGORIES = `
  SELECT cr.*, cr.rank::int AS rank, cd.category_id, ec.name AS category_name, ec.sort_order AS category_sort_order,
         (rank() OVER (PARTITION BY cd.category_id ORDER BY cr.valid_votes DESC))::int AS category_rank
    FROM contest_results cr JOIN candidates cd ON cd.id = cr.candidate_id
    LEFT JOIN event_categories ec ON ec.id = cd.category_id
   WHERE cr.contest_id = $1`;

contestsRouter.get('/:id/results.csv', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager']);
  const r = await q(RESULTS_WITH_CATEGORIES + ' ORDER BY cr.rank, cr.number', [id]);
  const esc = (v: unknown) => { const s = String(v ?? ''); const v2 = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;      // apostrophe : neutralise les formules (les guillemets seuls ne suffisent pas)
    return /[",\n\r;]/.test(v2) ? `"${v2.replace(/"/g, '""')}"` : v2; };
  // Plusieurs catégories : un classement par catégorie (rang dans la catégorie), catégories dans leur ordre.
  const byCategory = new Set(r.rows.filter((x) => x.category_id).map((x) => x.category_id)).size >= 2;
  const rows = byCategory
    ? [...r.rows].sort((a, b) => (a.category_id ? a.category_sort_order ?? 0 : Infinity) - (b.category_id ? b.category_sort_order ?? 0 : Infinity)
        || String(a.category_name ?? '').localeCompare(String(b.category_name ?? '')) || a.category_rank - b.category_rank || a.number - b.number)
    : r.rows;
  const csv = [byCategory ? 'categorie,rang_dans_la_categorie,numero,nom,votes_valides,votes_payants,votes_gratuits' : 'rang,numero,nom,votes_valides,votes_payants,votes_gratuits',
    ...rows.map((x) => (byCategory ? [x.category_name ?? 'Autres participants', x.category_rank] : [x.rank]).concat([x.number, x.name, x.valid_votes, x.paid_votes, x.free_votes]).map(esc).join(','))].join('\n');
  res.type('text/csv').attachment('resultats.csv').send('\uFEFF' + csv);
}));

contestsRouter.get('/:id/orders', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const role = await needRole(req, id, ['owner', 'manager']);
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const financialColumns = role === 'owner' ? ', subtotal_xaf, fee_xaf, total_xaf' : '';
  const r = await q(
    `SELECT reference, kind, status, votes_count${financialColumns}, voter_phone_masked, country_code, created_at, confirmed_at
       FROM vote_orders WHERE contest_id = $1 ORDER BY created_at DESC LIMIT $2`, [id, limit]);
  res.json({ orders: r.rows.map((x) => toCamel(x)) });
}));
