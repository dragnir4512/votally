import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const PASSWORD = 'Motdepasse1';

async function creator() {
  const agent = request.agent(app);
  const email = `ticket-${rnd()}@test.cm`;
  const registered = await agent.post('/auth/register').send({
    email, password: PASSWORD, fullName: 'Organisateur Billetterie', acceptTerms: true,
  });
  expect(registered.status).toBe(201);
  const verified = await agent.post('/auth/verify').send({ email, code: registered.body.devCode });
  expect(verified.status).toBe(200);
  return agent;
}

async function activeContest(agent: request.Agent) {
  const created = await agent.post('/contests').send({
    name: `Événement ${rnd()}`, rules: 'Règlement', voteType: 'free', votePriceXaf: 0,
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const contestId = created.body.contest.id as string;
  const slug = created.body.contest.slug as string;
  const candidates = await agent.post(`/contests/${contestId}/candidates`)
    .send([{ name: 'Candidat A' }, { name: 'Candidat B' }]);
  expect(candidates.status).toBe(201);
  await agent.post(`/contests/${contestId}/actions/activate`).expect(200);
  return { contestId, slug };
}

// Phase 4 : la billetterie est désactivée par défaut ; l'organisateur l'active après avoir créé une offre.
async function enableTicketing(agent: request.Agent, contestId: string) {
  const r = await agent.patch(`/contests/${contestId}/ticketing`).send({ enabled: true });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}

afterAll(async () => { await pool.end(); });

describe('Billetterie — ventes et contrôle d’accès', () => {
  it('vend des billets, applique 5 %, émet des jetons QR et bloque le double check-in', async () => {
    const agent = await creator();
    const contest = await activeContest(agent);
    const type = await agent.post(`/contests/${contest.contestId}/ticket-types`).send({
      name: 'Entrée standard', priceXaf: 5000, capacity: 3,
    });
    expect(type.status, JSON.stringify(type.body)).toBe(201);
    await enableTicketing(agent, contest.contestId);

    const quote = await request(app).post(`/public/contests/${contest.slug}/ticket-quote`)
      .send({ items: [{ ticketTypeId: type.body.ticketType.id, quantity: 2 }] });
    expect(quote.status, JSON.stringify(quote.body)).toBe(200);
    expect(quote.body.subtotalXaf).toBe(10000);
    expect(quote.body.totalXaf).toBe(quote.body.subtotalXaf + quote.body.feeXaf);

    const order = await request(app).post(`/public/contests/${contest.slug}/ticket-orders`)
      .set('idempotency-key', `idem-${rnd()}`)
      .send({
        buyerName: 'Acheteur Test', phone: '677000333', method: 'mtn_momo',
        items: [{ ticketTypeId: type.body.ticketType.id, quantity: 2 }],
      });
    expect(order.status, JSON.stringify(order.body)).toBe(201);

    const simulated = await request(app).post(`/dev/mock-pay/ticket-orders/${order.body.reference}`).send({});
    expect(simulated.status, JSON.stringify(simulated.body)).toBe(200);
    expect(simulated.body.outcome).toBe('confirmed');

    const receipt = await request(app).get(`/public/ticket-orders/${order.body.reference}`);
    expect(receipt.status).toBe(200);
    expect(receipt.body.order.status).toBe('confirmed');
    expect(receipt.body.tickets).toHaveLength(2);
    expect(receipt.body.tickets[0].qrPayload).toMatch(/^[a-f0-9]{64}$/);

    const pdf = await request(app).get(`/public/ticket-orders/${order.body.reference}/pdf`);
    expect(pdf.status, JSON.stringify(pdf.body)).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(Buffer.isBuffer(pdf.body)).toBe(true);
    expect(pdf.body.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    expect(pdf.body.toString('ascii')).toContain(receipt.body.tickets[0].ticketCode);

    const sales = await agent.get(`/contests/${contest.contestId}/ticket-orders`);
    expect(sales.status).toBe(200);
    expect(sales.body.orders[0].commissionXaf).toBe(500);
    expect(sales.body.orders[0].creatorNetXaf).toBe(9500);

    const checkIn = await agent.post(`/contests/${contest.contestId}/tickets/check-in`)
      .send({ qrToken: receipt.body.tickets[0].qrPayload });
    expect(checkIn.status, JSON.stringify(checkIn.body)).toBe(200);
    expect(checkIn.body.checkIn.status).toBe('checked_in');

    const replay = await agent.post(`/contests/${contest.contestId}/tickets/check-in`)
      .send({ qrToken: receipt.body.tickets[0].qrPayload });
    expect(replay.status).toBe(409);
    expect(replay.body.error.code).toBe('ticket_already_checked_in');
  });

  it('ne délivre pas de billet après expiration longue et comptabilise le remboursement dû', async () => {
    const agent = await creator();
    const contest = await activeContest(agent);
    const type = await agent.post(`/contests/${contest.contestId}/ticket-types`).send({
      name: 'Capacité unitaire', priceXaf: 3000, capacity: 1,
    });
    expect(type.status).toBe(201);
    await enableTicketing(agent, contest.contestId);

    const first = await request(app).post(`/public/contests/${contest.slug}/ticket-orders`)
      .send({
        buyerName: 'Premier Acheteur', phone: '677000555', method: 'mtn_momo',
        items: [{ ticketTypeId: type.body.ticketType.id, quantity: 1 }],
      });
    expect(first.status).toBe(201);
    await q(`UPDATE ticket_orders SET expires_at = now() - interval '30 minutes' WHERE reference = $1`, [first.body.reference]);

    // La nouvelle vente libère le stock de la commande expirée depuis plus de 15 minutes.
    const second = await request(app).post(`/public/contests/${contest.slug}/ticket-orders`)
      .send({
        buyerName: 'Second Acheteur', phone: '677000556', method: 'orange_money',
        items: [{ ticketTypeId: type.body.ticketType.id, quantity: 1 }],
      });
    expect(second.status, JSON.stringify(second.body)).toBe(201);

    const latePayment = await request(app)
      .post(`/dev/mock-pay/ticket-orders/${first.body.reference}`).send({});
    expect(latePayment.status, JSON.stringify(latePayment.body)).toBe(200);
    expect(latePayment.body.outcome).toBe('needs_refund');

    const result = (await q(
      `SELECT p.status, p.needs_refund, o.status AS order_status,
              (SELECT count(*) FROM tickets t WHERE t.order_id = o.id)::int AS ticket_count
         FROM ticket_payments p JOIN ticket_orders o ON o.id = p.order_id
        WHERE o.reference = $1`,
      [first.body.reference],
    )).rows[0];
    expect(result.status).toBe('succeeded');
    expect(result.needs_refund).toBe(true);
    expect(result.order_status).toBe('expired');
    expect(result.ticket_count).toBe(0);
    const buyerReceipt = await request(app).get(`/public/ticket-orders/${first.body.reference}`);
    expect(buyerReceipt.body.order.needsRefund).toBe(true);

    const repeated = await request(app)
      .post(`/dev/mock-pay/ticket-orders/${first.body.reference}`).send({});
    expect(repeated.body.outcome).toBe('needs_refund');
    const ledger = (await q('SELECT imbalance_xaf FROM ledger_integrity')).rows[0];
    expect(Number(ledger.imbalance_xaf)).toBe(0);
    const sales = await agent.get(`/contests/${contest.contestId}/ticket-orders`);
    const lateOrder = sales.body.orders.find((item: { reference: string }) => item.reference === first.body.reference);
    expect(lateOrder.needsRefund).toBe(true);
  });

  it('refuse une commande qui dépasse le stock disponible', async () => {
    const agent = await creator();
    const contest = await activeContest(agent);
    const type = await agent.post(`/contests/${contest.contestId}/ticket-types`).send({
      name: 'Places limitées', priceXaf: 1500, capacity: 2,
    });
    expect(type.status).toBe(201);
    await enableTicketing(agent, contest.contestId);

    const order = await request(app).post(`/public/contests/${contest.slug}/ticket-orders`)
      .send({
        buyerName: 'Acheteur Test', phone: '677000444', method: 'orange_money',
        items: [{ ticketTypeId: type.body.ticketType.id, quantity: 3 }],
      });
    expect(order.status).toBe(422);

    const validOrder = await request(app).post(`/public/contests/${contest.slug}/ticket-orders`)
      .send({
        buyerName: 'Acheteur Stock', phone: '677000445', method: 'mtn_momo',
        items: [{ ticketTypeId: type.body.ticketType.id, quantity: 2 }],
      });
    expect(validOrder.status, JSON.stringify(validOrder.body)).toBe(201);

    const reduceCapacity = await agent.patch(
      `/contests/${contest.contestId}/ticket-types/${type.body.ticketType.id}`,
    ).send({ capacity: 1 });
    expect(reduceCapacity.status).toBe(422);
  });
});
