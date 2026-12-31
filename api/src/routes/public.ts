import { Router, type Request } from 'express';
import { EVENT_ACCESS_ATTEMPTS, countAttempt } from '../attempts.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config, isProd } from '../config.js';
import { z } from 'zod';
import { ah, HttpError, toCamel } from '../http.js';
import { q, withTx } from '../db.js';
import { hashTarget, maskPhone, normalizePhone, sha256 } from '../security.js';
import { defaultPaymentProvider, getPaymentProvider, LEGACY_PAYMENT_PROVIDERS, PaymentProviderError, type PaymentMethod } from '../providers.js';
import { reconcileProviderPayment } from './webhooks.js';
import { publicSitePayload } from '../website/service.js';
import { readTicketSettings, resolveEventInfo } from '../ticketing/look.js';
import { assertPaymentAmount, initiateProviderPayment, minOrderMinutes, paymentReturnUrl } from '../payments/payment.service.js';
import {
  assertChoiceRules, assertEligible, assertKindAllowed, assertSessionOpen, assertVoterLimit, listSessions, priceFor,
  publicSession, resolveSession, resultsVisible, sessionResults,
} from '../voting/engine.js';
import { voteConfirmation } from '../voting/confirmation.js';

export const publicRouter = Router();

/**
 * Type d'événement vu par le public (036) : vocabulaire (adapté au choix Miss / Mister d'un concours de beauté),
 * présentation de la page et champs publics de la fiche candidat. Aucune donnée interne.
 */
export function publicEventType(et: any, siteContent: any) {
  const setup = et.setup ?? {};
  const audience = siteContent?.audience;
  const voc = (audience && setup.audiences?.[audience]?.participant) || et.vocabulary?.participant || {};
  const fields = Array.isArray(setup.fields) ? setup.fields.filter((f: any) => f && typeof f.key === 'string' && f.public !== false)
    .map((f: any) => ({ key: f.key, label: String(f.label ?? f.key), type: f.type ?? 'text' })) : [];
  return { code: et.code, label: et.label?.fr ?? et.code, participantLabel: voc.fr ?? 'Participant', participantLabelPlural: voc.fr_pl ?? 'Participants',
    layout: typeof setup.layout === 'string' ? setup.layout : 'grid', fields };
}

/**
 * Accès d'un invité à un événement privé : après le bon mot de passe, un cookie signé (illisible par JavaScript) évite
 * de le redemander à chaque page. Il ne vaut que pour cet événement et cesse de valoir si le mot de passe change.
 */
const ACCESS_DAYS = 7;
export const accessCookieName = (slug: string) => `votally_event_${slug}`;
const passwordVersion = (hash: string) => sha256(hash + config.PHONE_HASH_PEPPER).toString('hex').slice(0, 24);
function hasAccessCookie(req: Request, contest: { id: string; slug: string; access_password_hash: string }): boolean {
  const token = req.cookies?.[accessCookieName(contest.slug)];
  if (typeof token !== 'string') return false;
  try {
    const p = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    return p.purpose === 'event-access' && p.sub === contest.id && p.v === passwordVersion(contest.access_password_hash);
  } catch { return false; }
}

/** Mot de passe d'un événement privé (ou accès déjà donné), avec un nombre d'essais ratés limité par événement et par adresse IP. */
export async function eventPasswordOk(req: Request, contest: { id: string; slug: string; access_password_hash: string }, given: string | undefined): Promise<boolean> {
  if (hasAccessCookie(req, contest)) return true;
  if (!given) return false;
  const release = await countAttempt('event-password', `${contest.id}:${req.ip}`, EVENT_ACCESS_ATTEMPTS);
  const ok = await bcrypt.compare(given, contest.access_password_hash);
  if (ok) await release();
  return ok;
}

/** Concours visible publiquement (jamais les brouillons ; mot de passe vérifié pour les concours privés). */
async function loadPublicContest(req: Request, slug: string) {
  const c = (await q(`SELECT * FROM contests WHERE slug = $1 AND status IN ('active','paused','closed') AND moderation_hidden_at IS NULL`, [slug.toLowerCase()])).rows[0];
  if (!c) throw new HttpError(404, 'Concours introuvable', 'not_found');
  if (c.visibility === 'private' && c.access_password_hash) {
    const given = req.header('x-contest-password') ?? '';
    if (!(await eventPasswordOk(req, c, given))) throw new HttpError(401, 'Mot de passe du concours requis', 'password_required');
  }
  return c;
}

/** Événement en billetterie seule : aucune route de vote ni de classement n'y répond (la base le refuse aussi). */
function assertVotingEvent(c: { event_mode?: string }) {
  if (c.event_mode === 'ticketing_only') {
    throw new HttpError(409, 'Cet événement vend uniquement des billets : il n’y a pas de vote.', 'ticketing_only');
  }
}

// ---------- Page du concours ----------
/** Données publiques d'un événement (aussi utilisées par l'aperçu du mini-site, même pour un brouillon). */
export async function publicContestPayload(c: any) {
  const [cands, sessions, categories, catalog, sales] = await Promise.all([
    q(`SELECT id, number, name, description, image_key, kind, kind_label, category_id, profile
         FROM candidates WHERE contest_id = $1 AND is_active ORDER BY sort_order, number`, [c.id]),
    listSessions(c.id),
    q('SELECT id, name, description, sort_order FROM event_categories WHERE contest_id = $1 AND is_active ORDER BY sort_order, name', [c.id]),
    // Phase 7 : type d'événement (vocabulaire des participants) et catégorie de la plateforme, pour l'interface publique.
    q(`SELECT et.code, et.label, et.vocabulary, et.setup, pc.code AS category_code, pc.label AS category_label
         FROM event_types et LEFT JOIN platform_categories pc ON pc.code = $2 WHERE et.code = $1`, [c.event_type ?? 'contest', c.category_code ?? null]),
    // État de la vente des billets calculé par la base (pause des votes, fin du jour de l'événement, annulation).
    q('SELECT contest_ticket_sales_state($1) AS state', [c.id]),
  ]);
  const et = catalog.rows[0];
  // Les règles affichées au niveau du concours sont celles de la session principale (compatibilité des pages existantes).
  const primary = sessions.find((x) => x.is_primary) ?? null;
  const packs = await q('SELECT id, label, votes_count, price_xaf, voting_session_id FROM vote_packs WHERE contest_id = $1 AND is_active ORDER BY votes_count', [c.id]);
  const rules = primary ?? c;
  return {
    contest: toCamel({ id: c.id, name: c.name, slug: c.slug, description: c.description, rules: c.rules, organizer_name: c.organizer_name,
      status: c.status, vote_type: rules.vote_type, vote_price_xaf: rules.vote_price_xaf, currency: c.currency, starts_at: rules.starts_at, ends_at: rules.ends_at,
      max_choices_per_vote: rules.max_choices_per_vote, free_votes_per_period: rules.free_votes_per_period, free_vote_period_hours: rules.free_vote_period_hours,
      results_display: rules.results_display, default_locale: c.default_locale, theme: c.theme, banner_key: c.banner_key, site_content: c.site_content,
      ticketing_enabled: c.ticketing_enabled === true, event_mode: c.event_mode ?? 'voting',
      ticket_sales_state: sales.rows[0]?.state ?? 'disabled',
      cancelled_at: c.cancelled_at ?? null, cancellation_reason: c.cancelled_at ? c.cancellation_reason ?? null : null }),
    /** Date, heures et lieu de l'événement (réglages des billets, lieu de création par défaut). */
    eventInfo: resolveEventInfo(c.site_content, readTicketSettings(c.ticket_settings)),
    candidates: cands.rows.map((x) => toCamel(x)),
    // Packs de la session principale sous la clé historique ; tous les packs restent rattachés à leur session.
    packs: packs.rows.filter((x) => !primary || x.voting_session_id === primary.id).map((x) => toCamel(x)),
    votingSessions: sessions.map((x) => ({ ...publicSession(c, x), packs: packs.rows.filter((p) => p.voting_session_id === x.id).map((p) => toCamel(p)) })),
    categories: categories.rows.map((x) => toCamel(x)),
    eventType: et ? publicEventType(et, c.site_content) : null,
    platformCategory: et?.category_code ? { code: et.category_code, label: et.category_label } : null,
  };
}

publicRouter.get('/contests/:slug', ah(async (req, res) => {
  const c = await loadPublicContest(req, req.params.slug as string);
  res.json(await publicContestPayload(c));
}));

/** Un invité saisit le mot de passe d'un événement privé. 403 (et non 401) : ce n'est pas une session expirée. */
publicRouter.post('/contests/:slug/access', ah(async (req, res) => {
  const { password } = z.object({ password: z.string().min(1).max(100) }).strict().parse(req.body);
  const c = (await q(`SELECT id, slug, visibility, access_password_hash FROM contests
                       WHERE slug = $1 AND status IN ('active','paused','closed') AND moderation_hidden_at IS NULL`,
    [(req.params.slug as string).toLowerCase()])).rows[0];
  if (!c) throw new HttpError(404, 'Événement introuvable', 'not_found');
  res.setHeader('Cache-Control', 'no-store');
  if (c.visibility === 'private' && c.access_password_hash) {
    if (!(await eventPasswordOk(req, c, password))) throw new HttpError(403, 'Mot de passe incorrect', 'event_password_invalid');
    const token = jwt.sign({ sub: c.id, purpose: 'event-access', v: passwordVersion(c.access_password_hash) },
      config.JWT_SECRET, { algorithm: 'HS256', expiresIn: `${ACCESS_DAYS}d` });
    res.cookie(accessCookieName(c.slug), token, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/', maxAge: ACCESS_DAYS * 24 * 3600 * 1000 });
  }
  res.json({ ok: true });
}));

// Mini-site publié (null si l'organisateur n'a pas encore publié de design : la page historique s'affiche)
publicRouter.get('/contests/:slug/site', ah(async (req, res) => {
  const c = await loadPublicContest(req, req.params.slug as string);
  res.json(await publicSitePayload(c.id, 'published'));
}));

// Domaine personnalisé vérifié -> adresse de l'événement (utilisé par le middleware du site)
publicRouter.get('/domains/:host', ah(async (req, res) => {
  const host = String(req.params.host).toLowerCase();
  const r = await q(`SELECT c.slug FROM event_websites w JOIN contests c ON c.id = w.contest_id
                      WHERE w.custom_domain = $1 AND w.domain_verified_at IS NOT NULL AND c.status IN ('active','paused','closed') AND c.moderation_hidden_at IS NULL`, [host]);
  if (!r.rows[0]) throw new HttpError(404, 'Domaine inconnu', 'not_found');
  res.set('Cache-Control', 'public, max-age=300').json({ slug: r.rows[0].slug });
}));

// Classement global + répartition par catégorie, selon les réglages de la session (?session=<id>, principale par défaut)
publicRouter.get('/contests/:slug/results', ah(async (req, res) => {
  const c = await loadPublicContest(req, req.params.slug as string);
  if (c.event_mode === 'ticketing_only') throw new HttpError(404, 'Pas de classement : cet événement vend uniquement des billets', 'ticketing_only');
  const sessionId = typeof req.query.session === 'string' ? z.string().uuid().parse(req.query.session) : null;
  const s = await resolveSession(c.id, sessionId);
  if (!resultsVisible(c, s)) throw new HttpError(403, 'Les résultats ne sont pas publics pour le moment', 'results_hidden');
  const out = await sessionResults(s, { activeOnly: true, withCounts: s.show_vote_counts });
  res.json({ status: c.status, session: { id: s.id, name: s.name, status: s.status, showVoteCounts: s.show_vote_counts }, ...out });
}));

// ---------- Choix du votant ----------
const choicesSchema = z.array(z.object({ candidateId: z.string().uuid(), quantity: z.number().int().min(1).max(100000) })).min(1).max(50)
  .refine((a) => new Set(a.map((x) => x.candidateId)).size === a.length, 'Candidat en double');

// ---------- Vote gratuit : numéro requis, sans SMS ni code de vérification ----------
publicRouter.post('/contests/:slug/votes/free', ah(async (req, res) => {
  const body = z.object({ phone: z.string(), choices: choicesSchema, locale: z.enum(['fr', 'en']).optional(),
    votingSessionId: z.string().uuid().optional() }).parse(req.body);
  const phone = normalizePhone(body.phone);
  const c = await loadPublicContest(req, req.params.slug as string);
  assertVotingEvent(c);
  const s = await resolveSession(c.id, body.votingSessionId);
  assertSessionOpen(c, s);
  assertKindAllowed(s, 'free');
  const votes = await assertChoiceRules(s, body.choices);
  const phoneHash = hashTarget(phone);
  await assertVoterLimit(s, phoneHash, votes);
  const out = await withTx(null, async (cx) => {
    await assertEligible(c.id, s, body.choices, cx);
    // Le quota par numéro et par période (et le plafond par votant) reste contrôlé par la base, sous verrou.
    const o = (await cx.query(
      `INSERT INTO vote_orders (contest_id, voting_session_id, kind, status, votes_count, voter_phone_hash, voter_phone_masked, ip, user_agent, locale, expires_at)
       VALUES ($1,$2,'free','pending',$3,$4,$5,$6,$7,$8, now() + interval '15 minutes') RETURNING id, reference`,
      [c.id, s.id, votes, phoneHash, maskPhone(phone), req.ip ?? null, req.header('user-agent')?.slice(0, 300) ?? null, body.locale ?? null])).rows[0];
    for (const ch of body.choices) {
      await cx.query('INSERT INTO vote_order_choices (order_id, contest_id, candidate_id, quantity) VALUES ($1,$2,$3,$4)', [o.id, c.id, ch.candidateId, ch.quantity]);
    }
    await cx.query('SELECT confirm_free_order($1)', [o.id]);
    return o;
  }).catch((e: any) => {
    // Quota atteint : message clair, y compris en production (où les messages des règles de la base sont masqués).
    if (e?.code === '23514' && /Quota de votes gratuits atteint/.test(String(e.message))) {
      throw new HttpError(422, /catégorie/.test(String(e.message))
        ? 'Tu as déjà utilisé tes votes gratuits dans cette catégorie pour le moment. Tu peux voter dans une autre catégorie ou revenir plus tard.'
        : 'Tu as déjà utilisé tes votes gratuits pour le moment. Reviens plus tard pour voter à nouveau.', 'free_quota_reached');
    }
    throw e;
  });
  res.status(201).json({ reference: out.reference, votes, status: 'confirmed', votingSessionId: s.id });
}));

// ---------- Vote payant : création de la commande + demande de paiement ----------
const orderSchema = z.object({
  method: z.enum(['mtn_momo', 'orange_money', 'card']),
  phone: z.string().optional(),
  email: z.string().email('Adresse e-mail invalide').optional(),
  packId: z.string().uuid().optional(),
  choices: choicesSchema,
  locale: z.enum(['fr', 'en']).optional(),
  votingSessionId: z.string().uuid().optional(),
});

// Devis : le votant voit le total (prix + frais) AVANT de lancer le paiement. Aucun effet de bord.
publicRouter.post('/contests/:slug/quote', ah(async (req, res) => {
  const body = orderSchema.parse(req.body);
  const c = await loadPublicContest(req, req.params.slug as string);
  assertVotingEvent(c);
  const s = await resolveSession(c.id, body.votingSessionId);
  assertSessionOpen(c, s);
  assertKindAllowed(s, 'paid');
  await assertChoiceRules(s, body.choices);
  const { votes, subtotal } = await priceFor(s, body);
  const fee = defaultPaymentProvider().estimateFee(subtotal);
  res.json({ votes, subtotalXaf: subtotal, feeXaf: fee, totalXaf: subtotal + fee, currency: 'XAF' });
}));

publicRouter.post('/contests/:slug/orders', ah(async (req, res) => {
  const body = orderSchema.parse(req.body);
  const idem = req.header('idempotency-key')?.slice(0, 100) || null;
  const c = await loadPublicContest(req, req.params.slug as string);
  assertVotingEvent(c);
  const s = await resolveSession(c.id, body.votingSessionId);
  assertSessionOpen(c, s);
  assertKindAllowed(s, 'paid');
  // Le numéro reste demandé pour la carte : il identifie le votant (plafond de votes par numéro).
  if (!body.phone) throw new HttpError(400, body.method === 'card' ? 'Numéro de téléphone requis' : 'Numéro Mobile Money requis', 'phone_required');
  const phone = normalizePhone(body.phone);
  const phoneHash = hashTarget(phone);
  const provider = defaultPaymentProvider();
  const requestedVotes = await assertChoiceRules(s, body.choices);

  // Rejeu avec la même clé : on renvoie la commande existante
  if (idem) {

    const ex = (await q(
      `SELECT
         o.reference,
         o.status,
         o.subtotal_xaf,
         o.fee_xaf,
         o.total_xaf,
         o.expires_at,
         p.authorization_url
       FROM vote_orders o
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.idempotency_key = $1
         AND o.contest_id = $2`,
      [idem, c.id],
    )).rows[0];

    if (ex) {
      return res.json({
        reference: ex.reference,
        status: ex.status,
        subtotalXaf: ex.subtotal_xaf,
        feeXaf: ex.fee_xaf,
        totalXaf: ex.total_xaf,
        expiresAt: ex.expires_at,
        authorizationUrl: ex.authorization_url ?? null,
        replayed: true,
      });
    }

  }

  const created = await withTx(null, async (cx) => {
    await assertEligible(c.id, s, body.choices, cx);
    const { votes, subtotal, packId } = await priceFor(s, body, cx);
    await assertVoterLimit(s, phoneHash, Math.max(votes, requestedVotes), cx);

    // Montants calculés côté serveur, jamais fournis par le client ; la base les revérifie (CHECK orders_amounts)
    const fee = provider.estimateFee(subtotal);
    assertPaymentAmount(body.method, subtotal + fee);
    const bps: number = (await cx.query('SELECT current_commission_bps() AS v')).rows[0].v;
    const commission = Math.floor((subtotal * bps + 5000) / 10000);
    const o = (await cx.query(
      `INSERT INTO vote_orders (contest_id, kind, status, votes_count, pack_id, unit_price_xaf, subtotal_xaf, fee_xaf, total_xaf,
         commission_rate_bps, commission_xaf, creator_net_xaf, voter_phone_hash, voter_phone_masked, ip, user_agent, locale, idempotency_key,
         expires_at, voting_session_id)
       VALUES ($1,'paid','pending',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
         now() + make_interval(mins => GREATEST(COALESCE(setting_int('order_expiry_minutes'), 15), $18)::int), $17)
       RETURNING id, reference, total_xaf, expires_at`,
      [c.id, votes, packId, s.vote_price_xaf, subtotal, fee, subtotal + fee, bps, commission, subtotal - commission,
       phoneHash, maskPhone(phone), req.ip ?? null, req.header('user-agent')?.slice(0, 300) ?? null,
       body.locale ?? null, idem, s.id, minOrderMinutes(body.method)])).rows[0];
    for (const ch of body.choices) {
      await cx.query('INSERT INTO vote_order_choices (order_id, contest_id, candidate_id, quantity) VALUES ($1,$2,$3,$4)', [o.id, c.id, ch.candidateId, ch.quantity]);
    }
    const pay = (await cx.query(
       `INSERT INTO payments (
    order_id, provider, method, amount_xaf, fee_xaf,
    payer_phone_masked, payer_email
  )
  VALUES ($1,$2,$3,$4,$5,$6,$7)
  RETURNING id`,
  [
    o.id,
    provider.name,
    body.method,
    subtotal + fee,
    fee,
    maskPhone(phone),
    body.email ?? null,
  ],
)).rows[0];
    return { order: o, paymentId: pay.id as string, subtotal, fee, total: subtotal + fee, votes };
  });

  // Appel à l'agrégateur HORS transaction ; en cas d'échec, le paiement est clos proprement
  let authorizationUrl: string | undefined;

  try {
    const { providerReference, authorizationUrl: paymentUrl } = await initiateProviderPayment(provider, {
  reference: created.order.reference,
  amountXaf: created.total,
  method: body.method as PaymentMethod,
  phone,
  email: body.email,
  purpose: 'vote',
  eventId: c.id,
  returnUrl: paymentReturnUrl(created.order.reference),
});

authorizationUrl = paymentUrl;

await q(
  `UPDATE payments
   SET provider_reference = $2,
       authorization_url = $3,
       status = 'pending'
   WHERE id = $1`,
  [created.paymentId, providerReference, authorizationUrl ?? null],
);
  } catch (e) {
    if (e instanceof PaymentProviderError && e.ambiguous) {
      // Issue inconnue (délai dépassé, coupure) : la demande a peut-être atteint le téléphone.
      // On ne conclut PAS à un échec : le paiement reste « initié », le webhook ou le rapprochement tranchera.
      console.error('[paiement] initiation incertaine', created.order.reference, e.message);
      throw new HttpError(504, 'Le service de paiement ne répond pas. Si tu as reçu une demande sur ton téléphone, valide-la ; sinon réessaie dans un instant.', 'provider_timeout');
    }
    console.error('[paiement] initiation refusée', created.order.reference, e instanceof Error ? e.message : e);
    await q('SELECT fail_payment($1, $2)', [created.paymentId, 'initiation impossible']);
    throw new HttpError(502, 'Le service de paiement est indisponible, réessaie dans un instant', 'provider_unavailable');
  }
  res.status(201).json({
  reference: created.order.reference,
  status: 'pending',
  votes: created.votes,
  subtotalXaf: created.subtotal,
  feeXaf: created.fee,
  totalXaf: created.total,
  currency: 'XAF',
  expiresAt: created.order.expires_at,
  authorizationUrl: authorizationUrl ?? null,
  instructions: authorizationUrl
    ? 'Finalise ton paiement sur la page sécurisée de Mercy Pay.'
    : 'Valide la demande de paiement reçue sur ton téléphone (code USSD)',
});
}));

// Reçu / suivi : aucune donnée personnelle ; la référence est aléatoire (CSPRNG)
publicRouter.get('/orders/:reference', ah(async (req, res) => {
  const r = (await q(
    `SELECT o.reference, o.status, o.kind, o.votes_count, o.total_xaf, o.confirmed_at, c.name AS contest_name, c.slug,
            -- Refonte (capture 11) : l'écran de confirmation prend la couleur publique de l'événement
            CASE WHEN c.theme->>'primaryColor' ~* '^#[0-9a-f]{6}$' THEN c.theme->>'primaryColor' END AS accent_color
       FROM vote_orders o JOIN contests c ON c.id = o.contest_id WHERE o.reference = $1`, [req.params.reference])).rows[0];
  if (!r) throw new HttpError(404, 'Commande introuvable', 'not_found');
  // Écran « Vote enregistré » : seulement si le paiement est confirmé ET les votes comptés (voir voting/confirmation.ts)
  res.json({ order: toCamel(r), confirmation: await voteConfirmation(r.reference) });
}));


// Vérification manuelle du paiement auprès de l'agrégateur
publicRouter.post('/orders/:reference/verify', ah(async (req, res) => {
  const payment = (await q(
    `SELECT p.provider, p.provider_reference
       FROM payments p
       JOIN vote_orders o ON o.id = p.order_id
      WHERE o.reference = $1`,
    [req.params.reference],
  )).rows[0];

  if (!payment) {
    throw new HttpError(404, 'Paiement introuvable', 'payment_not_found');
  }

  if (!payment.provider_reference) {
    throw new HttpError(409, 'Référence du paiement indisponible', 'provider_reference_missing');
  }

  if (LEGACY_PAYMENT_PROVIDERS.has(payment.provider)) {
    throw new HttpError(410, 'Paiement réalisé avec un ancien prestataire : il est conservé tel quel dans l’historique', 'provider_retired');
  }
  const provider = getPaymentProvider(payment.provider);

  if (!provider) {
    throw new HttpError(502, 'Prestataire de paiement indisponible', 'provider_unavailable');
  }

  const verification = await reconcileProviderPayment(
    provider,
    payment.provider_reference,
  );

  const order = (await q(
    `SELECT o.reference, o.status, o.kind, o.votes_count, o.total_xaf,
            o.confirmed_at, c.name AS contest_name, c.slug
       FROM vote_orders o
       JOIN contests c ON c.id = o.contest_id
      WHERE o.reference = $1`,
    [req.params.reference],
  )).rows[0];

  if (!order) {
    throw new HttpError(404, 'Commande introuvable', 'not_found');
  }

  res.json({
    verification,
    order: toCamel(order),
    confirmation: await voteConfirmation(order.reference),
  });
}));
