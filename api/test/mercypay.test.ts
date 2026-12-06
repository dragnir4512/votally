import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { installFakeMercyPay } from './helpers/fake-mercypay';

/**
 * Intégration Mercy Pay (phase 5) — tests automatiques sur un double fidèle au contrat officiel.
 * Couvre : création, succès, échec, attente, vérification, webhook, webhook invalide, webhook rejoué,
 * erreur réseau / délai, double confirmation, contrôles de montant / devise / référence / environnement.
 */
const BASE = 'https://mercy-pay.test';
const KEY = 'mp_sandbox_votally_tests_0123456789';
const SECRET = 'whsec_votally_tests_0123456789';
Object.assign(process.env, {
  PAYMENT_PROVIDER: 'mercypay',
  MERCYPAY_API_KEY: KEY,
  MERCYPAY_WEBHOOK_SECRET: SECRET,
  MERCYPAY_API_BASE_URL: BASE,
  MERCYPAY_RETRY_BASE_MS: '0',
  MERCYPAY_TIMEOUT_MS: '2000',
});

const { createApp } = await import('../src/app');
const { pool, q } = await import('../src/db');
const { mercyPayProvider, verifyMercyPaySignature, mercyPayIdempotencyKey } = await import('../src/providers/mercypay');
const { PaymentProviderError } = await import('../src/providers');

const app = createApp();
const fake = installFakeMercyPay({ baseUrl: BASE, apiKey: KEY, webhookSecret: SECRET });
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;

afterAll(async () => { fake.restore(); await pool.end(); });
afterEach(() => { fake.failNext(); });

async function organizer() {
  const agent = request.agent(app);
  const email = `mp-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Mercy', acceptTerms: true });
  expect(r.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
  return agent;
}

async function paidContest() {
  const agent = await organizer();
  const r = await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'Règlement', voteType: 'paid', votePriceXaf: 100 });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const id = r.body.contest.id as string;
  const c = await agent.post(`/contests/${id}/candidates`).send([{ name: 'Alice' }, { name: 'Bella' }]);
  await agent.post(`/contests/${id}/actions/activate`).expect(200);
  return { agent, id, slug: r.body.contest.slug as string, candidateId: c.body.candidates[0].id as string };
}

async function voteOrder(slug: string, candidateId: string, quantity = 3, method = 'mtn_momo') {
  return request(app).post(`/public/contests/${slug}/orders`).send({ method, phone: phone(), choices: [{ candidateId, quantity }] });
}

const sendWebhook = (raw: string, signature?: string) => {
  const req = request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json');
  if (signature) req.set('MercyPay-Signature', signature);
  return req.send(raw);
};

const orderStatus = async (reference: string) => (await request(app).get(`/public/orders/${reference}`)).body.order.status;

describe('Mercy Pay — signature des webhooks (algorithme officiel)', () => {
  const raw = Buffer.from('{"id":"evt_1","type":"payment.succeeded","data":{}}');
  const now = 1_800_000_000;
  const sign = (t: number, body: Buffer, secret = SECRET) =>
    `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body.toString()}`).digest('hex')}`;

  it('accepte une signature valide, y compris parmi plusieurs v1 (rotation du secret)', () => {
    expect(verifyMercyPaySignature(raw, sign(now, raw), SECRET, now)).toBe(true);
    const rotated = `${sign(now, raw, 'ancien-secret')},v1=${sign(now, raw).split('v1=')[1]}`;
    expect(verifyMercyPaySignature(raw, rotated, SECRET, now)).toBe(true);
  });
  it('refuse : signature absente, mal formée, mauvais secret, corps modifié, horodatage trop ancien', () => {
    expect(verifyMercyPaySignature(raw, undefined, SECRET, now)).toBe(false);
    expect(verifyMercyPaySignature(raw, 'v1=abc', SECRET, now)).toBe(false);
    expect(verifyMercyPaySignature(raw, sign(now, raw, 'autre-secret'), SECRET, now)).toBe(false);
    expect(verifyMercyPaySignature(Buffer.from(raw.toString().replace('succeeded', 'failed')), sign(now, raw), SECRET, now)).toBe(false);
    expect(verifyMercyPaySignature(raw, sign(now - 301, raw), SECRET, now)).toBe(false);
    expect(verifyMercyPaySignature(raw, sign(now, raw), undefined, now)).toBe(false);
  });
});

describe('Mercy Pay — service de paiement', () => {
  it('crée un paiement mobile money conforme au contrat (montant entier XAF, opérateur, idempotence, métadonnées)', async () => {
    const r = await mercyPayProvider.initiate({ reference: 'VT-UNIT1', amountXaf: 1025, method: 'orange_money', phone: '+237 655 000 111', purpose: 'vote', eventId: 'evt-uuid' });
    expect(r.providerReference).toMatch(/^pay_/);
    const call = fake.calls.at(-1)!;
    expect(call).toMatchObject({ method: 'POST', path: '/api/v1/payments', idempotencyKey: mercyPayIdempotencyKey('VT-UNIT1') });
    expect(call.body).toMatchObject({ amount: 1025, currency: 'XAF', payment_method: 'mobile_money', country: 'CMR', provider: 'ORANGE_CMR', phone: '237655000111',
      metadata: { votally_reference: 'VT-UNIT1', votally_type: 'vote', votally_event_id: 'evt-uuid' } });
    // Rejouer la même commande renvoie le même paiement : aucun double débit.
    const again = await mercyPayProvider.initiate({ reference: 'VT-UNIT1', amountXaf: 1025, method: 'orange_money', phone: '237655000111', purpose: 'vote' });
    expect(again.providerReference).toBe(r.providerReference);
  });

  it('refuse les entrées invalides avant tout appel réseau', async () => {
    const before = fake.calls.length;
    await expect(mercyPayProvider.initiate({ reference: 'VT-X', amountXaf: 0, method: 'mtn_momo', phone: '237670000000' })).rejects.toThrow(/Montant/);
    await expect(mercyPayProvider.initiate({ reference: 'VT-X', amountXaf: 10.5, method: 'mtn_momo', phone: '237670000000' })).rejects.toThrow(/Montant/);
    // Carte : page hébergée (mercypay-card.test.ts) ; refusée sous 2 000 FCFA ou sans page de retour.
    await expect(mercyPayProvider.initiate({ reference: 'VT-X', amountXaf: 100, method: 'card', phone: '237670000000' })).rejects.toThrow(/au moins 2000/);
    await expect(mercyPayProvider.initiate({ reference: 'VT-X', amountXaf: 2500, method: 'card', email: 'a@b.cm' })).rejects.toThrow(/page de retour/);
    await expect(mercyPayProvider.initiate({ reference: 'VT-X', amountXaf: 100, method: 'mtn_momo', phone: '33612345678' })).rejects.toThrow(/camerounais/);
    await expect(mercyPayProvider.verify('../../account')).rejects.toThrow(/invalide/);
    expect(fake.calls.length).toBe(before);
  });

  it('vérifie le statut : attente, traitement, réussi, échoué (avec motif), expiré ; refuse remboursé / inconnu', async () => {
    const { providerReference: id } = await mercyPayProvider.initiate({ reference: 'VT-UNIT2', amountXaf: 500, method: 'mtn_momo', phone: '237670000000' });
    expect((await mercyPayProvider.verify(id)).status).toBe('pending');
    fake.settle(id, 'processing');
    expect((await mercyPayProvider.verify(id)).status).toBe('pending');
    fake.settle(id, 'succeeded');
    expect(await mercyPayProvider.verify(id)).toMatchObject({ status: 'succeeded', amountXaf: 500, currency: 'XAF', merchantReference: 'VT-UNIT2' });
    fake.settle(id, 'failed');
    expect(await mercyPayProvider.verify(id)).toMatchObject({ status: 'failed', failureReason: 'Solde insuffisant', failureCode: 'insufficient_balance' });
    fake.settle(id, 'expired');
    expect((await mercyPayProvider.verify(id)).status).toBe('expired');
    fake.settle(id, 'refunded');
    await expect(mercyPayProvider.verify(id)).rejects.toThrow(/revue manuelle/);
    fake.settle(id, 'succeeded', { status: 'mystere' });
    await expect(mercyPayProvider.verify(id)).rejects.toThrow(/statut inconnu/);
  });

  it('frais à la charge du client : le montant comparé est le prix demandé (net_amount)', async () => {
    const { providerReference: id } = await mercyPayProvider.initiate({ reference: 'VT-UNIT3', amountXaf: 1000, method: 'mtn_momo', phone: '237670000000' });
    fake.settle(id, 'succeeded', { fee_paid_by: 'customer', amount: 1050, net_amount: 1000 });
    expect((await mercyPayProvider.verify(id)).amountXaf).toBe(1000);
  });

  it('refuse un paiement de l’autre environnement (live vu avec une clé sandbox)', async () => {
    const { providerReference: id } = await mercyPayProvider.initiate({ reference: 'VT-UNIT4', amountXaf: 1000, method: 'mtn_momo', phone: '237670000000' });
    fake.settle(id, 'succeeded', { livemode: true });
    await expect(mercyPayProvider.verify(id)).rejects.toThrow(/environnement/);
  });

  it('erreurs réseau, délai, 429 et 5xx : nouvelles tentatives avec la même clé, puis erreur « incertaine »', async () => {
    fake.failNext('network', 500);
    const ok = await mercyPayProvider.initiate({ reference: 'VT-UNIT5', amountXaf: 300, method: 'mtn_momo', phone: '237670000000' });
    expect(ok.providerReference).toMatch(/^pay_/);
    const keys = fake.calls.slice(-3).map((c) => c.idempotencyKey);
    expect(new Set(keys)).toEqual(new Set([mercyPayIdempotencyKey('VT-UNIT5')]));

    fake.failNext('timeout', 'network', 429);
    const err = await mercyPayProvider.initiate({ reference: 'VT-UNIT6', amountXaf: 300, method: 'mtn_momo', phone: '237670000000' }).catch((e) => e);
    expect(err).toBeInstanceOf(PaymentProviderError);
    expect(err.ambiguous).toBe(true);

    // 409 idempotency_key_in_use (doc officielle « Idempotence ») : on patiente et on renvoie, même clé.
    fake.failNext('in_use');
    const inUse = await mercyPayProvider.initiate({ reference: 'VT-UNIT8', amountXaf: 300, method: 'mtn_momo', phone: '237670000000' });
    expect(inUse.providerReference).toMatch(/^pay_/);

    fake.failNext(422);
    const refused = await mercyPayProvider.initiate({ reference: 'VT-UNIT7', amountXaf: 300, method: 'mtn_momo', phone: '237670000000' }).catch((e) => e);
    expect(refused.ambiguous).toBe(false);
    expect(refused.message).toMatch(/422 validation_failed/);
  });
});

describe('Mercy Pay — votes de bout en bout', () => {
  it('commande → paiement en attente → webhook réussi → votes confirmés, comptabilité VT et commission 8 %', async () => {
    const c = await paidContest();
    const order = await voteOrder(c.slug, c.candidateId, 3);
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    expect(order.body).toMatchObject({ status: 'pending', subtotalXaf: 300, authorizationUrl: null });
    const reference = order.body.reference as string;
    expect(reference).toMatch(/^VT-/);

    const payment = fake.byReference(reference);
    expect(payment).toMatchObject({ amount: order.body.totalXaf, currency: 'XAF', metadata: { votally_type: 'vote', votally_event_id: c.id } });
    const row = (await q('SELECT p.provider, p.provider_reference, p.status FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1', [reference])).rows[0];
    expect(row).toEqual({ provider: 'mercypay', provider_reference: payment.id, status: 'pending' });

    // La redirection / le retour navigateur ne confirme rien : seul le serveur, après vérification.
    expect(await orderStatus(reference)).toBe('pending');

    // Un webhook qui prétend « réussi » alors que Mercy Pay dit encore « en attente » ne confirme rien.
    const lying = fake.webhook('payment.succeeded', { ...payment, status: 'succeeded' });
    expect((await sendWebhook(lying.raw, lying.signature)).body.outcome).toBe('pending');
    expect(await orderStatus(reference)).toBe('pending');

    fake.settle(payment.id, 'succeeded');
    const hook = fake.webhook('payment.succeeded', payment);
    const res = await sendWebhook(hook.raw, hook.signature);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.outcome).toBe('confirmed');
    expect(await orderStatus(reference)).toBe('confirmed');

    const votes = await q('SELECT sum(v.quantity)::int AS n FROM votes v JOIN vote_orders o ON o.id = v.order_id WHERE o.reference = $1', [reference]);
    expect(votes.rows[0].n).toBe(3);
    const ledger = await q(
      `SELECT a.code FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id JOIN ledger_transactions t ON t.id = e.transaction_id
        JOIN payments p ON p.id = t.payment_id JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1`, [reference]);
    expect(ledger.rows.map((r: any) => r.code)).toEqual(expect.arrayContaining(['CLEARING:mercypay', 'REVENUE:COMMISSION']));

    // Webhook reçu plusieurs fois (même evt_) : traité une seule fois.
    const replay = await sendWebhook(hook.raw, hook.signature);
    expect(replay.body).toMatchObject({ received: true, duplicate: true });
    // Autre événement pour le même paiement, et vérification manuelle : double confirmation impossible.
    const second = fake.webhook('payment.succeeded', payment);
    expect((await sendWebhook(second.raw, second.signature)).body.outcome).toBe('already_confirmed');
    const manual = await request(app).post(`/public/orders/${reference}/verify`).send({});
    expect(manual.status).toBe(200);
    const again = await q('SELECT sum(v.quantity)::int AS n, count(*)::int AS rows FROM votes v JOIN vote_orders o ON o.id = v.order_id WHERE o.reference = $1', [reference]);
    expect(again.rows[0].n).toBe(3);
  });

  it('paiement échoué : commande non confirmée, motif de l’opérateur conservé', async () => {
    const c = await paidContest();
    const order = await voteOrder(c.slug, c.candidateId, 1, 'orange_money');
    const payment = fake.byReference(order.body.reference);
    expect(payment.mobile_money_provider).toBe('ORANGE_CMR');
    fake.settle(payment.id, 'failed');
    const hook = fake.webhook('payment.failed', payment);
    expect((await sendWebhook(hook.raw, hook.signature)).body.outcome).toBe('failed');
    const row = (await q('SELECT p.status, p.failure_reason FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1', [order.body.reference])).rows[0];
    expect(row).toEqual({ status: 'failed', failure_reason: 'Agrégateur : Solde insuffisant' });
    expect(await orderStatus(order.body.reference)).not.toBe('confirmed');
    // Un succès annoncé ensuite ne ressuscite pas un paiement clos en échec.
    fake.settle(payment.id, 'succeeded');
    const late = fake.webhook('payment.succeeded', payment);
    // Refus (non-2xx : Mercy Pay renverra l'événement) et erreur gardée sur l'événement pour revue humaine.
    expect((await sendWebhook(late.raw, late.signature)).status).toBeGreaterThanOrEqual(400);
    const evt = (await q(`SELECT processed_at, processing_error FROM webhook_events WHERE provider = 'mercypay' AND event_id = $1`, [JSON.parse(late.raw).id])).rows[0];
    expect(evt.processed_at).toBeNull();
    expect(evt.processing_error).toMatch(/confirmation impossible/);
    expect(await orderStatus(order.body.reference)).not.toBe('confirmed');
  });

  it('montant incohérent chez Mercy Pay : jamais de confirmation, erreur journalisée sur l’événement', async () => {
    const c = await paidContest();
    const order = await voteOrder(c.slug, c.candidateId, 2);
    const payment = fake.byReference(order.body.reference);
    fake.settle(payment.id, 'succeeded', { amount: 1 });
    const hook = fake.webhook('payment.succeeded', payment);
    expect((await sendWebhook(hook.raw, hook.signature)).status).toBe(500);
    expect(await orderStatus(order.body.reference)).toBe('pending');
    const evt = (await q(`SELECT processed_at, processing_error FROM webhook_events WHERE provider = 'mercypay' AND event_id = $1`, [JSON.parse(hook.raw).id])).rows[0];
    expect(evt.processed_at).toBeNull();
    expect(evt.processing_error).toMatch(/Montant/);
  });

  it('devise ou référence incohérente : refus', async () => {
    const c = await paidContest();
    const a = await voteOrder(c.slug, c.candidateId, 1);
    const pa = fake.byReference(a.body.reference);
    fake.settle(pa.id, 'succeeded', { currency: 'XOF' });
    const h1 = fake.webhook('payment.succeeded', pa);
    expect((await sendWebhook(h1.raw, h1.signature)).status).toBe(500);
    const b = await voteOrder(c.slug, c.candidateId, 1);
    const pb = fake.byReference(b.body.reference);
    fake.settle(pb.id, 'succeeded', { metadata: { votally_reference: a.body.reference } });
    const h2 = fake.webhook('payment.succeeded', pb);
    expect((await sendWebhook(h2.raw, h2.signature)).status).toBe(500);
    expect(await orderStatus(a.body.reference)).toBe('pending');
    expect(await orderStatus(b.body.reference)).toBe('pending');
  });

  it('webhooks invalides : signature fausse, absente, trop ancienne, JSON ou format invalide', async () => {
    const c = await paidContest();
    const order = await voteOrder(c.slug, c.candidateId, 1);
    const payment = fake.byReference(order.body.reference);
    fake.settle(payment.id, 'succeeded');
    const forged = fake.webhook('payment.succeeded', payment, { secret: 'secret-de-l-attaquant' });
    expect((await sendWebhook(forged.raw, forged.signature)).status).toBe(401);
    expect((await sendWebhook(forged.raw)).status).toBe(401);
    const old = fake.webhook('payment.succeeded', payment, { timestamp: Math.floor(Date.now() / 1000) - 3600 });
    expect((await sendWebhook(old.raw, old.signature)).status).toBe(401);
    const t = Math.floor(Date.now() / 1000);
    const signRaw = (raw: string) => `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex')}`;
    expect((await sendWebhook('pas du json', signRaw('pas du json'))).status).toBe(400);
    const noId = JSON.stringify({ type: 'payment.succeeded', data: payment });
    expect((await sendWebhook(noId, signRaw(noId))).status).toBe(400);
    expect(await orderStatus(order.body.reference)).toBe('pending');
  });

  it('événement authentique sans effet (type non suivi, retrait inconnu) : journalisé, ignoré', async () => {
    const other = fake.webhook('checkout.session.completed', { id: 'cs_123', object: 'checkout_session' });
    expect((await sendWebhook(other.raw, other.signature)).body).toMatchObject({ received: true, ignored: true, type: 'checkout.session.completed' });
    const hook = fake.webhook('payout.paid', { id: 'po_123', object: 'payout' });
    const res = await sendWebhook(hook.raw, hook.signature);
    expect(res.body).toMatchObject({ received: true, ignored: true, reason: 'unknown_payout' });
  });

  it('création au résultat incertain (délais dépassés) : pas d’échec prononcé, rattachement par le webhook', async () => {
    const c = await paidContest();
    fake.failNext('timeout', 'timeout', 'timeout');
    const order = await request(app).post(`/public/contests/${c.slug}/orders`).set('Idempotency-Key', 'idem-' + rnd())
      .send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: c.candidateId, quantity: 2 }] });
    expect(order.status).toBe(504);
    expect(order.body.error.code).toBe('provider_timeout');
    const row = (await q(`SELECT p.status, p.provider_reference, o.reference FROM payments p JOIN vote_orders o ON o.id = p.order_id
                          WHERE o.contest_id = $1 ORDER BY p.initiated_at DESC LIMIT 1`, [c.id])).rows[0];
    expect(row).toMatchObject({ status: 'initiated', provider_reference: null });

    // Mercy Pay avait en fait reçu la demande ; le client a payé ; le webhook arrive.
    const created = await mercyPayProvider.initiate({ reference: row.reference, amountXaf: 200 + Math.ceil(200 * 250 / 10000), method: 'mtn_momo', phone: '237670000000' });
    fake.settle(created.providerReference, 'succeeded');
    const hook = fake.webhook('payment.succeeded', fake.payments.get(created.providerReference));
    const res = await sendWebhook(hook.raw, hook.signature);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.outcome).toBe('confirmed');
    expect(await orderStatus(row.reference)).toBe('confirmed');
  });

  it('refus net de Mercy Pay à la création : paiement clos en échec, message clair', async () => {
    const c = await paidContest();
    fake.failNext(422);
    const order = await voteOrder(c.slug, c.candidateId, 1);
    expect(order.status).toBe(502);
    expect(order.body.error.code).toBe('provider_unavailable');
  });
});

describe('Mercy Pay — billetterie de bout en bout', () => {
  it('achat de billet → webhook → billets émis, comptabilité TK et commission 5 %, sans doublon', async () => {
    const c = await paidContest();
    const type = await c.agent.post(`/contests/${c.id}/ticket-types`).send({ name: 'Standard', priceXaf: 2000 });
    expect(type.status, JSON.stringify(type.body)).toBe(201);
    await c.agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: true }).expect(200);
    const buy = await request(app).post(`/public/contests/${c.slug}/ticket-orders`).send({
      buyerName: 'Awa Acheteuse', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: type.body.ticketType.id, quantity: 2 }],
    });
    expect(buy.status, JSON.stringify(buy.body)).toBe(201);
    const reference = buy.body.reference as string;
    expect(reference).toMatch(/^TK-/);
    const payment = fake.byReference(reference);
    expect(payment).toMatchObject({ amount: buy.body.totalXaf, metadata: { votally_type: 'ticket', votally_event_id: c.id }, payer: { name: 'Awa Acheteuse' } });

    const pending = await request(app).post(`/public/ticket-orders/${reference}/verify`).send({});
    expect(pending.body.order.status).toBe('pending');

    fake.settle(payment.id, 'succeeded');
    const hook = fake.webhook('payment.succeeded', payment);
    expect((await sendWebhook(hook.raw, hook.signature)).body.outcome).toBe('confirmed');
    expect((await sendWebhook(hook.raw, hook.signature)).body.duplicate).toBe(true);
    const manual = await request(app).post(`/public/ticket-orders/${reference}/verify`).send({});
    expect(manual.body.verification.outcome).toBe('already_confirmed');

    const tickets = await q('SELECT count(*)::int AS n FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE o.reference = $1', [reference]);
    expect(tickets.rows[0].n).toBe(2);
    const order = (await q('SELECT commission_xaf, subtotal_xaf FROM ticket_orders WHERE reference = $1', [reference])).rows[0];
    expect(Number(order.commission_xaf)).toBe(200);   // 5 % de 4 000
  });
});

describe('Migration — historique Notch Pay conservé', () => {
  it('les anciens webhooks Notch Pay ne modifient plus rien ; les anciennes transactions restent intactes', async () => {
    const c = await paidContest();
    const order = await voteOrder(c.slug, c.candidateId, 1);
    // Transaction historique simulée : même structure qu'une ancienne ligne Notch Pay.
    const legacy = (await q(
      `INSERT INTO payments (order_id, provider, method, amount_xaf, fee_xaf, status, provider_reference)
       SELECT o.id, 'notchpay', 'mtn_momo', o.total_xaf, o.fee_xaf, 'pending', 'trx.legacy.' || $2
         FROM vote_orders o WHERE o.reference = $1 RETURNING id`, [order.body.reference, rnd()])).rows[0];
    const res = await request(app).post('/webhooks/payments/notchpay').set('content-type', 'application/json')
      .set('x-notch-signature', 'x').send(JSON.stringify({ id: 'evt', event: 'payment.complete', data: {} }));
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe('provider_retired');
    const after = (await q('SELECT provider, status FROM payments WHERE id = $1', [legacy.id])).rows[0];
    expect(after).toEqual({ provider: 'notchpay', status: 'pending' });
  });
});

describe('Mercy Pay — rapprochement des transactions en attente', () => {
  it('webhook perdu : le rapprochement confirme le payé, laisse l’attente, clôt l’échec ; n’appelle jamais l’ancien prestataire', async () => {
    const { reconcilePendingPayments } = await import('../src/payments/reconcile');
    const c = await paidContest();
    const paid = await voteOrder(c.slug, c.candidateId, 1);
    const waiting = await voteOrder(c.slug, c.candidateId, 1);
    const refused = await voteOrder(c.slug, c.candidateId, 1);
    fake.settle(fake.byReference(paid.body.reference).id, 'succeeded');
    fake.settle(fake.byReference(refused.body.reference).id, 'failed');
    const before = fake.calls.length;

    const run = await reconcilePendingPayments({ olderThanSeconds: 0, limit: 1000 });
    expect(run.checked).toBeGreaterThanOrEqual(3);
    // Lecture seule : paiements mobile money (pay_…) et sessions carte (cs_…) encore en attente.
    expect(fake.calls.slice(before).every((x) => x.method === 'GET' && /^\/api\/v1\/(payments\/pay_|checkout_sessions\/cs_)/.test(x.path))).toBe(true);
    expect(await orderStatus(paid.body.reference)).toBe('confirmed');
    expect(await orderStatus(waiting.body.reference)).toBe('pending');
    const r = (await q('SELECT p.status FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1', [refused.body.reference])).rows[0];
    expect(r.status).toBe('failed');

    // Relancer le rapprochement ne reconfirme rien.
    await reconcilePendingPayments({ olderThanSeconds: 0, limit: 1000 });
    const votes = await q('SELECT sum(v.quantity)::int AS n FROM votes v JOIN vote_orders o ON o.id = v.order_id WHERE o.reference = $1', [paid.body.reference]);
    expect(votes.rows[0].n).toBe(1);
  });
});
