import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { ah, HttpError, toCamel } from '../http.js';
import { q, withTx } from '../db.js';
import { hashTarget, maskPhone, normalizePhone } from '../security.js';
import { defaultPaymentProvider, getPaymentProvider, type PaymentMethod } from '../providers.js';
import { reconcileProviderPayment } from './webhooks.js';
import { createTicketPdf } from '../ticket-pdf.js';
import { initiateProviderPayment } from '../payments/payment.service.js';

export const ticketingRouter = Router();

const itemsSchema = z.array(z.object({
  ticketTypeId: z.string().uuid(),
  quantity: z.number().int().min(1).max(100),
})).min(1).max(10).refine(
  (items) => new Set(items.map((item) => item.ticketTypeId)).size === items.length,
  'Un type de billet ne peut apparaître qu’une fois.',
);

const checkoutSchema = z.object({
  buyerName: z.string().trim().min(1).max(120),
  phone: z.string().min(6).max(32),
  email: z.string().email().optional(),
  method: z.enum(['mtn_momo', 'orange_money']),
  items: itemsSchema,
});

async function loadTicketContest(slug: string, password?: string) {
  const contest = (await q(
    `SELECT id, name, slug, status, visibility, access_password_hash
       FROM contests WHERE slug = $1 AND status IN ('active','paused','closed')`,
    [slug.toLowerCase()],
  )).rows[0];
  if (!contest) throw new HttpError(404, 'Événement introuvable', 'not_found');
  if (contest.visibility === 'private' && contest.access_password_hash) {
    if (!password || !(await bcrypt.compare(password, contest.access_password_hash))) {
      throw new HttpError(401, 'Mot de passe de l’événement requis', 'password_required');
    }
  }
  if (contest.status !== 'active') {
    throw new HttpError(409, 'La billetterie de cet événement est fermée', 'ticket_sales_closed');
  }
  return contest;
}

ticketingRouter.get('/contests/:slug/ticket-types', ah(async (req, res) => {
  const contest = await loadTicketContest(
    req.params.slug as string,
    req.header('x-contest-password') ?? undefined,
  );
  const rows = await q(
    `SELECT t.id, t.name, t.description, t.price_xaf, t.capacity,
            t.sales_start_at, t.sales_end_at,
            CASE WHEN t.capacity IS NULL THEN NULL ELSE GREATEST(0, t.capacity - COALESCE((
              SELECT sum(i.quantity) FROM ticket_order_items i
              JOIN ticket_orders o ON o.id = i.order_id
              WHERE i.ticket_type_id = t.id
                AND (o.status IN ('pending','confirmed') OR (o.status = 'expired' AND o.expires_at > now() - interval '15 minutes'))
                AND (o.status = 'confirmed' OR o.expires_at > now() - interval '15 minutes')
            ), 0)) END AS remaining
       FROM ticket_types t
      WHERE t.contest_id = $1 AND t.is_active
        AND (t.sales_start_at IS NULL OR t.sales_start_at <= now())
        AND (t.sales_end_at IS NULL OR t.sales_end_at > now())
      ORDER BY t.created_at, t.name`,
    [contest.id],
  );
  res.json({ ticketTypes: rows.rows.map((row) => toCamel(row)) });
}));

ticketingRouter.post('/contests/:slug/ticket-quote', ah(async (req, res) => {
  const body = z.object({ items: itemsSchema }).parse(req.body);
  const contest = await loadTicketContest(
    req.params.slug as string,
    req.header('x-contest-password') ?? undefined,
  );
  let subtotal = 0;
  const lines = [];
  for (const item of body.items) {
    const type = (await q(
      `SELECT id, name, price_xaf FROM ticket_types
        WHERE id = $1 AND contest_id = $2 AND is_active
          AND (sales_start_at IS NULL OR sales_start_at <= now())
          AND (sales_end_at IS NULL OR sales_end_at > now())`,
      [item.ticketTypeId, contest.id],
    )).rows[0];
    if (!type) throw new HttpError(400, 'Type de billet indisponible', 'ticket_type_unavailable');
    const lineTotal = Number(type.price_xaf) * item.quantity;
    subtotal += lineTotal;
    lines.push({ ticketTypeId: type.id, name: type.name, quantity: item.quantity,
      unitPriceXaf: Number(type.price_xaf), lineTotalXaf: lineTotal });
  }
  if (!Number.isSafeInteger(subtotal) || subtotal <= 0) {
    throw new HttpError(422, 'Montant de commande invalide', 'ticket_amount_invalid');
  }
  const fee = defaultPaymentProvider().estimateFee(subtotal);
  res.json({ lines, subtotalXaf: subtotal, feeXaf: fee, totalXaf: subtotal + fee, currency: 'XAF' });
}));

ticketingRouter.post('/contests/:slug/ticket-orders', ah(async (req, res) => {
  const body = checkoutSchema.parse(req.body);
  const contest = await loadTicketContest(
    req.params.slug as string,
    req.header('x-contest-password') ?? undefined,
  );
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
    for (const item of [...body.items].sort((a, b) => a.ticketTypeId.localeCompare(b.ticketTypeId))) {
      await cx.query('SELECT reserve_ticket_inventory($1, $2)', [item.ticketTypeId, item.quantity]);
      const type = (await cx.query(
        `SELECT id, price_xaf FROM ticket_types
          WHERE id = $1 AND contest_id = $2 AND is_active
            AND (sales_start_at IS NULL OR sales_start_at <= now())
            AND (sales_end_at IS NULL OR sales_end_at > now())`,
        [item.ticketTypeId, contest.id],
      )).rows[0];
      if (!type) throw new HttpError(400, 'Type de billet indisponible', 'ticket_type_unavailable');
      ticketTypes.push(type);
      subtotal += Number(type.price_xaf) * item.quantity;
    }
    if (!Number.isSafeInteger(subtotal) || subtotal <= 0) {
      throw new HttpError(422, 'Montant de commande invalide', 'ticket_amount_invalid');
    }
    const fee = provider.estimateFee(subtotal);
    const commission = Math.floor((subtotal * 500 + 5000) / 10000);
    const order = (await cx.query(
      `INSERT INTO ticket_orders (
        contest_id, buyer_name, buyer_phone_hash, buyer_phone_masked,
        subtotal_xaf, fee_xaf, total_xaf, commission_xaf, creator_net_xaf,
        idempotency_key, expires_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
        now() + make_interval(mins => COALESCE(setting_int('order_expiry_minutes'), 15)::int))
      RETURNING id, reference, subtotal_xaf, fee_xaf, total_xaf, expires_at`,
      [contest.id, body.buyerName, hashTarget(phone), maskPhone(phone), subtotal, fee,
        subtotal + fee, commission, subtotal - commission, idem],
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
    const payment = (await cx.query(
      `INSERT INTO ticket_payments
        (order_id, provider, method, amount_xaf, fee_xaf, payer_phone_masked)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [order.id, provider.name, body.method, subtotal + fee, fee, maskPhone(phone)],
    )).rows[0];
    return { order, paymentId: payment.id as string };
  });

  let authorizationUrl: string | undefined;
  try {
    const initiated = await initiateProviderPayment(provider, {
      reference: created.order.reference,
      amountXaf: Number(created.order.total_xaf),
      method: body.method as PaymentMethod,
      phone,
      email: body.email,
      name: body.buyerName,
    });
    authorizationUrl = initiated.authorizationUrl;
    await q(
      `UPDATE ticket_payments
          SET provider_reference = $2, authorization_url = $3, status = 'pending'
        WHERE id = $1`,
      [created.paymentId, initiated.providerReference, authorizationUrl ?? null],
    );
  } catch (error) {
    console.error('[billetterie] initiation paiement refusée', error);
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
    commissionRateBps: 500,
  });
}));

ticketingRouter.get('/ticket-orders/:reference', ah(async (req, res) => {
  await q(
    \`UPDATE ticket_orders SET status = 'expired'
      WHERE reference = $1 AND status = 'pending' AND expires_at < now()\`,
    [req.params.reference],
  );
  const order = (await q(
    `SELECT o.reference, o.status, o.buyer_name, o.subtotal_xaf, o.fee_xaf,
            o.total_xaf, o.confirmed_at, o.expires_at, c.name AS contest_name, c.slug,
            EXISTS (SELECT 1 FROM ticket_payments p WHERE p.order_id = o.id AND p.needs_refund) AS needs_refund
       FROM ticket_orders o JOIN contests c ON c.id = o.contest_id
      WHERE o.reference = $1`,
    [req.params.reference],
  )).rows[0];
  if (!order) throw new HttpError(404, 'Commande de billets introuvable', 'not_found');
  const tickets = order.status === 'confirmed'
    ? (await q(
      `SELECT t.ticket_code, t.qr_token, t.status, t.checked_in_at,
              tt.name AS ticket_type
         FROM tickets t JOIN ticket_types tt ON tt.id = t.ticket_type_id
         JOIN ticket_orders o ON o.id = t.order_id
        WHERE o.reference = $1 ORDER BY t.created_at, t.ticket_code`,
      [req.params.reference],
    )).rows
    : [];
  res.json({
    order: toCamel(order),
    tickets: tickets.map((ticket) => ({
      ticketCode: ticket.ticket_code,
      qrPayload: ticket.qr_token,
      status: ticket.status,
      checkedInAt: ticket.checked_in_at,
      ticketType: ticket.ticket_type,
    })),
  });
}));

ticketingRouter.get('/ticket-orders/:reference/pdf', ah(async (req, res) => {
  const order = (await q(
    `SELECT o.reference, o.status, o.buyer_name, c.name AS contest_name
       FROM ticket_orders o JOIN contests c ON c.id = o.contest_id
      WHERE o.reference = $1`,
    [req.params.reference],
  )).rows[0];
  if (!order) throw new HttpError(404, 'Commande de billets introuvable', 'not_found');
  if (order.status !== 'confirmed') {
    throw new HttpError(409, 'Le PDF sera disponible après confirmation du paiement', 'ticket_payment_pending');
  }
  const rows = await q(
    `SELECT t.ticket_code, t.qr_token, tt.name AS ticket_type
       FROM tickets t JOIN ticket_types tt ON tt.id = t.ticket_type_id
       JOIN ticket_orders o ON o.id = t.order_id
      WHERE o.reference = $1 AND t.status IN ('valid','checked_in')
      ORDER BY t.created_at, t.ticket_code`,
    [req.params.reference],
  );
  if (rows.rows.length === 0) throw new HttpError(409, 'Aucun billet émis pour cette commande', 'tickets_missing');
  const pdf = createTicketPdf(rows.rows.map((ticket) => ({
    ticketCode: ticket.ticket_code,
    qrToken: ticket.qr_token,
    ticketType: ticket.ticket_type,
    contestName: order.contest_name,
    buyerName: order.buyer_name,
    orderReference: order.reference,
  })));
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
  const paymentProvider = getPaymentProvider(payment.provider);
  if (!paymentProvider) throw new HttpError(502, 'Prestataire de paiement indisponible', 'provider_unavailable');
  const verification = await reconcileProviderPayment(paymentProvider, payment.provider_reference);
  const order = (await q('SELECT reference, status, total_xaf FROM ticket_orders WHERE reference = $1', [req.params.reference])).rows[0];
  res.json({ verification, order: toCamel(order) });
}));
