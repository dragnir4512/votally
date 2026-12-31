import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { installFakeMercyPay } from './helpers/fake-mercypay';

/**
 * Carte bancaire Mercy Pay : page de paiement hébergée (checkout_sessions), sur un double fidèle au contrat officiel.
 * Couvre : création de la session (carte seule, pages de retour, métadonnées), minimum de 5 000 FCFA, e-mail requis,
 * confirmation par webhook payment.* et checkout_session.completed, carte refusée puis réessayée, session expirée,
 * billetterie, contrôles d'environnement et de domaine.
 */
const BASE = 'https://mercy-pay.test';
const KEY = 'mp_sandbox_votally_card_tests_0123456789';
const SECRET = 'whsec_votally_card_tests_0123456789';
Object.assign(process.env, {
  PAYMENT_PROVIDER: 'mercypay',
  MERCYPAY_API_KEY: KEY,
  MERCYPAY_WEBHOOK_SECRET: SECRET,
  MERCYPAY_API_BASE_URL: BASE,
  MERCYPAY_RETRY_BASE_MS: '0',
  MERCYPAY_TIMEOUT_MS: '2000',
  CORS_ORIGINS: 'http://localhost:3001',
});

const { createApp } = await import('../src/app');
const { pool, q } = await import('../src/db');
const { mercyPayProvider, readMercyCheckoutSession } = await import('../src/providers/mercypay');
const { PaymentProviderError } = await import('../src/providers');

const app = createApp();
const fake = installFakeMercyPay({ baseUrl: BASE, apiKey: KEY, webhookSecret: SECRET });
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;

afterAll(async () => { fake.restore(); await pool.end(); });
afterEach(() => { fake.failNext(); });

async function paidContest() {
  const agent = request.agent(app);
  const email = `card-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Carte', acceptTerms: true });
  expect(r.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
  const c = await agent.post('/contests').send({ name: `Gala carte ${rnd()}`, rules: 'Règlement', voteType: 'paid', votePriceXaf: 100 });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const id = c.body.contest.id as string;
  const cand = await agent.post(`/contests/${id}/candidates`).send([{ name: 'Alice' }, { name: 'Bella' }]);
  await agent.post(`/contests/${id}/actions/activate`).expect(200);
  return { agent, id, slug: c.body.contest.slug as string, candidateId: cand.body.candidates[0].id as string };
}

const cardOrder = (slug: string, candidateId: string, quantity = 60, extra: Record<string, unknown> = {}) =>
  request(app).post(`/public/contests/${slug}/orders`)
    .send({ method: 'card', phone: phone(), email: 'votant@example.com', choices: [{ candidateId, quantity }], ...extra });

const sendWebhook = (raw: string, signature: string) =>
  request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json').set('MercyPay-Signature', signature).send(raw);

const orderStatus = async (reference: string) => (await request(app).get(`/public/orders/${reference}`)).body.order.status;

describe('Mercy Pay — carte bancaire (page hébergée)', () => {
  it('crée une session carte seule, avec pages de retour VOTALLY et métadonnées ; la commande reste ouverte 30 min', async () => {
    const c = await paidContest();
    const r = await cardOrder(c.slug, c.candidateId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const reference = r.body.reference as string;
    const session = fake.sessionByReference(reference);
    expect(session).toBeTruthy();
    expect(r.body.authorizationUrl).toBe(session.checkout_url);

    const call = fake.calls.find((x) => x.method === 'POST' && x.path === '/api/v1/checkout_sessions' && x.body?.metadata?.votally_reference === reference)!;
    expect(call.body).toMatchObject({
      amount: r.body.totalXaf, currency: 'XAF', payment_method_types: ['card'], preferred_payment_method: 'card',
      payer_email: 'votant@example.com', metadata: { votally_reference: reference, votally_type: 'vote', votally_event_id: c.id },
      success_url: `http://localhost:3001/paiement/retour?order=${reference}`,
      cancel_url: `http://localhost:3001/paiement/retour?order=${reference}&annule=1`,
    });
    expect(call.body.payer_phone).toMatch(/^\+2376\d{8}$/);
    expect(call.idempotencyKey).toBe(`votally-${reference}`);

    const row = (await q(
      `SELECT p.method, p.provider_reference, p.authorization_url, o.expires_at - o.created_at AS ttl
         FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1`, [reference])).rows[0];
    expect(row).toMatchObject({ method: 'card', provider_reference: session.id, authorization_url: session.checkout_url });
    expect(row.ttl.minutes ?? 0).toBeGreaterThanOrEqual(30);
  });

  it('refuse la carte sous 5 000 FCFA sans appeler Mercy Pay ni garder de commande ; accepte la carte sans e-mail', async () => {
    const c = await paidContest();
    const before = fake.calls.length;
    const small = await cardOrder(c.slug, c.candidateId, 45);
    expect(small.status).toBe(422);
    expect(small.body.error.code).toBe('card_minimum_amount');
    expect(fake.calls.length).toBe(before);
    const orders = await q('SELECT count(*)::int AS n FROM vote_orders WHERE contest_id = $1', [c.id]);
    expect(orders.rows[0].n).toBe(0);
    // Sans e-mail : la session de paiement est créée normalement, sans payer_email.
    const noEmail = await cardOrder(c.slug, c.candidateId, 60, { email: undefined });
    expect(noEmail.status, JSON.stringify(noEmail.body)).toBe(201);
    expect(noEmail.body.authorizationUrl).toBeTruthy();
    const sent = fake.calls.at(-1)!;
    expect(JSON.stringify(sent)).not.toContain('payer_email');
  });

  it('mobile money au-dessus de 400 000 FCFA : refusé avec un message clair, sans appeler Mercy Pay', async () => {
    const c = await paidContest();
    const before = fake.calls.length;
    const big = await request(app).post(`/public/contests/${c.slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: c.candidateId, quantity: 4000 }] });
    expect(big.status).toBe(422);
    expect(big.body.error.code).toBe('mobile_money_maximum_amount');
    expect(fake.calls.length).toBe(before);
  });

  it('webhook payment.succeeded d’un paiement de session (sans métadonnées) : votes confirmés une seule fois', async () => {
    const c = await paidContest();
    const r = await cardOrder(c.slug, c.candidateId);
    const reference = r.body.reference as string;
    const session = fake.sessionByReference(reference);
    expect(await orderStatus(reference)).toBe('pending');

    const payment = fake.payCheckout(session.id, 'succeeded');
    const { raw, signature } = fake.webhook('payment.succeeded', payment);
    const first = await sendWebhook(raw, signature);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(await orderStatus(reference)).toBe('confirmed');
    const again = await sendWebhook(raw, signature);
    expect(again.status).toBe(200);
    const votes = await q(`SELECT COALESCE(sum(v.quantity), 0)::int AS n FROM votes v JOIN vote_orders o ON o.id = v.order_id WHERE o.reference = $1`, [reference]);
    expect(votes.rows[0].n).toBe(60);
  });

  it('webhook checkout_session.completed : relu chez Mercy Pay puis confirmé', async () => {
    const c = await paidContest();
    const r = await cardOrder(c.slug, c.candidateId);
    const session = fake.sessionByReference(r.body.reference);
    fake.payCheckout(session.id, 'succeeded');
    const { raw, signature } = fake.webhook('checkout_session.completed', { ...session, payment: null });
    expect((await sendWebhook(raw, signature)).status).toBe(200);
    expect(await orderStatus(r.body.reference)).toBe('confirmed');
  });

  it('carte refusée : la commande reste en attente (nouvel essai possible) ; session expirée : commande close', async () => {
    const c = await paidContest();
    const r = await cardOrder(c.slug, c.candidateId);
    const reference = r.body.reference as string;
    const session = fake.sessionByReference(reference);

    const declined = fake.payCheckout(session.id, 'failed');
    const w = fake.webhook('payment.failed', declined);
    expect((await sendWebhook(w.raw, w.signature)).status).toBe(200);
    expect(await orderStatus(reference)).toBe('pending');

    fake.expireCheckout(session.id);
    const verify = await request(app).post(`/public/orders/${reference}/verify`).send({});
    expect(verify.status, JSON.stringify(verify.body)).toBe(200);
    expect(['failed', 'expired']).toContain(await orderStatus(reference));
  });

  it('billet payé par carte : session « ticket », billets émis après vérification', async () => {
    const c = await paidContest();
    const type = await c.agent.post(`/contests/${c.id}/ticket-types`).send({ name: 'Standard', priceXaf: 5000 });
    expect(type.status, JSON.stringify(type.body)).toBe(201);
    await c.agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: true }).expect(200);
    const buy = await request(app).post(`/public/contests/${c.slug}/ticket-orders`).send({
      buyerName: 'Awa Carte', phone: phone(), email: 'awa@example.com', method: 'card',
      items: [{ ticketTypeId: type.body.ticketType.id, quantity: 1 }],
    });
    expect(buy.status, JSON.stringify(buy.body)).toBe(201);
    const reference = buy.body.reference as string;
    const session = fake.sessionByReference(reference);
    expect(session.metadata).toMatchObject({ votally_type: 'ticket', votally_event_id: c.id });
    expect(session.payer_name).toBe('Awa Carte');
    expect(buy.body.authorizationUrl).toBe(session.checkout_url);

    fake.payCheckout(session.id, 'succeeded');
    await request(app).post(`/public/ticket-orders/${reference}/verify`).send({}).expect(200);
    const tickets = await q('SELECT count(*)::int AS n FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE o.reference = $1', [reference]);
    expect(tickets.rows[0].n).toBe(1);
  });

  it('billet par carte sans e-mail : accepté (l’e-mail est facultatif)', async () => {
    const c = await paidContest();
    const type = await c.agent.post(`/contests/${c.id}/ticket-types`).send({ name: 'Standard', priceXaf: 6000 });
    await c.agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: true }).expect(200);
    const buy = await request(app).post(`/public/contests/${c.slug}/ticket-orders`).send({
      buyerName: 'Sans Mail', phone: phone(), method: 'card', items: [{ ticketTypeId: type.body.ticketType.id, quantity: 1 }],
    });
    expect(buy.status, JSON.stringify(buy.body)).toBe(201);
    expect(buy.body.authorizationUrl).toBeTruthy();
  });

  it('lecture de session : refuse l’autre environnement, un paiement d’une autre session et une page hors domaine', async () => {
    const base = { id: 'cs_abc123', object: 'checkout_session', livemode: false, status: 'created', amount: 2100, currency: 'XAF', metadata: { votally_reference: 'VT-ABC' }, payment: null };
    expect(readMercyCheckoutSession(base)).toMatchObject({ status: 'pending', merchantReference: 'VT-ABC' });
    expect(() => readMercyCheckoutSession({ ...base, livemode: true })).toThrow(PaymentProviderError);
    const foreign = { id: 'pay_x1', object: 'payment', livemode: false, checkout_session: 'cs_other', status: 'succeeded', amount: 2100, currency: 'XAF' };
    expect(() => readMercyCheckoutSession({ ...base, status: 'completed', payment: foreign })).toThrow(PaymentProviderError);
    expect(readMercyCheckoutSession({ ...base, status: 'expired' })).toMatchObject({ status: 'expired' });

    fake.failNext();
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ data: { ...base, id: 'cs_evil1', metadata: { votally_reference: 'VT-EVIL' }, amount: 5500, checkout_url: 'https://pirate.example/pay' } }), { status: 201, headers: { 'content-type': 'application/json' } })) as typeof fetch;
    try {
      await expect(mercyPayProvider.initiate({ reference: 'VT-EVIL', amountXaf: 5500, method: 'card', email: 'a@b.cm', returnUrl: 'http://localhost:3001/paiement/retour?order=VT-EVIL' }))
        .rejects.toThrow(/domaine/);
    } finally { globalThis.fetch = realFetch; }
  });
});
