/**
 * Audit du 20/12 (points validés : 1, 5, 6, 8) — migration 041.
 *  1. Clôture automatique à la date de fin (résultats « à la clôture » visibles).
 *  5. Événement avec vote : pause / clôture des votes sans arrêter la billetterie.
 *  6. Fin automatique de la vente après le jour de l'événement.
 *  8. Annulation : ventes arrêtées, billets payés à rembourser, retraits gelés, remboursement comptabilisé.
 */
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
const dayInDouala = (offsetDays: number) => {
  const d = new Date(Date.now() + 3_600_000 + offsetDays * 86_400_000);   // UTC+1
  return d.toISOString().slice(0, 10);
};

async function creator() {
  const agent = request.agent(app);
  const email = `audit-${rnd()}@test.cm`;
  const registered = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Audit', acceptTerms: true });
  expect(registered.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: registered.body.devCode }).expect(200);
  const me = await agent.get('/auth/me');
  return { agent, userId: me.body.user?.id as string };
}

/** Événement avec vote publié, billetterie ouverte avec une offre. */
async function votingEventWithTickets(agent: request.Agent, resultsDisplay: 'realtime' | 'on_close' = 'realtime') {
  const created = await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'Règlement', voteType: 'free', votePriceXaf: 0, resultsDisplay });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.contest.id as string;
  await agent.post(`/contests/${id}/candidates`).send([{ name: 'A' }, { name: 'B' }]).expect(201);
  const type = await agent.post(`/contests/${id}/ticket-types`).send({ name: 'Standard', priceXaf: 2000 });
  expect(type.status, JSON.stringify(type.body)).toBe(201);
  await agent.patch(`/contests/${id}/ticketing`).send({ enabled: true }).expect(200);
  await agent.post(`/contests/${id}/actions/activate`).expect(200);
  return { id, slug: created.body.contest.slug as string, typeId: type.body.ticketType.id as string };
}

async function buy(slug: string, ticketTypeId: string) {
  return request(app).post(`/public/contests/${slug}/ticket-orders`).send({
    buyerName: 'Awa Acheteuse', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId, quantity: 1 }],
  });
}
async function buyAndPay(slug: string, ticketTypeId: string) {
  const order = await buy(slug, ticketTypeId);
  expect(order.status, JSON.stringify(order.body)).toBe(201);
  await request(app).post(`/dev/mock-pay/ticket-orders/${order.body.reference}`).send({}).expect(200);
  return order.body.reference as string;
}
const salesState = async (slug: string) => (await request(app).get(`/public/contests/${slug}`)).body.contest.ticketSalesState;

afterAll(async () => { await pool.end(); });

describe('Point 5 — la pause ou la clôture des votes n’arrête pas la billetterie', () => {
  it('événement avec vote : billets en vente en pause et après clôture ; billetterie seule : la pause arrête la vente', async () => {
    const { agent } = await creator();
    const ev = await votingEventWithTickets(agent);
    expect(await salesState(ev.slug)).toBe('open');

    await agent.post(`/contests/${ev.id}/actions/pause`).expect(200);
    expect(await salesState(ev.slug)).toBe('open');
    expect((await request(app).get(`/public/contests/${ev.slug}/ticket-types`)).status).toBe(200);
    expect((await buy(ev.slug, ev.typeId)).status).toBe(201);
    // Les votes, eux, sont bien en pause.
    const pub = await request(app).get(`/public/contests/${ev.slug}`);
    const vote = await request(app).post(`/public/contests/${ev.slug}/votes/free`).send({ phone: phone(), choices: [{ candidateId: pub.body.candidates[0].id, quantity: 1 }] });
    expect(vote.status).toBe(409);

    await agent.post(`/contests/${ev.id}/actions/close`).expect(200);
    expect(await salesState(ev.slug)).toBe('open');
    expect((await buy(ev.slug, ev.typeId)).status).toBe(201);

    // Billetterie seule : comportement inchangé.
    const t = await agent.post('/contests').send({ name: `Concert ${rnd()}`, eventMode: 'ticketing_only', eventType: 'show' });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const tid = t.body.contest.id as string;
    const tt = (await agent.post(`/contests/${tid}/ticket-types`).send({ name: 'Std', priceXaf: 1500 }).expect(201)).body.ticketType.id;
    await agent.patch(`/contests/${tid}/ticketing`).send({ enabled: true }).expect(200);
    await agent.post(`/contests/${tid}/actions/activate`).expect(200);
    await agent.post(`/contests/${tid}/actions/pause`).expect(200);
    expect(await salesState(t.body.contest.slug)).toBe('paused');
    const refused = await buy(t.body.contest.slug, tt);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('ticket_sales_closed');
  });
});

describe('Point 6 — fin automatique de la vente après le jour de l’événement', () => {
  it('la vente reste ouverte le jour J et s’arrête le lendemain (API et base)', async () => {
    const { agent } = await creator();
    const ev = await votingEventWithTickets(agent);
    await q(`UPDATE contests SET ticket_settings = jsonb_set(COALESCE(ticket_settings, '{}'), '{event}', jsonb_build_object('date', $2::text)) WHERE id = $1`, [ev.id, dayInDouala(0)]);
    expect(await salesState(ev.slug)).toBe('open');
    expect((await buy(ev.slug, ev.typeId)).status).toBe(201);

    await q(`UPDATE contests SET ticket_settings = jsonb_set(ticket_settings, '{event}', jsonb_build_object('date', $2::text)) WHERE id = $1`, [ev.id, dayInDouala(-1)]);
    expect(await salesState(ev.slug)).toBe('ended');
    const refused = await buy(ev.slug, ev.typeId);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('ticket_sales_closed');
    // Dernier rempart en base : aucune commande insérée directement.
    await expect(q(`INSERT INTO ticket_orders (contest_id, buyer_name, buyer_phone_hash, buyer_phone_masked, subtotal_xaf, fee_xaf, total_xaf, commission_xaf, creator_net_xaf, expires_at)
                    VALUES ($1, 'X', '\\x00', '6****', 1000, 0, 1000, 50, 950, now() + interval '10 minutes')`, [ev.id])).rejects.toThrow(/vente de billets/);
  });
});

describe('Point 1 — clôture automatique à la date de fin', () => {
  it('ferme les votes et l’événement, dévoile les résultats « à la clôture », garde la billetterie ouverte', async () => {
    const { agent } = await creator();
    const ev = await votingEventWithTickets(agent, 'on_close');
    expect((await request(app).get(`/public/contests/${ev.slug}/results`)).status).toBe(403);
    await q(`UPDATE contests SET ends_at = now() - interval '1 minute' WHERE id = $1`, [ev.id]);
    await q('SELECT close_ended_events()');
    const c = (await q('SELECT status, closed_at FROM contests WHERE id = $1', [ev.id])).rows[0];
    expect(c.status).toBe('closed');
    expect(c.closed_at).not.toBeNull();
    const s = (await q('SELECT status FROM voting_sessions WHERE contest_id = $1 AND is_primary', [ev.id])).rows[0];
    expect(s.status).toBe('closed');
    expect((await request(app).get(`/public/contests/${ev.slug}/results`)).status).toBe(200);
    expect(await salesState(ev.slug)).toBe('open');
    // Rejouable sans effet.
    await q('SELECT close_ended_events()');
    expect((await q('SELECT status FROM contests WHERE id = $1', [ev.id])).rows[0].status).toBe('closed');
  });

  it('billetterie seule : close le lendemain du jour de l’événement', async () => {
    const { agent } = await creator();
    const t = (await agent.post('/contests').send({ name: `Concert ${rnd()}`, eventMode: 'ticketing_only', eventType: 'show' }).expect(201)).body.contest;
    await agent.post(`/contests/${t.id}/ticket-types`).send({ name: 'Std', priceXaf: 1500 }).expect(201);
    await agent.patch(`/contests/${t.id}/ticketing`).send({ enabled: true }).expect(200);
    await agent.post(`/contests/${t.id}/actions/activate`).expect(200);
    await q(`UPDATE contests SET ticket_settings = jsonb_set(COALESCE(ticket_settings, '{}'), '{event}', jsonb_build_object('date', $2::text)) WHERE id = $1`, [t.id, dayInDouala(0)]);
    await q('SELECT close_ended_events()');
    expect((await q('SELECT status FROM contests WHERE id = $1', [t.id])).rows[0].status).toBe('active');
    await q(`UPDATE contests SET ticket_settings = jsonb_set(ticket_settings, '{event}', jsonb_build_object('date', $2::text)) WHERE id = $1`, [t.id, dayInDouala(-1)]);
    await q('SELECT close_ended_events()');
    expect((await q('SELECT status FROM contests WHERE id = $1', [t.id])).rows[0].status).toBe('closed');
  });
});

describe('Point 8 — annulation et remboursement des billets', () => {
  it('annule, gèle les retraits, rembourse avec écriture inverse et lève le gel à la fin', async () => {
    const { agent } = await creator();
    const ev = await votingEventWithTickets(agent);
    const paid1 = await buyAndPay(ev.slug, ev.typeId);
    const paid2 = await buyAndPay(ev.slug, ev.typeId);
    const pending = await buy(ev.slug, ev.typeId);
    expect(pending.status).toBe(201);
    const before = (await agent.get(`/finance/events/${ev.id}`)).body.event?.balanceXaf;

    // Seul le propriétaire, avec une raison.
    expect((await agent.post(`/contests/${ev.id}/cancel`).send({ reason: '' })).status).toBe(400);
    const cancelled = await agent.post(`/contests/${ev.id}/cancel`).send({ reason: 'Salle indisponible' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body).toMatchObject({ ticketPaymentsToRefund: 2, pendingOrdersCancelled: 1 });
    expect(cancelled.body.contest.status).toBe('closed');
    expect(cancelled.body.contest.cancelledAt).toBeTruthy();
    expect((await agent.post(`/contests/${ev.id}/cancel`).send({ reason: 'Encore' })).status).toBe(409);

    const c = (await q('SELECT payout_frozen_at, cancellation_reason FROM contests WHERE id = $1', [ev.id])).rows[0];
    expect(c.payout_frozen_at).not.toBeNull();
    expect(c.cancellation_reason).toBe('Salle indisponible');
    expect(await salesState(ev.slug)).toBe('cancelled');
    const refused = await buy(ev.slug, ev.typeId);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('event_cancelled');
    expect((await q(`SELECT status FROM ticket_orders WHERE reference = $1`, [pending.body.reference])).rows[0].status).toBe('cancelled');

    const order = (await request(app).get(`/public/ticket-orders/${paid1}`)).body.order;
    expect(order.needsRefund).toBe(true);
    expect(order.eventCancelledAt).toBeTruthy();

    // Administration : liste et remboursement (après renvoi de l'argent chez l'agrégateur).
    const admin = await creator();
    await q(`UPDATE users SET role = 'admin', staff_role = 'finance' WHERE id = $1`, [admin.userId]);
    const list = (await admin.agent.get('/admin/refunds').expect(200)).body.items.filter((x: any) => x.contestName && [paid1, paid2].includes(x.orderReference));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ kind: 'ticket', eventCancelled: true, buyerName: 'Awa Acheteuse' });
    expect((await agent.post(`/admin/ticket-payments/${list[0].id}/refund`).send({ reason: 'Remboursé' })).status).toBe(403);

    await admin.agent.post(`/admin/ticket-payments/${list[0].id}/refund`).send({ reason: 'Remboursé via agrégateur' }).expect(200);
    // Rejouable sans double écriture.
    await admin.agent.post(`/admin/ticket-payments/${list[0].id}/refund`).send({ reason: 'Remboursé via agrégateur' }).expect(200);
    expect(Number((await q(`SELECT count(*) FROM ledger_transactions WHERE idempotency_key = 'ticket-refund:' || $1`, [list[0].id])).rows[0].count)).toBe(1);
    expect((await q('SELECT payout_frozen_at FROM contests WHERE id = $1', [ev.id])).rows[0].payout_frozen_at).not.toBeNull();   // encore un remboursement

    await admin.agent.post(`/admin/ticket-payments/${list[1].id}/refund`).send({ reason: 'Remboursé via agrégateur' }).expect(200);
    const after = (await q('SELECT payout_frozen_at FROM contests WHERE id = $1', [ev.id])).rows[0];
    expect(after.payout_frozen_at).toBeNull();

    const refunded = (await request(app).get(`/public/ticket-orders/${paid1}`)).body.order;
    expect(refunded.status).toBe('refunded');
    const tickets = await q(`SELECT t.status FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE o.reference = ANY($1)`, [[paid1, paid2]]);
    expect(tickets.rows.every((r) => r.status === 'refunded')).toBe(true);

    // Solde de l'organisateur : la part des billets remboursés est retirée ; journal toujours équilibré.
    const bal = Number((await q('SELECT COALESCE(balance_xaf, 0) AS b FROM creator_contest_balances WHERE contest_id = $1', [ev.id])).rows[0]?.b ?? 0);
    expect(bal).toBe(0);
    if (before !== undefined) expect(before).toBeGreaterThan(0);
    const ledger = await q(`SELECT sum(CASE direction WHEN 'debit' THEN amount_xaf ELSE -amount_xaf END)::bigint AS d FROM ledger_entries`);
    expect(Number(ledger.rows[0].d)).toBe(0);
  });

  it('refuse de rembourser un billet d’un événement non annulé et un brouillon ne peut pas être annulé', async () => {
    const { agent } = await creator();
    const ev = await votingEventWithTickets(agent);
    const ref = await buyAndPay(ev.slug, ev.typeId);
    const payId = (await q(`SELECT p.id FROM ticket_payments p JOIN ticket_orders o ON o.id = p.order_id WHERE o.reference = $1`, [ref])).rows[0].id;
    await expect(q('SELECT refund_ticket_payment($1, NULL, $2)', [payId, 'test'])).rejects.toThrow(/pas à rembourser/);
    const draft = (await agent.post('/contests').send({ name: `Brouillon ${rnd()}`, rules: 'R', voteType: 'free', votePriceXaf: 0 }).expect(201)).body.contest;
    expect((await agent.post(`/contests/${draft.id}/cancel`).send({ reason: 'Test' })).status).toBe(409);
  });
});
