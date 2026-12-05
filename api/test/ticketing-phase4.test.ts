import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';
import { transactionTypeOf, ticketCommission } from '../src/payments/payment.service';

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;

async function creator() {
  const agent = request.agent(app);
  const email = `p4-${rnd()}@test.cm`;
  const registered = await agent.post('/auth/register').send({
    email, password: 'Motdepasse1', fullName: 'Organisatrice Phase 4', acceptTerms: true,
  });
  expect(registered.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: registered.body.devCode }).expect(200);
  return agent;
}

async function activeEvent(agent: request.Agent) {
  const created = await agent.post('/contests').send({
    name: `Gala ${rnd()}`, rules: 'Règlement', voteType: 'free', votePriceXaf: 0,
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const contestId = created.body.contest.id as string;
  const cands = await agent.post(`/contests/${contestId}/candidates`).send([{ name: 'A' }, { name: 'B' }]);
  expect(cands.status).toBe(201);
  await agent.post(`/contests/${contestId}/actions/activate`).expect(200);
  return { contestId, slug: created.body.contest.slug as string, candidateId: cands.body.candidates?.[0]?.id as string | undefined };
}

async function buy(slug: string, ticketTypeId: string, quantity = 1, extra: Record<string, unknown> = {}) {
  return request(app).post(`/public/contests/${slug}/ticket-orders`).send({
    buyerName: 'Awa Acheteuse', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId, quantity }], ...extra,
  });
}

async function pay(reference: string) {
  const r = await request(app).post(`/dev/mock-pay/ticket-orders/${reference}`).send({});
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return (await request(app).get(`/public/ticket-orders/${reference}`)).body;
}

afterAll(async () => { await pool.end(); });

describe('Phase 4 — activation de la billetterie', () => {
  it('désactivée par défaut : rien de public, le vote fonctionne ; activable après création ; désactivation sans perdre les billets', async () => {
    const agent = await creator();
    const ev = await activeEvent(agent);

    // État initial : désactivée, aucune offre exposée, aucune section/bouton côté mini-site.
    const state = await agent.get(`/contests/${ev.contestId}/ticketing`);
    expect(state.body.ticketing.ticketingEnabled).toBe(false);
    expect((await request(app).get(`/public/contests/${ev.slug}`)).body.contest.ticketingEnabled).toBe(false);

    // Activation refusée tant qu'aucune offre n'existe.
    const tooEarly = await agent.patch(`/contests/${ev.contestId}/ticketing`).send({ enabled: true });
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.error.code).toBe('no_ticket_types');

    const type = await agent.post(`/contests/${ev.contestId}/ticket-types`).send({ name: 'Standard', priceXaf: 2000 });
    expect(type.status, JSON.stringify(type.body)).toBe(201);
    const typeId = type.body.ticketType.id as string;

    // Offre créée mais billetterie toujours désactivée : catalogue, devis et achat refusés ; site sans offre.
    const hidden = await request(app).get(`/public/contests/${ev.slug}/ticket-types`);
    expect(hidden.status).toBe(404);
    expect(hidden.body.error.code).toBe('ticketing_disabled');
    expect((await buy(ev.slug, typeId)).status).toBe(404);
    const site = await request(app).get(`/public/contests/${ev.slug}/site`);
    expect(site.body.ticketTypes).toEqual([]);
    expect(site.body.ticketingEnabled).toBe(false);

    // Le vote continue de fonctionner, billetterie désactivée.
    const pub = await request(app).get(`/public/contests/${ev.slug}`);
    const candidateId = pub.body.candidates[0].id;
    const vote = await request(app).post(`/public/contests/${ev.slug}/votes/free`).send({ phone: phone(), choices: [{ candidateId, quantity: 1 }] });
    expect(vote.status, JSON.stringify(vote.body)).toBe(201);

    // Activation après la création de l'événement.
    const on = await agent.patch(`/contests/${ev.contestId}/ticketing`).send({ enabled: true });
    expect(on.status).toBe(200);
    expect(on.body.ticketing.ticketingEnabled).toBe(true);
    const audit = await q(`SELECT action FROM audit_logs WHERE object_id = $1 AND action LIKE 'ticketing.%'`, [ev.contestId]);
    expect(audit.rows.map((r) => r.action)).toContain('ticketing.enabled');
    expect((await request(app).get(`/public/contests/${ev.slug}`)).body.contest.ticketingEnabled).toBe(true);
    const catalog = await request(app).get(`/public/contests/${ev.slug}/ticket-types`);
    expect(catalog.status).toBe(200);
    expect(catalog.body.ticketTypes[0].salesState).toBe('on_sale');
    expect((await request(app).get(`/public/contests/${ev.slug}/site`)).body.ticketTypes).toHaveLength(1);

    const order = await buy(ev.slug, typeId, 1, { email: 'awa@exemple.cm' });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    expect(order.body.transactionType).toBe('ticket');
    const receipt = await pay(order.body.reference);
    expect(receipt.tickets).toHaveLength(1);

    // Désactivation : plus d'achat, mais le billet vendu reste consultable et contrôlable à l'entrée.
    await agent.patch(`/contests/${ev.contestId}/ticketing`).send({ enabled: false }).expect(200);
    expect((await request(app).get(`/public/contests/${ev.slug}/ticket-types`)).status).toBe(404);
    expect((await buy(ev.slug, typeId)).status).toBe(404);
    const again = await request(app).get(`/public/ticket-orders/${order.body.reference}`);
    expect(again.body.tickets[0].displayStatus).toBe('paid');
    const pdf = await request(app).get(`/public/ticket-orders/${order.body.reference}/pdf`);
    expect(pdf.status).toBe(200);
    const checkIn = await agent.post(`/contests/${ev.contestId}/tickets/check-in`).send({ qrToken: receipt.tickets[0].qrPayload });
    expect(checkIn.status, JSON.stringify(checkIn.body)).toBe(200);
    expect(checkIn.body.checkIn.ticketType).toBe('Standard');
    expect(checkIn.body.checkIn.buyerName).toBe('Awa Acheteuse');
  });
});

describe('Phase 4 — catégories de billets', () => {
  it('gère visibilité sur code, limites par commande et par acheteur, et ventes à venir', async () => {
    const agent = await creator();
    const ev = await activeEvent(agent);
    const vip = await agent.post(`/contests/${ev.contestId}/ticket-types`).send({
      name: 'Accès presse', priceXaf: 1000, visibility: 'code', accessCode: 'presse-26',
      accessConditions: 'Carte de presse exigée', minPerOrder: 1, maxPerOrder: 2, maxPerBuyer: 3, sortOrder: 2,
    });
    expect(vip.status, JSON.stringify(vip.body)).toBe(201);
    expect(vip.body.ticketType.accessCode).toBe('PRESSE-26');
    const duo = await agent.post(`/contests/${ev.contestId}/ticket-types`).send({ name: 'Pass duo', priceXaf: 3000, minPerOrder: 2, sortOrder: 1 });
    expect(duo.status).toBe(201);
    const later = await agent.post(`/contests/${ev.contestId}/ticket-types`).send({
      name: 'Pass complet', priceXaf: 9000, salesStartAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(later.status).toBe(201);
    // Code requis pour une offre réservée.
    const noCode = await agent.post(`/contests/${ev.contestId}/ticket-types`).send({ name: 'X', priceXaf: 100, visibility: 'code' });
    expect(noCode.status).toBe(400);
    await agent.patch(`/contests/${ev.contestId}/ticketing`).send({ enabled: true }).expect(200);

    const publicList = await request(app).get(`/public/contests/${ev.slug}/ticket-types`);
    expect(publicList.body.ticketTypes.map((t: { name: string }) => t.name)).toEqual(['Pass complet', 'Pass duo']);   // ordre d'affichage
    expect(publicList.body.ticketTypes[0].salesState).toBe('upcoming');
    const withCode = await request(app).get(`/public/contests/${ev.slug}/ticket-types?code=presse-26`);
    expect(withCode.body.codeAccepted).toBe(true);
    expect(withCode.body.ticketTypes.map((t: { name: string }) => t.name)).toContain('Accès presse');
    expect(withCode.body.ticketTypes.find((t: { name: string }) => t.name === 'Accès presse').accessCode).toBeUndefined();
    // Le mini-site ne liste jamais les offres réservées.
    expect((await request(app).get(`/public/contests/${ev.slug}/site`)).body.ticketTypes.map((t: { name: string }) => t.name)).not.toContain('Accès presse');

    // Offre réservée : refusée sans le code, acceptée avec.
    expect((await buy(ev.slug, vip.body.ticketType.id)).status).toBe(400);
    // Vente pas encore ouverte.
    expect((await buy(ev.slug, later.body.ticketType.id)).status).toBe(400);
    // Minimum par commande.
    const tooFew = await request(app).post(`/public/contests/${ev.slug}/ticket-quote`).send({ items: [{ ticketTypeId: duo.body.ticketType.id, quantity: 1 }] });
    expect(tooFew.status).toBe(422);
    expect(tooFew.body.error.code).toBe('ticket_min_per_order');
    // Maximum par commande.
    const tooMany = await buy(ev.slug, vip.body.ticketType.id, 3, { accessCode: 'PRESSE-26' });
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.code).toBe('ticket_max_per_order');
    // Maximum par acheteur (même numéro sur plusieurs commandes).
    const sameBuyer = phone();
    const first = await request(app).post(`/public/contests/${ev.slug}/ticket-orders`).send({
      buyerName: 'Journaliste', phone: sameBuyer, method: 'orange_money', accessCode: 'presse-26',
      items: [{ ticketTypeId: vip.body.ticketType.id, quantity: 2 }],
    });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const second = await request(app).post(`/public/contests/${ev.slug}/ticket-orders`).send({
      buyerName: 'Journaliste', phone: sameBuyer, method: 'orange_money', accessCode: 'presse-26',
      items: [{ ticketTypeId: vip.body.ticketType.id, quantity: 2 }],
    });
    expect(second.status).toBe(422);
    expect(second.body.error.message).toContain('par acheteur');

    // Modification d'une offre : le prix des commandes passées ne change pas.
    const edited = await agent.patch(`/contests/${ev.contestId}/ticket-types/${vip.body.ticketType.id}`).send({ priceXaf: 1500, visibility: 'public' });
    expect(edited.status).toBe(200);
    expect(edited.body.ticketType.accessCode).toBeNull();
    const line = await q(`SELECT unit_price_xaf FROM ticket_order_items i JOIN ticket_orders o ON o.id = i.order_id WHERE o.reference = $1`, [first.body.reference]);
    expect(line.rows[0].unit_price_xaf).toBe(1000);
  });
});

describe('Phase 4 — billet numérique, statuts et contrôle des entrées', () => {
  it('expose identifiant, QR, catégorie, acheteur, date d’achat et accès ; refuse un billet expiré ou pas encore valable', async () => {
    const agent = await creator();
    const ev = await activeEvent(agent);
    await q(`UPDATE contests SET site_content = site_content || '{"location":"Palais des congrès, Yaoundé"}'::jsonb WHERE id = $1`, [ev.contestId]);
    const day = await agent.post(`/contests/${ev.contestId}/ticket-types`).send({
      name: 'Pass journée', priceXaf: 2500, accessConditions: 'Valable le samedi uniquement',
    });
    await agent.patch(`/contests/${ev.contestId}/ticketing`).send({ enabled: true }).expect(200);
    const order = await buy(ev.slug, day.body.ticketType.id, 3);
    expect(order.status).toBe(201);

    const pending = await request(app).get(`/public/ticket-orders/${order.body.reference}`);
    expect(pending.body.order.status).toBe('pending');
    expect(pending.body.tickets).toEqual([]);

    const receipt = await pay(order.body.reference);
    expect(receipt.order.contestName).toMatch(/^Gala/);
    expect(receipt.order.buyerName).toBe('Awa Acheteuse');
    expect(receipt.order.confirmedAt).toBeTruthy();
    expect(receipt.order.eventLocation).toBe('Palais des congrès, Yaoundé');
    const [t1, t2, t3] = receipt.tickets;
    expect(t1.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(t1.ticketType).toBe('Pass journée');
    expect(t1.accessConditions).toBe('Valable le samedi uniquement');
    expect(t1.displayStatus).toBe('paid');
    expect(t1.displayStatusLabel).toBe('Payé');
    expect(new Set(receipt.tickets.map((t: { qrPayload: string }) => t.qrPayload)).size).toBe(3);

    // Le jeton stocké n'est vérifié que par son empreinte : un jeton modifié est refusé.
    const forged = await agent.post(`/contests/${ev.contestId}/tickets/check-in`).send({ qrToken: t1.qrPayload.replace(/.$/, (c: string) => (c === 'a' ? 'b' : 'a')) });
    expect(forged.status).toBe(404);

    const ok = await agent.post(`/contests/${ev.contestId}/tickets/check-in`).send({ qrToken: t1.qrPayload });
    expect(ok.status).toBe(200);
    const reuse = await agent.post(`/contests/${ev.contestId}/tickets/check-in`).send({ qrToken: t1.qrPayload });
    expect(reuse.status).toBe(409);
    expect(reuse.body.error.message).toContain('déjà utilisé');
    const used = await request(app).get(`/public/ticket-orders/${order.body.reference}`);
    expect(used.body.tickets.find((t: { id: string }) => t.id === t1.id).displayStatus).toBe('used');

    // Fenêtre d'accès : pas encore valable, puis expirée.
    await q(`UPDATE ticket_types SET access_starts_at = now() + interval '1 day', access_ends_at = now() + interval '2 days' WHERE id = $1`, [day.body.ticketType.id]);
    const early = await agent.post(`/contests/${ev.contestId}/tickets/check-in`).send({ qrToken: t2.qrPayload });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('ticket_not_yet_valid');
    await q(`UPDATE ticket_types SET access_starts_at = now() - interval '2 days', access_ends_at = now() - interval '1 day' WHERE id = $1`, [day.body.ticketType.id]);
    const late = await agent.post(`/contests/${ev.contestId}/tickets/check-in`).send({ qrToken: t3.qrPayload });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('ticket_expired');
    const expired = await request(app).get(`/public/ticket-orders/${order.body.reference}`);
    expect(expired.body.tickets.find((t: { id: string }) => t.id === t3.id).displayStatusLabel).toBe('Expiré');

    const recent = await agent.get(`/contests/${ev.contestId}/tickets/check-ins`);
    expect(recent.body.checkIns).toHaveLength(1);
  });
});

describe('Phase 4 — gestion organisateur et séparation vote / billet', () => {
  it('statistiques, liste des acheteurs, export CSV, comptes et références distincts', async () => {
    const agent = await creator();
    const ev = await activeEvent(agent);
    const std = await agent.post(`/contests/${ev.contestId}/ticket-types`).send({ name: 'Standard', priceXaf: 5000, capacity: 10 });
    const vip = await agent.post(`/contests/${ev.contestId}/ticket-types`).send({ name: 'VIP', priceXaf: 20000, capacity: 5 });
    await agent.patch(`/contests/${ev.contestId}/ticketing`).send({ enabled: true }).expect(200);
    const a = await buy(ev.slug, std.body.ticketType.id, 2, { email: 'client@exemple.cm' });
    const b = await buy(ev.slug, vip.body.ticketType.id, 1);
    await pay(a.body.reference);
    await pay(b.body.reference);
    const c = await buy(ev.slug, std.body.ticketType.id, 1);   // reste en attente de paiement
    expect(c.status).toBe(201);

    const s = await agent.get(`/contests/${ev.contestId}/ticketing/summary`);
    expect(s.status).toBe(200);
    expect(s.body.summary.sold).toBe(3);
    expect(s.body.summary.pending).toBe(1);
    expect(s.body.summary.remaining).toBe(15 - 3 - 1);
    expect(s.body.summary.grossXaf).toBe(30000);
    expect(s.body.summary.commissionXaf).toBe(ticketCommission(10000) + ticketCommission(20000));
    expect(s.body.summary.netXaf).toBe(30000 - 1500);
    const stdStat = s.body.byType.find((t: { name: string }) => t.name === 'Standard');
    expect(stdStat).toMatchObject({ sold: 2, pending: 1, remaining: 7, revenueXaf: 10000 });
    expect(s.body.daily[0].tickets).toBe(3);

    const buyers = await agent.get(`/contests/${ev.contestId}/ticket-orders?status=confirmed&q=client@`);
    expect(buyers.body.orders).toHaveLength(1);
    expect(buyers.body.orders[0]).toMatchObject({ buyerEmail: 'client@exemple.cm', ticketsIssued: 2, method: 'mtn_momo' });

    const csv = await agent.get(`/contests/${ev.contestId}/ticket-sales.csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    const lines = csv.text.trim().split('\r\n');
    expect(lines[0]).toContain('Numéro de billet');
    expect(lines).toHaveLength(1 + 4);                 // 3 billets émis + 1 ligne en attente
    expect(csv.text).toContain('En attente de paiement');
    expect(csv.text.match(/;Payé;/g)).toHaveLength(3);

    // Séparation vote / billet : références, type de transaction et compte de revenu distincts.
    expect(transactionTypeOf(a.body.reference)).toBe('ticket');
    expect(transactionTypeOf('VT-ABC123')).toBe('vote');
    const tx = await q(`SELECT transaction_type, revenue_account, commission_rate_bps FROM payment_transactions WHERE order_reference = $1`, [a.body.reference]);
    expect(tx.rows[0]).toMatchObject({ transaction_type: 'ticket', revenue_account: 'REVENUE:COMMISSION:TICKETING', commission_rate_bps: 500 });
    const ledger = await q(
      `SELECT a.code, e.direction, e.amount_xaf FROM ledger_transactions t
         JOIN ledger_entries e ON e.transaction_id = t.id JOIN ledger_accounts a ON a.id = e.account_id
        WHERE t.ticket_order_id = (SELECT id FROM ticket_orders WHERE reference = $1) AND t.kind = 'ticket_payment'`, [a.body.reference]);
    const revenue = ledger.rows.find((r) => r.code === 'REVENUE:COMMISSION:TICKETING');
    expect(Number(revenue.amount_xaf)).toBe(500);
    expect(ledger.rows.some((r) => r.code === 'REVENUE:COMMISSION')).toBe(false);
  });
});
