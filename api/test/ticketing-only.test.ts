import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

/** Événements « billetterie seule » (migration 035) : création, publication, vote fermé, achat, entrée, découverte. */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;

async function creator() {
  const agent = request.agent(app);
  const email = `bs-${rnd()}@test.cm`;
  const registered = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Billetterie', acceptTerms: true });
  expect(registered.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: registered.body.devCode }).expect(200);
  return agent;
}

const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

async function draft(agent: request.Agent, extra: Record<string, unknown> = {}) {
  const created = await agent.post('/contests').send({
    name: `Concert ${rnd()}`, eventMode: 'ticketing_only', organizerName: 'Live Douala',
    eventInfo: { date: inDays(20), startTime: '20:00', doorsTime: '19:00', venue: 'Palais des sports', city: 'Yaoundé' }, ...extra,
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return { id: created.body.contest.id as string, slug: created.body.contest.slug as string, contest: created.body.contest };
}

afterAll(async () => { await pool.end(); });

describe('Billetterie seule — création et publication', () => {
  it('crée un brouillon sans vote, avec un type adapté et les informations de l’événement', async () => {
    const agent = await creator();
    const ev = await draft(agent);
    expect(ev.contest.eventMode).toBe('ticketing_only');
    expect(ev.contest.eventType).toBe('show');                 // type par défaut de la billetterie seule
    const detail = await agent.get(`/contests/${ev.id}`);
    expect(detail.body.contest.eventInfo).toMatchObject({ date: inDays(20), startTime: '20:00', venue: 'Palais des sports', city: 'Yaoundé' });
    expect(detail.body.contest.activeTicketTypes).toBe(0);
    // Les réglages des billets reprennent ces informations (billet PDF, page publique).
    const settings = await agent.get(`/contests/${ev.id}/ticket-settings`);
    expect(settings.body.event).toMatchObject({ venue: 'Palais des sports', startTime: '20:00' });
    // La session de vote créée automatiquement ne suit pas la publication.
    const s = (await q('SELECT status, follows_event_status FROM voting_sessions WHERE contest_id = $1', [ev.id])).rows;
    expect(s).toEqual([{ status: 'scheduled', follows_event_status: false }]);
  });

  it('refuse un type sans billetterie, un réglage de vote et le changement de format', async () => {
    const agent = await creator();
    const bad = await agent.post('/contests').send({ name: `Élection ${rnd()}`, eventMode: 'ticketing_only', eventType: 'election' });
    expect(bad.status).toBe(422);
    const paid = await agent.post('/contests').send({ name: `Gala ${rnd()}`, eventMode: 'ticketing_only', voteType: 'paid', votePriceXaf: 200 });
    expect(paid.status).toBe(400);
    const ev = await draft(agent);
    const vote = await agent.patch(`/contests/${ev.id}`).send({ voteType: 'paid', votePriceXaf: 200 });
    expect(vote.status).toBe(422);
    expect(vote.body.error.code).toBe('ticketing_only');
    await expect(q(`UPDATE contests SET event_mode = 'voting' WHERE id = $1`, [ev.id])).rejects.toThrow(/format/);
    // Type modifiable en brouillon, seulement vers un type qui propose la billetterie.
    expect((await agent.patch(`/contests/${ev.id}`).send({ eventType: 'conference' })).status).toBe(200);
    expect((await agent.patch(`/contests/${ev.id}`).send({ eventType: 'election' })).status).toBe(422);
    // Un événement avec vote ne peut pas recevoir d'informations de billetterie à la création.
    const mixed = await agent.post('/contests').send({ name: `Miss ${rnd()}`, eventInfo: { venue: 'Douala' } });
    expect(mixed.status).toBe(400);
  });

  it('ferme le module de vote : candidats, catégories, packs, sessions refusés par la base', async () => {
    const agent = await creator();
    const ev = await draft(agent);
    expect((await agent.post(`/contests/${ev.id}/candidates`).send({ name: 'Artiste' })).status).toBe(422);
    expect((await agent.post(`/contests/${ev.id}/categories`).send({ name: 'Catégorie' })).status).toBe(422);
    expect((await agent.post(`/contests/${ev.id}/packs`).send({ votesCount: 10, priceXaf: 1000 })).status).toBe(422);
    const session = await agent.post(`/contests/${ev.id}/voting-sessions`).send({ name: 'Finale', voteType: 'free' });
    expect(session.status).toBe(422);
  });

  it('publie seulement avec une offre active et la billetterie ouverte ; règlement et candidats non exigés', async () => {
    const agent = await creator();
    const ev = await draft(agent);
    const early = await agent.post(`/contests/${ev.id}/actions/activate`);
    expect(early.status).toBe(422);
    expect(early.body.error.message).toMatch(/offre de billet/);
    const type = await agent.post(`/contests/${ev.id}/ticket-types`).send({ name: 'Standard', priceXaf: 5000, capacity: 300 });
    expect(type.status).toBe(201);
    const closed = await agent.post(`/contests/${ev.id}/actions/activate`);
    expect(closed.status).toBe(422);
    expect(closed.body.error.message).toMatch(/Ouvre la billetterie/);
    await agent.patch(`/contests/${ev.id}/ticketing`).send({ enabled: true }).expect(200);
    const ok = await agent.post(`/contests/${ev.id}/actions/activate`);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.contest.status).toBe('active');
    // La session de vote reste fermée après publication, puis se ferme avec l'événement.
    expect((await q('SELECT status FROM voting_sessions WHERE contest_id = $1', [ev.id])).rows[0].status).toBe('scheduled');
    await expect(q(`UPDATE voting_sessions SET status = 'open' WHERE contest_id = $1`, [ev.id])).rejects.toThrow(/billetterie seule/);
    await agent.post(`/contests/${ev.id}/actions/close`).expect(200);
    expect((await q('SELECT status FROM voting_sessions WHERE contest_id = $1', [ev.id])).rows[0].status).toBe('closed');
  });
});

describe('Billetterie seule — public, achat, entrée, finances', () => {
  it('page publique sans vote, achat Mobile Money simulé, billet contrôlé, commission billets', async () => {
    const agent = await creator();
    const ev = await draft(agent);
    const type = await agent.post(`/contests/${ev.id}/ticket-types`).send({ name: 'VIP', priceXaf: 10000, capacity: 50 });
    await agent.patch(`/contests/${ev.id}/ticketing`).send({ enabled: true }).expect(200);
    await agent.post(`/contests/${ev.id}/actions/activate`).expect(200);

    const pub = await request(app).get(`/public/contests/${ev.slug}`);
    expect(pub.status).toBe(200);
    expect(pub.body.contest.eventMode).toBe('ticketing_only');
    expect(pub.body.contest.ticketingEnabled).toBe(true);
    expect(pub.body.candidates).toEqual([]);
    expect(pub.body.eventInfo).toMatchObject({ date: inDays(20), venue: 'Palais des sports', city: 'Yaoundé', doorsTime: '19:00' });

    // Aucune route de vote ni de classement.
    const results = await request(app).get(`/public/contests/${ev.slug}/results`);
    expect(results.status).toBe(404);
    expect(results.body.error.code).toBe('ticketing_only');
    const fakeCandidate = '00000000-0000-4000-8000-000000000000';
    const free = await request(app).post(`/public/contests/${ev.slug}/votes/free`).send({ phone: phone(), choices: [{ candidateId: fakeCandidate, quantity: 1 }] });
    expect(free.status).toBe(409);
    expect(free.body.error.code).toBe('ticketing_only');
    const paid = await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: fakeCandidate, quantity: 1 }] });
    expect(paid.status).toBe(409);

    // Mini-site : billetterie en tête, ni participants ni classement.
    await agent.get(`/contests/${ev.id}/website`).expect(200);
    const kinds = (await q(`SELECT kind FROM website_sections WHERE contest_id = $1 AND stage = 'draft' ORDER BY position`, [ev.id])).rows.map((r) => r.kind);
    expect(kinds.slice(0, 3)).toEqual(['header', 'hero', 'tickets']);
    expect(kinds).not.toContain('participants');
    expect(kinds).not.toContain('ranking');

    // Achat : mêmes parcours que la billetterie des événements avec vote.
    const order = await request(app).post(`/public/contests/${ev.slug}/ticket-orders`).send({
      buyerName: 'Ngo Billet', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: type.body.ticketType.id, quantity: 2 }],
    });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    await request(app).post(`/dev/mock-pay/ticket-orders/${order.body.reference}`).send({}).expect(200);
    const receipt = (await request(app).get(`/public/ticket-orders/${order.body.reference}`)).body;
    expect(receipt.tickets).toHaveLength(2);

    const scan = await agent.post(`/contests/${ev.id}/tickets/check-in`).send({ qrToken: receipt.tickets[0].qrPayload });
    expect(scan.status, JSON.stringify(scan.body)).toBe(200);
    const again = await agent.post(`/contests/${ev.id}/tickets/check-in`).send({ qrToken: receipt.tickets[0].qrPayload });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ticket_already_checked_in');

    const summary = (await agent.get(`/contests/${ev.id}/ticketing/summary`)).body.summary;
    expect(summary).toMatchObject({ sold: 2, checkedIn: 1, grossXaf: 20000, commissionXaf: 1000, netXaf: 19000 });
    const list = (await agent.get('/contests')).body.contests.find((c: { id: string }) => c.id === ev.id);
    expect(list).toMatchObject({ eventMode: 'ticketing_only', ticketsSold: 2, ticketRevenueXaf: 19000, totalVotes: 0 });
  });
});

describe('Billetterie seule — découverte', () => {
  it('apparaît avec le filtre « billetterie », sa date, son lieu et l’état « en vente » ; pas avec le filtre « votes »', async () => {
    const agent = await creator();
    const ev = await draft(agent, { name: `Festival Découverte ${rnd()}` });
    await agent.post(`/contests/${ev.id}/ticket-types`).send({ name: 'Pass', priceXaf: 3000 }).expect(201);
    await agent.patch(`/contests/${ev.id}/ticketing`).send({ enabled: true }).expect(200);
    await agent.post(`/contests/${ev.id}/actions/activate`).expect(200);
    const name = ev.contest.name as string;

    const tickets = await request(app).get('/public/events').query({ q: name, format: 'billetterie' });
    expect(tickets.status).toBe(200);
    expect(tickets.body.events).toHaveLength(1);
    const card = tickets.body.events[0];
    expect(card).toMatchObject({ mode: 'ticketing_only', phase: 'live', voting: null, totalVotes: null, location: 'Palais des sports',
      eventDate: { date: inDays(20), startTime: '20:00', city: 'Yaoundé' }, ticketing: { open: true, fromXaf: 3000 } });
    expect((await request(app).get('/public/events').query({ q: name, format: 'votes' })).body.events).toHaveLength(0);
    expect((await request(app).get('/public/events').query({ q: name, status: 'live' })).body.events).toHaveLength(1);

    // Événement passé : « terminé ».
    await q(`UPDATE contests SET ticket_settings = jsonb_set(ticket_settings, '{event,date}', to_jsonb($2::text)) WHERE id = $1`, [ev.id, inDays(-2)]);
    const past = await request(app).get('/public/events').query({ q: name });
    expect(past.body.events[0].phase).toBe('ended');
  });

  it('ne change rien aux événements avec vote', async () => {
    const agent = await creator();
    const created = await agent.post('/contests').send({ name: `Miss ${rnd()}`, rules: 'Règlement', voteType: 'free', votePriceXaf: 0 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.contest.eventMode).toBe('voting');
    const id = created.body.contest.id;
    expect((await agent.post(`/contests/${id}/actions/activate`)).status).toBe(422);   // toujours 2 candidats exigés
    await agent.post(`/contests/${id}/candidates`).send([{ name: 'A' }, { name: 'B' }]).expect(201);
    await agent.post(`/contests/${id}/actions/activate`).expect(200);
    expect((await q('SELECT status FROM voting_sessions WHERE contest_id = $1', [id])).rows[0].status).toBe('open');
  });
});
