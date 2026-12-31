import { EVENT_ACCESS_ATTEMPTS, countAttempt } from '../attempts.js';
import { eventPasswordOk } from './public.js';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { ah, HttpError, toCamel } from '../http.js';
import { q, withTx } from '../db.js';
import { hashTarget, maskPhone, normalizePhone } from '../security.js';
import { defaultPaymentProvider, getPaymentProvider, LEGACY_PAYMENT_PROVIDERS, PaymentProviderError, type PaymentMethod } from '../providers.js';
import { reconcileProviderPayment } from './webhooks.js';
import { createTicketPdf } from '../ticket-pdf.js';
import { loadTicketContext, ticketBrand } from '../ticketing/context.js';
import { assertPaymentAmount, initiateProviderPayment, minOrderMinutes, paymentReturnUrl, ticketCommission, TICKET_COMMISSION_BPS } from '../payments/payment.service.js';

export const ticketingRouter = Router();

const itemsSchema = z.array(z.object({
  ticketTypeId: z.string().uuid(),
  quantity: z.number().int().min(1).max(100),
})).min(1).max(10).refine(
  (items) => new Set(items.map((item) => item.ticketTypeId)).size === items.length,
  'Un type de billet ne peut apparaître qu’une fois.',
);

const accessCodeSchema = z.string().trim().max(40).transform((v) => v.toUpperCase()).optional();

const checkoutSchema = z.object({
  buyerName: z.string().trim().min(1).max(120),
  phone: z.string().min(6).max(32),
  email: z.string().trim().email().max(254).optional(),
  /** Absent pour une commande entièrement gratuite (042) ; obligatoire dès qu'il y a un montant à payer. */
  method: z.enum(['mtn_momo', 'orange_money', 'card']).optional(),
  items: itemsSchema,
  accessCode: accessCodeSchema,
});

/** Statuts affichés d'un billet (cahier des charges 4.4), calculés par ticket_display_status() en base. */
export const TICKET_STATUS_LABELS: Record<string, string> = {
  pending_payment: 'En attente de paiement', paid: 'Payé', cancelled: 'Annulé',
  refunded: 'Remboursé', used: 'Utilisé', expired: 'Expiré',
};

/** Une offre « sur code » n'est visible et achetable qu'avec le code fourni par l'organisateur. */
const VISIBLE_TO = `(t.visibility = 'public' OR (t.visibility = 'code' AND t.access_code = $2))`;

async function purchasableType(
  db: { query: (text: string, params: unknown[]) => Promise<{ rows: any[] }> }, ticketTypeId: string, contestId: string, accessCode: string | null,
) {
  return (await db.query(
    `SELECT t.id, t.name, t.price_xaf, t.min_per_order, t.max_per_order
       FROM ticket_types t
      WHERE t.id = $1 AND t.contest_id = $3 AND t.is_active AND ${VISIBLE_TO}
        AND (t.sales_start_at IS NULL OR t.sales_start_at <= now())
        AND (t.sales_end_at IS NULL OR t.sales_end_at > now())`,
    [ticketTypeId, accessCode, contestId],
  )).rows[0] as { id: string; name: string; price_xaf: number; min_per_order: number; max_per_order: number | null } | undefined;
}

function assertOrderLimits(type: { name: string; min_per_order: number; max_per_order: number | null }, quantity: number) {
  if (quantity < Number(type.min_per_order)) {
    throw new HttpError(422, `Minimum ${type.min_per_order} billet(s) « ${type.name} » par commande`, 'ticket_min_per_order');
  }
  if (type.max_per_order !== null && quantity > Number(type.max_per_order)) {
    throw new HttpError(422, `Maximum ${type.max_per_order} billet(s) « ${type.name} » par commande`, 'ticket_max_per_order');
  }
}

/** Exécute une recherche par code d'accès : les codes faux sont limités par événement et par adresse IP. */
async function withAccessCode<T>(req: Request, contestId: string, find: () => Promise<T>): Promise<T> {
  const release = await countAttempt('ticket-code', `${contestId}:${req.ip}`, EVENT_ACCESS_ATTEMPTS);
  const found = await find();
  if (found) await release();
  return found;
}

/** Offre achetable : publique, ou réservée si le code est le bon. Un code faux n'est compté que s'il est nécessaire. */
async function findType(req: Request, db: Parameters<typeof purchasableType>[0], ticketTypeId: string, contestId: string, code: string | null) {
  const open = await purchasableType(db, ticketTypeId, contestId, null);
  if (open || !code) return open;
  return withAccessCode(req, contestId, () => purchasableType(db, ticketTypeId, contestId, code));
}

async function loadTicketContest(req: Request) {
  const slug = req.params.slug as string;
  const contest = (await q(
    `SELECT id, name, slug, status, visibility, access_password_hash, ticketing_enabled,
            ticket_sales_state(event_mode, status, ticketing_enabled, cancelled_at, ticket_settings) AS sales_state
       FROM contests WHERE slug = $1 AND status IN ('active','paused','closed') AND moderation_hidden_at IS NULL`,
    [slug.toLowerCase()],
  )).rows[0];
  if (!contest) throw new HttpError(404, 'Événement introuvable', 'not_found');
  if (contest.visibility === 'private' && contest.access_password_hash) {
    if (!(await eventPasswordOk(req, contest, req.header('x-contest-password')))) {
      throw new HttpError(401, 'Mot de passe de l’événement requis', 'password_required');
    }
  }
  // Billetterie désactivée par l'organisateur : aucune offre ni achat n'est exposé au public.
  // Les billets déjà vendus restent consultables et contrôlables (routes par référence et check-in).
  if (!contest.ticketing_enabled) {
    throw new HttpError(404, 'Pas de billetterie pour cet événement', 'ticketing_disabled');
  }
  // Événement avec vote : la pause ou la clôture des votes n'arrête pas la vente (audit, point 5).
  // La vente s'arrête à la fin du jour de l'événement (point 6) ou à son annulation (point 8).
  if (contest.sales_state !== 'open') {
    const message = contest.sales_state === 'cancelled' ? 'Cet événement est annulé : la vente de billets est arrêtée'
      : contest.sales_state === 'ended' ? 'La vente de billets est terminée pour cet événement'
        : 'La billetterie de cet événement est fermée';
    throw new HttpError(409, message, contest.sales_state === 'cancelled' ? 'event_cancelled' : 'ticket_sales_closed');
  }
  return contest;
}

ticketingRouter.get('/contests/:slug/ticket-types', ah(async (req, res) => {
  const contest = await loadTicketContest(req);
  const code = accessCodeSchema.parse(typeof req.query.code === 'string' ? req.query.code : undefined) || null;
  if (code) await withAccessCode(req, contest.id, async () => (await q(
    `SELECT 1 FROM ticket_types WHERE contest_id = $1 AND is_active AND visibility = 'code' AND access_code = $2 LIMIT 1`, [contest.id, code])).rows[0]);
  const rows = await q(
    `SELECT t.id, t.name, t.description, t.price_xaf, t.capacity,
            t.sales_start_at, t.sales_end_at, t.access_conditions, t.visibility,
            t.min_per_order, t.max_per_order, ticket_max_per_buyer(t.price_xaf, t.max_per_buyer, t.min_per_order) AS max_per_buyer, t.access_starts_at, t.access_ends_at,
            (t.sales_start_at IS NOT NULL AND t.sales_start_at > now()) AS upcoming,
            CASE WHEN t.capacity IS NULL THEN NULL ELSE GREATEST(0, t.capacity - COALESCE((
              SELECT sum(i.quantity) FROM ticket_order_items i
              JOIN ticket_orders o ON o.id = i.order_id
              WHERE i.ticket_type_id = t.id
                AND (o.status IN ('pending','confirmed') OR (o.status = 'expired' AND o.expires_at > now() - interval '15 minutes'))
                AND (o.status = 'confirmed' OR o.expires_at > now() - interval '15 minutes')
            ), 0)) END AS remaining
       FROM ticket_types t
      WHERE t.contest_id = $1 AND t.is_active AND ${VISIBLE_TO}
        AND (t.sales_end_at IS NULL OR t.sales_end_at > now())
      ORDER BY t.sort_order, t.created_at, t.name`,
    [contest.id, code],
  );
  // Les offres pas encore ouvertes sont affichées (« bientôt en vente ») mais non achetables.
  res.json({
    ticketTypes: rows.rows.map((row) => {
      const out = toCamel(row) as Record<string, unknown>;
      out.salesState = row.upcoming ? 'upcoming' : row.remaining !== null && Number(row.remaining) <= 0 ? 'sold_out' : 'on_sale';
      delete out.upcoming;
      return out;
    }),
    codeAccepted: code ? rows.rows.some((row) => row.visibility === 'code') : null,
  });
}));

ticketingRouter.post('/contests/:slug/ticket-quote', ah(async (req, res) => {
  const body = z.object({ items: itemsSchema, accessCode: accessCodeSchema }).parse(req.body);
  const contest = await loadTicketContest(req);
  let subtotal = 0;
  const lines = [];
  for (const item of body.items) {
    const type = await findType(req, { query: q }, item.ticketTypeId, contest.id, body.accessCode || null);
    if (!type) throw new HttpError(400, 'Type de billet indisponible', 'ticket_type_unavailable');
    assertOrderLimits(type, item.quantity);
    const lineTotal = Number(type.price_xaf) * item.quantity;
    subtotal += lineTotal;
    lines.push({ ticketTypeId: type.id, name: type.name, quantity: item.quantity,
      unitPriceXaf: Number(type.price_xaf), lineTotalXaf: lineTotal });
  }
  if (!Number.isSafeInteger(subtotal) || subtotal < 0) {
    throw new HttpError(422, 'Montant de commande invalide', 'ticket_amount_invalid');
  }
  const fee = subtotal === 0 ? 0 : defaultPaymentProvider().estimateFee(subtotal);
  res.json({ lines, subtotalXaf: subtotal, feeXaf: fee, totalXaf: subtotal + fee, currency: 'XAF' });
}));

ticketingRouter.post('/contests/:slug/ticket-orders', ah(async (req, res) => {
  const body = checkoutSchema.parse(req.body);
  const contest = await loadTicketContest(req);
  const provider = defaultPaymentProvider();
  const phone = normalizePhone(body.phone);
  const idem = req.header('idempotency-key')?.slice(0, 100) || null;

  if (idem) {
    const existing = (await q(
      `SELECT o.reference, o.status, o.subtotal_xaf, o.fee_xaf, o.total_xaf,
              o.expires_at, p.authorization_url
         FROM ticket_orders o LEFT JOIN ticket_payments p ON p.order_id = o.id
        WHERE o.idempotency_key = $1 AND o.contest_id = $2`,
      [idem, contest.id],
    )).rows[0];
    if (existing) {
      return res.json({
        reference: existing.reference, status: existing.status,
        subtotalXaf: Number(existing.subtotal_xaf), feeXaf: Number(existing.fee_xaf),
        totalXaf: Number(existing.total_xaf), expiresAt: existing.expires_at,
        authorizationUrl: existing.authorization_url ?? null, replayed: true,
      });
    }
  }

  const created = await withTx(null, async (cx) => {
    const ticketTypes: Array<{ id: string; price_xaf: number }> = [];
    let subtotal = 0;
    const buyerHash = hashTarget(phone);
    for (const item of [...body.items].sort((a, b) => a.ticketTypeId.localeCompare(b.ticketTypeId))) {
      // Visibilité et appartenance vérifiées AVANT de verrouiller le stock.
      const type = await findType(req, cx, item.ticketTypeId, contest.id, body.accessCode || null);
      if (!type) throw new HttpError(400, 'Type de billet indisponible', 'ticket_type_unavailable');
      assertOrderLimits(type, item.quantity);
      // Verrou, période de vente, stock, limites par commande et par acheteur (028).
      await cx.query('SELECT reserve_ticket_inventory_limited($1, $2, $3)', [item.ticketTypeId, item.quantity, buyerHash]);
      ticketTypes.push(type);
      subtotal += Number(type.price_xaf) * item.quantity;
    }
    if (!Number.isSafeInteger(subtotal) || subtotal < 0) {
      throw new HttpError(422, 'Montant de commande invalide', 'ticket_amount_invalid');
    }
    const free = subtotal === 0;
    if (!free && !body.method) throw new HttpError(422, 'Choisis un moyen de paiement', 'payment_method_required');
    const fee = free ? 0 : provider.estimateFee(subtotal);
    if (!free) assertPaymentAmount(body.method!, subtotal + fee);
    const commission = ticketCommission(subtotal);
    const order = (await cx.query(
      `INSERT INTO ticket_orders (
        contest_id, buyer_name, buyer_phone_hash, buyer_phone_masked,
        subtotal_xaf, fee_xaf, total_xaf, commission_xaf, creator_net_xaf,
        idempotency_key, buyer_email, expires_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
        now() + make_interval(mins => GREATEST(COALESCE(setting_int('order_expiry_minutes'), 15), $12)::int))
      RETURNING id, reference, subtotal_xaf, fee_xaf, total_xaf, expires_at`,
      [contest.id, body.buyerName, buyerHash, maskPhone(phone), subtotal, fee,
        subtotal + fee, commission, subtotal - commission, idem, body.email ?? null, free ? 0 : minOrderMinutes(body.method!)],
    )).rows[0];

    for (const item of body.items) {
      const type = ticketTypes.find((candidate) => candidate.id === item.ticketTypeId)!;
      await cx.query(
        `INSERT INTO ticket_order_items
          (order_id, contest_id, ticket_type_id, quantity, unit_price_xaf, line_total_xaf)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [order.id, contest.id, item.ticketTypeId, item.quantity,
          Number(type.price_xaf), Number(type.price_xaf) * item.quantity],
      );
    }
    // Commande gratuite (042) : billets émis tout de suite, sans agrégateur ni écriture comptable.
    if (free) {
      await cx.query('SELECT confirm_free_ticket_order($1)', [order.id]);
      return { order, paymentId: null };
    }
    const payment = (await cx.query(
      `INSERT INTO ticket_payments
        (order_id, provider, method, amount_xaf, fee_xaf, payer_phone_masked)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [order.id, provider.name, body.method, subtotal + fee, fee, maskPhone(phone)],
    )).rows[0];
    return { order, paymentId: payment.id as string };
  }).catch((error: any) => {
    // Règles de stock, de période et de limites levées par la base : messages rédigés par nous, sûrs à afficher.
    if (error?.code === '23514' && !error.constraint) throw new HttpError(422, error.message, 'ticket_unavailable');
    throw error;
  });

  if (created.paymentId === null) {
    return res.status(201).json({
      reference: created.order.reference, status: 'confirmed', subtotalXaf: 0, feeXaf: 0, totalXaf: 0, currency: 'XAF',
      expiresAt: created.order.expires_at, authorizationUrl: null, commissionRateBps: TICKET_COMMISSION_BPS, transactionType: 'ticket',
    });
  }

  let authorizationUrl: string | undefined;
  try {
    const initiated = await initiateProviderPayment(provider, {
      reference: created.order.reference,
      amountXaf: Number(created.order.total_xaf),
      method: body.method as PaymentMethod,
      phone,
      email: body.email,
      name: body.buyerName,
      purpose: 'ticket',
      eventId: contest.id,
      returnUrl: paymentReturnUrl(created.order.reference),
    });
    authorizationUrl = initiated.authorizationUrl;
    await q(
      `UPDATE ticket_payments
          SET provider_reference = $2, authorization_url = $3, status = 'pending'
        WHERE id = $1`,
      [created.paymentId, initiated.providerReference, authorizationUrl ?? null],
    );
  } catch (error) {
    if (error instanceof PaymentProviderError && error.ambiguous) {
      // Issue inconnue : places gardées jusqu'à l'expiration normale de la commande ; le webhook ou le rapprochement tranchera.
      console.error('[billetterie] initiation incertaine', created.order.reference, error.message);
      throw new HttpError(504, 'Le service de paiement ne répond pas. Si tu as reçu une demande sur ton téléphone, valide-la ; sinon réessaie dans un instant.', 'provider_timeout');
    }
    console.error('[billetterie] initiation paiement refusée', created.order.reference, error instanceof Error ? error.message : error);
    await q(
      `UPDATE ticket_payments SET status = 'failed', failure_reason = 'initiation impossible',
        completed_at = now() WHERE id = $1`,
      [created.paymentId],
    );
    await q(`UPDATE ticket_orders SET status = 'cancelled' WHERE id = $1`, [created.order.id]);
    throw new HttpError(502, 'Le service de paiement est indisponible, réessaie dans un instant', 'provider_unavailable');
  }

  res.status(201).json({
    reference: created.order.reference,
    status: 'pending',
    subtotalXaf: Number(created.order.subtotal_xaf),
    feeXaf: Number(created.order.fee_xaf),
    totalXaf: Number(created.order.total_xaf),
    currency: 'XAF',
    expiresAt: created.order.expires_at,
    authorizationUrl: authorizationUrl ?? null,
    commissionRateBps: TICKET_COMMISSION_BPS,
    transactionType: 'ticket',
  });
}));

ticketingRouter.get('/ticket-orders/:reference', ah(async (req, res) => {
  await q(
    `UPDATE ticket_orders SET status = 'expired'
      WHERE reference = $1 AND status = 'pending' AND expires_at < now()`,
    [req.params.reference],
  );
  const order = (await q(
    `SELECT o.contest_id, o.reference, o.status, o.buyer_name, o.subtotal_xaf, o.fee_xaf,
            o.total_xaf, o.created_at, o.confirmed_at, o.expires_at, c.name AS contest_name, c.slug,
            c.site_content->>'location' AS event_location, c.cancelled_at AS event_cancelled_at,
            EXISTS (SELECT 1 FROM ticket_payments p WHERE p.order_id = o.id AND p.needs_refund) AS needs_refund
       FROM ticket_orders o JOIN contests c ON c.id = o.contest_id
      WHERE o.reference = $1`,
    [req.params.reference],
  )).rows[0];
  if (!order) throw new HttpError(404, 'Commande de billets introuvable', 'not_found');
  const tickets = order.status === 'confirmed'
    ? (await q(
      `SELECT t.id, t.ticket_code, t.qr_token, t.status, t.checked_in_at, t.created_at,
              tt.name AS ticket_type, tt.access_conditions, tt.access_starts_at, tt.access_ends_at,
              ticket_display_status(t.status, o.status, tt.access_ends_at) AS display_status
         FROM tickets t JOIN ticket_types tt ON tt.id = t.ticket_type_id
         JOIN ticket_orders o ON o.id = t.order_id
        WHERE o.reference = $1 ORDER BY t.created_at, t.ticket_code`,
      [req.params.reference],
    )).rows
    : [];
  const { contest_id: contestId, ...publicOrder } = order;
  const ctx = await loadTicketContext(contestId);
  res.json({
    order: toCamel(publicOrder),
    look: ctx?.look ?? null,
    event: ctx?.event ?? null,
    tickets: tickets.map((ticket) => ({
      id: ticket.id,
      ticketCode: ticket.ticket_code,
      qrPayload: ticket.qr_token,
      status: ticket.status,
      displayStatus: ticket.display_status,
      displayStatusLabel: TICKET_STATUS_LABELS[ticket.display_status] ?? ticket.display_status,
      checkedInAt: ticket.checked_in_at,
      ticketType: ticket.ticket_type,
      accessConditions: ticket.access_conditions,
      accessStartsAt: ticket.access_starts_at,
      accessEndsAt: ticket.access_ends_at,
    })),
  });
}));

ticketingRouter.get('/ticket-orders/:reference/pdf', ah(async (req, res) => {
  const order = (await q(
    `SELECT o.contest_id, o.reference, o.status, o.buyer_name, o.confirmed_at, c.name AS contest_name,
            c.site_content->>'location' AS event_location
       FROM ticket_orders o JOIN contests c ON c.id = o.contest_id
      WHERE o.reference = $1`,
    [req.params.reference],
  )).rows[0];
  if (!order) throw new HttpError(404, 'Commande de billets introuvable', 'not_found');
  if (order.status !== 'confirmed') {
    // Lien ouvert dans un navigateur : page des billets (état du paiement, bouton de vérification) plutôt qu'un JSON brut.
    if (String(req.headers.accept ?? '').includes('text/html')) {
      res.redirect(303, `/paiement/billets/${encodeURIComponent(order.reference)}`);
      return;
    }
    throw new HttpError(409, 'Le PDF sera disponible après confirmation du paiement', 'ticket_payment_pending');
  }
  const rows = await q(
    `SELECT t.id, t.ticket_code, t.qr_token, tt.name AS ticket_type,
            tt.access_conditions, tt.access_starts_at, tt.access_ends_at
       FROM tickets t JOIN ticket_types tt ON tt.id = t.ticket_type_id
       JOIN ticket_orders o ON o.id = t.order_id
      WHERE o.reference = $1 AND t.status IN ('valid','checked_in')
      ORDER BY t.created_at, t.ticket_code`,
    [req.params.reference],
  );
  if (rows.rows.length === 0) throw new HttpError(409, 'Aucun billet émis pour cette commande', 'tickets_missing');
  const ctx = await loadTicketContext(order.contest_id);
  const pdf = await createTicketPdf(rows.rows.map((ticket) => ({
    ticketId: ticket.id,
    ticketCode: ticket.ticket_code,
    qrToken: ticket.qr_token,
    ticketType: ticket.ticket_type,
    contestName: order.contest_name,
    buyerName: order.buyer_name,
    orderReference: order.reference,
    purchasedAt: order.confirmed_at,
    location: order.event_location,
    accessConditions: ticket.access_conditions,
    accessStartsAt: ticket.access_starts_at,
    accessEndsAt: ticket.access_ends_at,
  })), ctx ? await ticketBrand(ctx) : null);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="VOTALLY-${order.reference}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}));

ticketingRouter.post('/ticket-orders/:reference/verify', ah(async (req, res) => {
  const payment = (await q(
    `SELECT p.provider, p.provider_reference
       FROM ticket_payments p JOIN ticket_orders o ON o.id = p.order_id
      WHERE o.reference = $1 ORDER BY p.initiated_at DESC LIMIT 1`,
    [req.params.reference],
  )).rows[0];
  if (!payment) throw new HttpError(404, 'Paiement de billet introuvable', 'payment_not_found');
  if (!payment.provider_reference) throw new HttpError(409, 'Référence de paiement indisponible', 'provider_reference_missing');
  if (LEGACY_PAYMENT_PROVIDERS.has(payment.provider)) {
    throw new HttpError(410, 'Paiement réalisé avec un ancien prestataire : il est conservé tel quel dans l’historique', 'provider_retired');
  }
  const paymentProvider = getPaymentProvider(payment.provider);
  if (!paymentProvider) throw new HttpError(502, 'Prestataire de paiement indisponible', 'provider_unavailable');
  const verification = await reconcileProviderPayment(paymentProvider, payment.provider_reference);
  const order = (await q('SELECT reference, status, total_xaf FROM ticket_orders WHERE reference = $1', [req.params.reference])).rows[0];
  res.json({ verification, order: toCamel(order) });
}));
