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

afterAll(async () => { await pool.end(); });

describe('Billetterie — ventes et contrôle d’accès', () => {
  it('vend des billets, applique 5 %, émet des jetons QR et bloque le double check-in', async () => {
    const agent = await creator();
    const contest = await activeContest(agent);
    const type = await agent.post(`/contests/${contest.contestId}/ticket-types`).send({
      name: 'Entrée standard', priceXaf: 5000, capacity: 3,
    });
    expect(type.status, JSON.stringify(type.body)).toBe(201);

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

  it('refuse une commande qui dépasse le stock disponible', async () => {
    const agent = await creator();
    const contest = await activeContest(agent);
    const type = await agent.post(`/contests/${contest.contestId}/ticket-types`).send({
      name: 'Places limitées', priceXaf: 1500, capacity: 2,
    });
    expect(type.status).toBe(201);

    const order = await request(app).post(`/public/contests/${contest.slug}/ticket-orders`)
      .send({
        buyerName: 'Acheteur Test', phone: '677000444', method: 'orange_money',
        items: [{ ticketTypeId: type.body.ticketType.id, quantity: 3 }],
      });
    expect(order.status).toBe(422);
  });
});
