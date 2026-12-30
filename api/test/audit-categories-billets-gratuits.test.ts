/**
 * Audit du 20/12, points 4 et 7 — migration 042.
 *  4. Publication refusée si une catégorie visible compte moins de 2 candidats actifs.
 *  7. Billets gratuits : commande confirmée tout de suite, sans paiement ni écriture comptable.
 */
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;

async function creator() {
  const agent = request.agent(app);
  const email = `a042-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice', acceptTerms: true });
  expect(r.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
  return agent;
}

async function show(agent: request.Agent, offers: Record<string, unknown>[]) {
  const c = await agent.post('/contests').send({ name: `Concert ${rnd()}`, eventMode: 'ticketing_only' }).expect(201);
  const id = c.body.contest.id as string;
  const ids: string[] = [];
  for (const o of offers) {
    const t = await agent.post(`/contests/${id}/ticket-types`).send(o);
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    ids.push(t.body.ticketType.id);
  }
  await agent.patch(`/contests/${id}/ticketing`).send({ enabled: true }).expect(200);
  await agent.post(`/contests/${id}/actions/activate`).expect(200);
  return { id, slug: c.body.contest.slug as string, ids };
}
const order = (slug: string, items: { ticketTypeId: string; quantity: number }[], extra: Record<string, unknown> = {}, key?: string) => {
  const r = request(app).post(`/public/contests/${slug}/ticket-orders`);
  if (key) r.set('Idempotency-Key', key);
  return r.send({ buyerName: 'Awa Invitée', phone: phone(), items, ...extra });
};

afterAll(async () => { await pool.end(); });

describe('Point 4 — au moins 2 candidats par catégorie avant publication', () => {
  it('refuse une catégorie vide ou à un seul candidat, accepte une fois complète ou masquée', async () => {
    const agent = await creator();
    const c = await agent.post('/contests').send({ name: `Miss Mister ${rnd()}`, rules: 'Règlement', voteType: 'free', votePriceXaf: 0 }).expect(201);
    const id = c.body.contest.id as string;
    const cats = (await agent.post(`/contests/${id}/categories`).send([{ name: 'Miss' }, { name: 'Mister' }, { name: 'Espoir' }]).expect(201)).body.categories;
    const [miss, mister, espoir] = cats.map((k: { id: string }) => k.id);
    const people = (await agent.post(`/contests/${id}/candidates`).send([
      { name: 'A', categoryId: miss }, { name: 'B', categoryId: miss }, { name: 'C', categoryId: mister }, { name: 'D', categoryId: mister },
    ]).expect(201)).body.candidates;

    const empty = await agent.post(`/contests/${id}/actions/activate`);
    expect(empty.status).toBe(422);
    expect(empty.body.error.message).toMatch(/2 candidats actifs.*« Espoir » \(0\)/);
    expect((await agent.get(`/contests/${id}`)).body.contest.activeCategories).toEqual([
      { name: 'Miss', candidates: 2 }, { name: 'Mister', candidates: 2 }, { name: 'Espoir', candidates: 0 }]);

    await agent.patch(`/contests/${id}/categories/${espoir}`).send({ isActive: false }).expect(200);   // catégorie masquée
    await agent.patch(`/contests/${id}/candidates/${people[3].id}`).send({ isActive: false }).expect(200);   // un candidat désactivé ne compte pas
    const single = await agent.post(`/contests/${id}/actions/activate`);
    expect(single.status).toBe(422);
    expect(single.body.error.message).toContain('« Mister » (1)');

    await agent.patch(`/contests/${id}/candidates/${people[3].id}`).send({ isActive: true }).expect(200);
    await agent.post(`/contests/${id}/actions/activate`).expect(200);
  });

  it('sans catégorie : la règle des 2 candidats suffit, comme avant', async () => {
    const agent = await creator();
    const c = await agent.post('/contests').send({ name: `Simple ${rnd()}`, rules: 'Règlement', voteType: 'free', votePriceXaf: 0 }).expect(201);
    await agent.post(`/contests/${c.body.contest.id}/candidates`).send([{ name: 'A' }, { name: 'B' }]).expect(201);
    await agent.post(`/contests/${c.body.contest.id}/actions/activate`).expect(200);
  });
});

describe('Point 7 — billets gratuits', () => {
  it('commande gratuite confirmée sans paiement : billets émis, aucune écriture, entrée unique', async () => {
    const agent = await creator();
    const ev = await show(agent, [{ name: 'Entrée libre', priceXaf: 0, capacity: 5 }]);
    const items = [{ ticketTypeId: ev.ids[0]!, quantity: 2 }];
    const quote = await request(app).post(`/public/contests/${ev.slug}/ticket-quote`).send({ items }).expect(200);
    expect(quote.body).toMatchObject({ subtotalXaf: 0, feeXaf: 0, totalXaf: 0 });

    const key = `k-${rnd()}`;
    const o = await order(ev.slug, items, {}, key);
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    expect(o.body).toMatchObject({ status: 'confirmed', totalXaf: 0, authorizationUrl: null });
    expect((await order(ev.slug, items, {}, key)).body).toMatchObject({ reference: o.body.reference, status: 'confirmed', replayed: true });

    const seen = await request(app).get(`/public/ticket-orders/${o.body.reference}`).expect(200);
    expect(seen.body.tickets).toHaveLength(2);
    await request(app).get(`/public/ticket-orders/${o.body.reference}/pdf`).expect(200).expect('Content-Type', /pdf/);
    expect((await q('SELECT count(*)::int AS n FROM ticket_payments p JOIN ticket_orders x ON x.id = p.order_id WHERE x.contest_id = $1', [ev.id])).rows[0].n).toBe(0);
    expect((await q('SELECT count(*)::int AS n FROM ledger_transactions WHERE contest_id = $1', [ev.id])).rows[0].n).toBe(0);

    const qrToken = (await q('SELECT t.qr_token FROM tickets t JOIN ticket_orders x ON x.id = t.order_id WHERE x.reference = $1 LIMIT 1', [o.body.reference])).rows[0].qr_token;
    await agent.post(`/contests/${ev.id}/tickets/check-in`).send({ qrToken }).expect(200);
    await agent.post(`/contests/${ev.id}/tickets/check-in`).send({ qrToken }).expect(409);
    const sum = await agent.get(`/contests/${ev.id}/ticketing/summary`).expect(200);
    expect(sum.body.summary).toMatchObject({ sold: 2, remaining: 3, grossXaf: 0, netXaf: 0 });
    expect((await order(ev.slug, [{ ticketTypeId: ev.ids[0]!, quantity: 4 }])).status).toBe(422);   // stock respecté
    expect((await agent.get(`/contests/${ev.id}/ticket-sales.csv`).expect(200)).text).toContain('Gratuit');
  });

  it('10 billets gratuits par numéro par défaut ; la limite de l’organisateur prime', async () => {
    const agent = await creator();
    const ev = await show(agent, [{ name: 'Libre', priceXaf: 0 }, { name: 'Groupe', priceXaf: 0, minPerOrder: 20 }, { name: 'Une place', priceXaf: 0, maxPerBuyer: 1 }]);
    const p = phone();
    const list = (await request(app).get(`/public/contests/${ev.slug}/ticket-types`)).body.ticketTypes;
    expect(Object.fromEntries(list.map((t: { name: string; maxPerBuyer: number }) => [t.name, t.maxPerBuyer]))).toEqual({ Libre: 10, Groupe: 20, 'Une place': 1 });
    expect((await order(ev.slug, [{ ticketTypeId: ev.ids[0]!, quantity: 10 }], { phone: p })).status).toBe(201);
    expect((await order(ev.slug, [{ ticketTypeId: ev.ids[0]!, quantity: 1 }], { phone: p })).status).toBe(422);
    expect((await order(ev.slug, [{ ticketTypeId: ev.ids[1]!, quantity: 20 }], { phone: p })).status).toBe(201);
    // Commandes simultanées avec le même numéro : une seule passe.
    const both = await Promise.all([1, 2, 3].map(() => order(ev.slug, [{ ticketTypeId: ev.ids[2]!, quantity: 1 }], { phone: p })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 422, 422]);
  });

  it('panier mixte : le paiement reste obligatoire et aucun billet n’est émis avant', async () => {
    const agent = await creator();
    const ev = await show(agent, [{ name: 'Libre', priceXaf: 0 }, { name: 'VIP', priceXaf: 5000 }]);
    const items = [{ ticketTypeId: ev.ids[0]!, quantity: 1 }, { ticketTypeId: ev.ids[1]!, quantity: 1 }];
    const noMethod = await order(ev.slug, items);
    expect(noMethod.status).toBe(422);
    expect(noMethod.body.error.code).toBe('payment_method_required');
    const o = await order(ev.slug, items, { method: 'mtn_momo' });
    expect(o.body).toMatchObject({ status: 'pending', subtotalXaf: 5000 });
    expect((await request(app).get(`/public/ticket-orders/${o.body.reference}`)).body.tickets).toEqual([]);
    await expect(q('SELECT confirm_free_ticket_order(id) FROM ticket_orders WHERE reference = $1', [o.body.reference])).rejects.toThrow(/paiement est requis/);
    await request(app).post(`/dev/mock-pay/ticket-orders/${o.body.reference}`).send({}).expect(200);
    expect((await request(app).get(`/public/ticket-orders/${o.body.reference}`)).body.tickets).toHaveLength(2);
    expect((await agent.post(`/contests/${ev.id}/ticket-types`).send({ name: 'Négatif', priceXaf: -1 })).status).toBe(400);
  });

  it('événement annulé : les billets gratuits ne passent plus l’entrée, rien à rembourser', async () => {
    const agent = await creator();
    const ev = await show(agent, [{ name: 'Libre', priceXaf: 0 }]);
    const o = await order(ev.slug, [{ ticketTypeId: ev.ids[0]!, quantity: 1 }]);
    const qrToken = (await q('SELECT t.qr_token FROM tickets t JOIN ticket_orders x ON x.id = t.order_id WHERE x.reference = $1', [o.body.reference])).rows[0].qr_token;
    const cancelled = await agent.post(`/contests/${ev.id}/cancel`).send({ reason: 'Salle indisponible' }).expect(200);
    expect(cancelled.body.ticketPaymentsToRefund).toBe(0);
    expect(cancelled.body.contest.payoutFrozenAt).toBeNull();
    expect((await agent.post(`/contests/${ev.id}/tickets/check-in`).send({ qrToken })).body.error.code).toBe('ticket_invalidated');
  });
});
