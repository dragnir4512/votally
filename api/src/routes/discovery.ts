import { Router } from 'express';
import { z } from 'zod';
import { ah, HttpError } from '../http.js';
import { q } from '../db.js';
import { TICKET_COMMISSION_BPS } from '../payments/payment.service.js';

/**
 * Phase 7 — découverte publique des événements (page « Découvrir », pages de catégories, accueil).
 * Ne liste QUE les événements publiés (actifs, en pause ou terminés), publics, non masqués par la modération
 * et dont l'organisateur n'a pas retiré l'événement de la découverte (contests.listed_in_discovery).
 * Le nombre de votes n'est donné que si le classement de la session principale est public et affiche les votes.
 */
export const discoveryRouter = Router();

const LISTED = `c.status IN ('active','paused','closed') AND c.visibility = 'public' AND c.moderation_hidden_at IS NULL AND c.listed_in_discovery`;

const listQuery = z.object({
  q: z.string().trim().max(80).optional(),
  category: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
  type: z.string().regex(/^[a-z][a-z0-9_]{2,39}$/).optional(),
  status: z.enum(['live', 'upcoming', 'ended']).optional(),
  /** « votes » : événements avec vote ; « billetterie » : événements qui vendent des billets (billetterie seule ou ouverte). */
  format: z.enum(['votes', 'billetterie']).optional(),
  sort: z.enum(['popular', 'recent', 'ending']).default('popular'),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
});

/**
 * État public d'un événement. Avec vote : statut et session principale. Billetterie seule : statut et date de
 * l'événement (réglages des billets) — « live » = billets en vente, « ended » = événement passé ou clos.
 */
const EVENT_DAY = `(CASE WHEN c.ticket_settings #>> '{event,date}' ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN (c.ticket_settings #>> '{event,date}')::date END)`;
const PHASE = `CASE
    WHEN c.event_mode = 'ticketing_only' THEN CASE
      WHEN c.status = 'closed' OR ${EVENT_DAY} < (now() AT TIME ZONE 'Africa/Douala')::date THEN 'ended'
      WHEN c.status = 'paused' OR NOT c.ticketing_enabled THEN 'paused'
      ELSE 'live' END
    WHEN c.status = 'closed' OR s.status = 'closed' OR (s.ends_at IS NOT NULL AND s.ends_at <= now()) THEN 'ended'
    WHEN s.id IS NULL OR s.status = 'scheduled' OR (s.starts_at IS NOT NULL AND s.starts_at > now()) THEN 'upcoming'
    WHEN c.status = 'paused' OR s.status = 'paused' THEN 'paused'
    ELSE 'live' END`;

/** Popularité : votes valides (événements avec vote) et billets vendus (billetterie seule ou ouverte). */
const VOTES = `(SELECT COALESCE(sum(valid_votes), 0) FROM candidate_vote_counts WHERE contest_id = c.id)::bigint`;
const SOLD = `(SELECT count(*) FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE o.contest_id = c.id AND o.status = 'confirmed')::bigint`;

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (m) => `\\${m}`);

discoveryRouter.get('/events', ah(async (req, res) => {
  const f = listQuery.parse(req.query);
  const where: string[] = [LISTED];
  const vals: unknown[] = [];
  if (f.q) {
    vals.push(`%${escapeLike(f.q)}%`);
    where.push(`(c.name ILIKE $${vals.length} OR c.organizer_name ILIKE $${vals.length} OR c.site_content ->> 'location' ILIKE $${vals.length})`);
  }
  if (f.category) { vals.push(f.category); where.push(`c.category_code = $${vals.length}`); }
  if (f.type) { vals.push(f.type); where.push(`c.event_type = $${vals.length}`); }
  if (f.status) { vals.push(f.status); where.push(`(${PHASE}) = $${vals.length}`); }
  if (f.format === 'votes') where.push(`c.event_mode = 'voting'`);
  if (f.format === 'billetterie') where.push(`(c.event_mode = 'ticketing_only' OR c.ticketing_enabled)`);
  const order = f.sort === 'recent' ? 'c.created_at DESC'
    : f.sort === 'ending' ? `(${PHASE}) = 'live' DESC, CASE WHEN c.event_mode = 'ticketing_only' THEN ${EVENT_DAY}::timestamptz ELSE s.ends_at END ASC NULLS LAST, c.created_at DESC`
      : `(${PHASE}) = 'live' DESC, ${VOTES} + ${SOLD} DESC, c.created_at DESC`;
  const from = `FROM contests c
      JOIN event_types et ON et.code = c.event_type
      LEFT JOIN platform_categories pc ON pc.code = c.category_code
      LEFT JOIN voting_sessions s ON s.contest_id = c.id AND s.is_primary
     WHERE ${where.join(' AND ')}`;
  const total = Number((await q(`SELECT count(*) AS n ${from}`, vals)).rows[0].n);
  const offset = (f.page - 1) * f.limit;
  const rows = (await q(
    `SELECT c.slug, c.name, c.organizer_name, c.event_type, et.label AS event_type_label, jsonb_build_object('participant', COALESCE(et.setup #> ARRAY['audiences', c.site_content->>'audience', 'participant'], et.vocabulary->'participant')) AS event_type_vocabulary,
            c.category_code, pc.label AS category_label, c.status, c.banner_key, c.theme, c.site_content, c.ticketing_enabled,
            c.event_mode, c.ticket_settings -> 'event' AS event_info,
            s.vote_type, s.vote_price_xaf, s.starts_at, s.ends_at, s.results_display, s.show_vote_counts, s.results_published_at,
            s.status AS session_status, ${PHASE} AS phase, c.cancelled_at IS NOT NULL AS cancelled,
            ticket_sales_state(c.event_mode, c.status, c.ticketing_enabled, c.cancelled_at, c.ticket_settings) AS sales_state,
            (SELECT count(*) FROM candidates WHERE contest_id = c.id AND is_active)::int AS participants_count,
            ${VOTES} AS total_votes,
            (SELECT min(price_xaf) FROM ticket_types tt WHERE tt.contest_id = c.id AND tt.is_active AND tt.visibility = 'public')::int AS ticket_from_xaf
       ${from}
      ORDER BY ${order}
      LIMIT ${f.limit} OFFSET ${offset}`, vals)).rows;
  res.json({ events: rows.map(card), total, page: f.page, limit: f.limit, pages: Math.max(1, Math.ceil(total / f.limit)) });
}));

function card(r: any) {
  const resultsPublic = r.session_status != null && r.show_vote_counts !== false && (r.results_published_at != null || r.results_display === 'realtime'
    || (r.results_display === 'on_close' && (r.session_status === 'closed' || r.status === 'closed')));
  const site = r.site_content ?? {};
  const voc = r.event_type_vocabulary?.participant ?? {};
  const ticketingOnly = r.event_mode === 'ticketing_only';
  const ev = r.event_info ?? {};
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    mode: ticketingOnly ? 'ticketing_only' : 'voting',
    slug: r.slug, name: r.name, organizerName: r.organizer_name,
    eventType: { code: r.event_type, label: r.event_type_label?.fr ?? r.event_type, participantLabel: voc.fr ?? 'Participant', participantLabelPlural: voc.fr_pl ?? 'Participants' },
    category: r.category_code ? { code: r.category_code, label: r.category_label ?? r.category_code } : null,
    status: r.status, phase: r.phase, cancelled: r.cancelled === true,
    tagline: typeof site.tagline === 'string' ? site.tagline : null,
    location: str(ev.venue) ?? str(site.location),
    /** Billetterie seule : date et heure de l'événement, ville (null si non renseignées). */
    eventDate: ticketingOnly ? { date: str(ev.date), startTime: str(ev.startTime), city: str(ev.city) } : null,
    bannerKey: r.banner_key ?? null,
    primaryColor: typeof r.theme?.primaryColor === 'string' ? r.theme.primaryColor : null,
    voting: r.session_status == null || ticketingOnly ? null : { voteType: r.vote_type, votePriceXaf: Number(r.vote_price_xaf), startsAt: r.starts_at, endsAt: r.ends_at },
    participantsCount: r.participants_count,
    totalVotes: resultsPublic && !ticketingOnly ? Number(r.total_votes) : null,
    ticketing: r.ticketing_enabled === true || ticketingOnly ? { open: r.sales_state === 'open', fromXaf: r.ticket_from_xaf ?? null } : null,
  };
}

/** Catégories et types avec le nombre d'événements listés, tarifs publics de la plateforme et totaux réels. */
discoveryRouter.get('/catalog', ah(async (_req, res) => {
  const [cats, types, totals, bps] = await Promise.all([
    q(`SELECT pc.code, pc.label, count(c.id)::int AS events_count
         FROM platform_categories pc LEFT JOIN contests c ON c.category_code = pc.code AND ${LISTED}
        WHERE pc.is_active GROUP BY pc.code ORDER BY pc.sort_order, pc.label`),
    q(`SELECT et.code, et.label, et.description, et.vocabulary, et.default_modules, et.allowed_modules, count(c.id)::int AS events_count
         FROM event_types et LEFT JOIN contests c ON c.event_type = et.code AND ${LISTED}
        WHERE et.is_active GROUP BY et.code ORDER BY et.sort_order, et.code`),
    q(`SELECT count(*)::int AS events,
              count(*) FILTER (WHERE c.status = 'active')::int AS active_events,
              COALESCE((SELECT count(*) FROM candidates ca JOIN contests c2 ON c2.id = ca.contest_id
                         WHERE ca.is_active AND ${LISTED.replaceAll('c.', 'c2.')}), 0)::int AS participants
         FROM contests c WHERE ${LISTED}`),
    q(`SELECT current_commission_bps() AS v, COALESCE(setting_int('min_payout_xaf'), 5000) AS min_payout`),
  ]);
  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    categories: cats.rows.map((x) => ({ code: x.code, label: x.label, eventsCount: x.events_count })),
    eventTypes: types.rows.map((x) => ({
      code: x.code, label: x.label?.fr ?? x.code, description: x.description?.fr ?? null,
      participantLabelPlural: x.vocabulary?.participant?.fr_pl ?? 'Participants',
      modules: [...(x.default_modules ?? [])], optionalModules: [...(x.allowed_modules ?? [])], eventsCount: x.events_count,
    })),
    totals: { events: totals.rows[0].events, activeEvents: totals.rows[0].active_events, participants: totals.rows[0].participants },
    pricing: { voteCommissionBps: Number(bps.rows[0].v), ticketCommissionBps: TICKET_COMMISSION_BPS, minPayoutXaf: Number(bps.rows[0].min_payout) },
  });
}));

discoveryRouter.get('/categories/:code', ah(async (req, res) => {
  const code = String(req.params.code);
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(code)) throw new HttpError(404, 'Catégorie introuvable', 'not_found');
  const r = (await q('SELECT code, label FROM platform_categories WHERE code = $1 AND is_active', [code])).rows[0];
  if (!r) throw new HttpError(404, 'Catégorie introuvable', 'not_found');
  res.json({ category: { code: r.code, label: r.label } });
}));
