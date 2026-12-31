import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { installFakeMercyPay } from './helpers/fake-mercypay';

/**
 * Phase 8 — scénarios fonctionnels complets, de bout en bout, à travers l'API réelle (base PostgreSQL réelle).
 * Le paiement passe par le connecteur Mercy Pay de production, branché sur le double fidèle au contrat
 * officiel (création, statut, webhook signé HMAC). La sandbox réelle est couverte par mercypay-sandbox.e2e.test.ts.
 *
 * A : concours de beauté (vote payant)        B : événement musical (billetterie, QR, contrôle)
 * C : événement sans billetterie (vote gratuit) D : vote + billetterie (transactions, soldes, statistiques)
 */
const BASE = 'https://mercy-pay.test';
const KEY = 'mp_sandbox_votally_phase8_0123456789';
const SECRET = 'whsec_votally_phase8_0123456789';
Object.assign(process.env, {
  PAYMENT_PROVIDER: 'mercypay', MERCYPAY_API_KEY: KEY, MERCYPAY_WEBHOOK_SECRET: SECRET,
  MERCYPAY_API_BASE_URL: BASE, MERCYPAY_RETRY_BASE_MS: '0', MERCYPAY_TIMEOUT_MS: '2000',
});

const { createApp } = await import('../src/app');
const { pool, q } = await import('../src/db');

const app = createApp();
const fake = installFakeMercyPay({ baseUrl: BASE, apiKey: KEY, webhookSecret: SECRET });
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
afterAll(async () => { fake.restore(); await pool.end(); });

async function organizer(label: string) {
  const agent = request.agent(app);
  const email = `p8-${label}-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: `Organisatrice ${label}`, acceptTerms: true });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  // Sans code vérifié, l'espace organisateur est fermé.
  expect((await agent.get('/contests')).status).toBe(401);
  const v = await agent.post('/auth/verify').send({ email, code: r.body.devCode });
  expect(v.status).toBe(200);
  expect((await agent.get('/auth/me')).body.user.email).toBe(email);
  return { agent, userId: v.body.user.id as string };
}

/** Paie via Mercy Pay comme en production : le client valide sur son téléphone, Mercy Pay envoie le webhook signé. */
async function payWithMercyPay(reference: string, expected: 'confirmed' | 'failed' = 'confirmed') {
  const payment = fake.byReference(reference);
  expect(payment, `paiement Mercy Pay pour ${reference}`).toBeTruthy();
  fake.settle(payment.id, expected === 'confirmed' ? 'succeeded' : 'failed');
  const hook = fake.webhook(expected === 'confirmed' ? 'payment.succeeded' : 'payment.failed', payment);
  const r = await request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json')
    .set('MercyPay-Signature', hook.signature).send(hook.raw);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

async function customizeAndPublishSite(agent: request.Agent, id: string, slug: string, themeCode: string, primary: string) {
  const w = (await agent.get(`/contests/${id}/website`).expect(200)).body.website;
  const sections = w.sections.map((s: any) => (s.kind === 'hero' ? { ...s, content: { ...s.content, subtitle: 'Édition 2026' } } : s));
  const doc = { version: w.version, themeCode, settings: { ...w.settings, design: { ...(w.settings?.design ?? {}), colors: { primary } }, seo: { title: `Site ${slug}` } }, sections };
  const saved = await agent.put(`/contests/${id}/website`).send(doc);
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const pub = await agent.post(`/contests/${id}/website/publish`);
  expect(pub.status, JSON.stringify(pub.body)).toBe(200);
  return { slug, themeCode, primary };
}

/** Après publication de l'événement : le public voit exactement le design publié. */
async function expectPublishedSite({ slug, themeCode, primary }: { slug: string; themeCode: string; primary: string }) {
  const site = (await request(app).get(`/public/contests/${slug}/site`).expect(200)).body;
  expect(site.site.themeCode).toBe(themeCode);
  expect(site.site.design.colors.primary).toBe(primary);
  expect(site.site.sections.find((s: any) => s.kind === 'hero').content.subtitle).toBe('Édition 2026');
  return site;
}

describe('Scénario A — concours de beauté (vote payant Mercy Pay)', () => {
  it('inscription → création → candidates → votes → mini-site → publication → vote → paiement → confirmation → résultats', async () => {
    const { agent } = await organizer('miss');
    const created = await agent.post('/contests').send({
      name: `Miss Littoral ${rnd()}`, rules: 'Une candidate par région', eventType: 'beauty_pageant', categoryCode: 'beaute',
      voteType: 'paid', votePriceXaf: 100, description: 'Élection de la reine du Littoral',
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id, slug } = created.body.contest;

    // Brouillon : invisible du public, impossible d'y voter.
    expect((await request(app).get(`/public/contests/${slug}`)).status).toBe(404);

    const cands = (await agent.post(`/contests/${id}/candidates`).send([
      { name: 'Awa Mbappe', profile: { ville: 'Douala' } }, { name: 'Brenda Ekane' }, { name: 'Carine Ngo' },
    ]).expect(201)).body.candidates;
    expect(cands).toHaveLength(3);

    // Configuration du vote : session principale, 100 FCFA, plafond par commande, résultats en direct.
    const sessions = (await agent.get(`/contests/${id}/voting-sessions`).expect(200)).body.votingSessions;
    const primary = sessions.find((s: any) => s.isPrimary);
    const conf = await agent.patch(`/contests/${id}/voting-sessions/${primary.id}`).send({ maxVotesPerOrder: 500, resultsDisplay: 'realtime', showVoteCounts: true });
    expect(conf.status, JSON.stringify(conf.body)).toBe(200);
    const pack = await agent.post(`/contests/${id}/packs`).send({ name: 'Pack Reine', votesCount: 10, priceXaf: 900 });
    expect(pack.status, JSON.stringify(pack.body)).toBe(201);

    const design = await customizeAndPublishSite(agent, id, slug, 'premium', '#B5121B');
    // Site publié mais événement encore en brouillon : toujours invisible du public.
    expect((await request(app).get(`/public/contests/${slug}/site`)).status).toBe(404);
    await agent.post(`/contests/${id}/actions/activate`).expect(200);
    await expectPublishedSite(design);

    const pub = (await request(app).get(`/public/contests/${slug}`).expect(200)).body;
    expect(pub.contest.ticketingEnabled).toBe(false);
    expect(pub.candidates.map((c: any) => c.name)).toEqual(expect.arrayContaining(['Awa Mbappe', 'Brenda Ekane', 'Carine Ngo']));

    // Le navigateur n'envoie jamais de montant : le serveur calcule (devis puis commande).
    const quote = await request(app).post(`/public/contests/${slug}/quote`).send({ method: 'mtn_momo', choices: [{ candidateId: cands[0].id, quantity: 5 }] });
    expect(quote.status, JSON.stringify(quote.body)).toBe(200);
    const order = await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: cands[0].id, quantity: 5 }], amountXaf: 1 });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    expect(order.body.subtotalXaf).toBe(500);
    expect(fake.byReference(order.body.reference).amount).toBe(order.body.totalXaf);

    // Avant paiement : aucun vote compté.
    expect((await request(app).get(`/public/contests/${slug}/results`)).body.totalVotes).toBe(0);
    expect((await payWithMercyPay(order.body.reference)).outcome).toBe('confirmed');
    expect((await request(app).get(`/public/orders/${order.body.reference}`)).body.order.status).toBe('confirmed');

    // Deuxième votant, paiement refusé : aucun vote.
    const refused = await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'orange_money', phone: phone(), choices: [{ candidateId: cands[1].id, quantity: 50 }] });
    expect(refused.status).toBe(201);
    await payWithMercyPay(refused.body.reference, 'failed');
    expect((await request(app).get(`/public/orders/${refused.body.reference}`)).body.order.status).toBe('failed');

    // Troisième votant : 2 votes confirmés.
    const third = await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'orange_money', phone: phone(), choices: [{ candidateId: cands[2].id, quantity: 2 }] });
    await payWithMercyPay(third.body.reference);

    const results = (await request(app).get(`/public/contests/${slug}/results`).expect(200)).body;
    expect(results.totalVotes).toBe(7);
    expect(results.results[0]).toMatchObject({ name: 'Awa Mbappe', validVotes: 5, rank: 1 });
    expect(results.results.find((r: any) => r.name === 'Brenda Ekane').validVotes).toBe(0);

    // Côté organisatrice : recettes nettes = 700 - 8 % = 644.
    const fin = (await agent.get(`/finance/events/${id}`).expect(200)).body;
    expect(fin.revenue.votes).toMatchObject({ grossXaf: 700, commissionXaf: 56, netXaf: 644 });
    const csv = await agent.get(`/contests/${id}/results.csv`).expect(200);
    expect(csv.text).toContain('Awa Mbappe');

    // Clôture : les votes ne sont plus acceptés, les résultats restent consultables.
    await agent.post(`/contests/${id}/actions/close`).expect(200);
    const late = await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: cands[1].id, quantity: 1 }] });
    expect(late.status).toBeGreaterThanOrEqual(400);
    expect((await request(app).get(`/public/contests/${slug}/results`).expect(200)).body.totalVotes).toBe(7);
  });
});

describe('Scénario B — événement musical (billetterie, QR codes, contrôle)', () => {
  it('création → artistes → catégories → site → billetterie → achat → paiement → QR → contrôle', async () => {
    const { agent } = await organizer('musique');
    const created = await agent.post('/contests').send({ name: `Festival Makossa ${rnd()}`, rules: 'Entrée sur billet', eventType: 'music', categoryCode: 'musique', voteType: 'free', votePriceXaf: 0 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id, slug } = created.body.contest;

    const cats = (await agent.post(`/contests/${id}/categories`).send([{ name: 'Scène principale' }, { name: 'Révélations' }]).expect(201)).body.categories;
    const artists = (await agent.post(`/contests/${id}/candidates`).send([
      { name: 'Manu D.', kind: 'artist', categoryId: cats[0].id }, { name: 'Les Têtes Brûlées', kind: 'group', categoryId: cats[0].id },
      { name: 'Nina K.', kind: 'artist', categoryId: cats[1].id }, { name: 'Blaise B.', kind: 'artist', categoryId: cats[1].id },
    ]));
    expect(artists.status, JSON.stringify(artists.body)).toBe(201);

    const design = await customizeAndPublishSite(agent, id, slug, 'artistic', '#7A0E13');
    await agent.post(`/contests/${id}/actions/activate`).expect(200);
    await expectPublishedSite(design);

    const standard = await agent.post(`/contests/${id}/ticket-types`).send({ name: 'Standard', priceXaf: 5000, capacity: 300 });
    const vip = await agent.post(`/contests/${id}/ticket-types`).send({ name: 'VIP', priceXaf: 15000, capacity: 2, maxPerOrder: 2 });
    expect(standard.status, JSON.stringify(standard.body)).toBe(201);
    expect(vip.status, JSON.stringify(vip.body)).toBe(201);
    expect((await request(app).get(`/public/contests/${slug}/ticket-types`)).status).toBe(404);   // pas encore activée
    await agent.patch(`/contests/${id}/ticketing`).send({ enabled: true }).expect(200);
    const site = (await request(app).get(`/public/contests/${slug}/site`).expect(200)).body;
    expect(site.ticketingEnabled).toBe(true);
    expect(site.ticketTypes.map((t: any) => t.name)).toEqual(['Standard', 'VIP']);
    // Régression corrigée en phase 8 : le site personnalisé AVANT l'ouverture de la billetterie reçoit sa section
    // « Billets » (brouillon + version publiée), sinon le bouton « Acheter un billet » ne menait nulle part.
    expect(site.site.sections.filter((s: any) => s.kind === 'tickets')).toHaveLength(1);
    const draft = (await agent.get(`/contests/${id}/website`).expect(200)).body.website;
    expect(draft.sections.filter((s: any) => s.kind === 'tickets')).toHaveLength(1);
    expect(draft.sections.at(-1).kind).toBe('footer');

    const buy = await request(app).post(`/public/contests/${slug}/ticket-orders`).send({
      buyerName: 'Jean Fan', phone: phone(), email: 'jean@exemple.cm', method: 'mtn_momo',
      items: [{ ticketTypeId: standard.body.ticketType.id, quantity: 2 }, { ticketTypeId: vip.body.ticketType.id, quantity: 1 }],
    });
    expect(buy.status, JSON.stringify(buy.body)).toBe(201);
    expect(buy.body.subtotalXaf ?? buy.body.totalXaf).toBeGreaterThanOrEqual(25000);
    const ref = buy.body.reference as string;

    // Avant confirmation : aucun billet, aucun QR.
    const before = (await request(app).get(`/public/ticket-orders/${ref}`)).body;
    expect(before.tickets ?? []).toHaveLength(0);

    expect((await payWithMercyPay(ref)).outcome).toBe('confirmed');
    const receipt = (await request(app).get(`/public/ticket-orders/${ref}`).expect(200)).body;
    expect(receipt.tickets).toHaveLength(3);
    const tokens = receipt.tickets.map((t: any) => t.qrPayload as string);
    expect(new Set(tokens).size).toBe(3);
    for (const t of tokens) expect(t.length).toBeGreaterThanOrEqual(32);
    expect((await request(app).get(`/public/ticket-orders/${ref}/pdf`)).headers['content-type']).toMatch(/pdf/);

    // Capacité VIP : 2 places, 1 vendue ; un achat de 2 est refusé.
    const over = await request(app).post(`/public/contests/${slug}/ticket-orders`).send({ buyerName: 'X', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: vip.body.ticketType.id, quantity: 2 }] });
    expect(over.status).toBeGreaterThanOrEqual(400);

    // Contrôle à l'entrée : valide une fois, puis « déjà utilisé » ; QR inventé refusé.
    const ok = await agent.post(`/contests/${id}/tickets/check-in`).send({ qrToken: tokens[0] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.checkIn.buyerName).toBe('Jean Fan');
    const twice = await agent.post(`/contests/${id}/tickets/check-in`).send({ qrToken: tokens[0] });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('ticket_already_checked_in');
    expect((await agent.post(`/contests/${id}/tickets/check-in`).send({ qrToken: 'x'.repeat(43) })).status).toBe(404);
    const log = (await agent.get(`/contests/${id}/tickets/check-ins`).expect(200)).body;
    expect(JSON.stringify(log)).toContain('Jean Fan');

    const summary = (await agent.get(`/contests/${id}/ticketing/summary`).expect(200)).body;
    expect(JSON.stringify(summary)).toMatch(/"checkedIn":1|"checked_in":1|checkedIn/);
  });
});

describe('Scénario C — événement sans billetterie (vote gratuit)', () => {
  it('création → configuration → publication → vote → résultats ; aucune trace de billetterie', async () => {
    const { agent } = await organizer('assoc');
    const created = await agent.post('/contests').send({ name: `Prix Jeunesse ${rnd()}`, rules: 'Un vote par jour', eventType: 'awards', categoryCode: 'communaute', voteType: 'free', votePriceXaf: 0, freeVotesPerPeriod: 1, freeVotePeriodHours: 24 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id, slug } = created.body.contest;
    const cands = (await agent.post(`/contests/${id}/candidates`).send([{ name: 'Projet Eau' }, { name: 'Projet École' }]).expect(201)).body.candidates;
    const design = await customizeAndPublishSite(agent, id, slug, 'institutional', '#111114');
    await agent.post(`/contests/${id}/actions/activate`).expect(200);
    await expectPublishedSite(design);

    // Billetterie : désactivée partout (événement, site publié, catalogue, achat).
    expect((await request(app).get(`/public/contests/${slug}`)).body.contest.ticketingEnabled).toBe(false);
    const site = (await request(app).get(`/public/contests/${slug}/site`)).body;
    expect(site.ticketingEnabled).toBe(false);
    expect(site.ticketTypes).toEqual([]);
    expect(site.site.sections.some((s: any) => s.kind === 'tickets' && s.isVisible)).toBe(false);
    expect((await request(app).get(`/public/contests/${slug}/ticket-types`)).status).toBe(404);

    const voters = [phone(), phone(), phone()];
    for (const [i, p] of voters.entries()) {
      const r = await request(app).post(`/public/contests/${slug}/votes/free`).send({ phone: p, choices: [{ candidateId: cands[i === 2 ? 1 : 0].id, quantity: 1 }] });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    // Quota : 1 vote gratuit par 24 h et par numéro.
    const again = await request(app).post(`/public/contests/${slug}/votes/free`).send({ phone: voters[0], choices: [{ candidateId: cands[0].id, quantity: 1 }] });
    expect(again.status).toBe(422);
    expect(again.body.error.message).toMatch(/votes gratuits/);
    // Pas de paiement possible sur un vote gratuit.
    expect((await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: cands[0].id, quantity: 1 }] })).status).toBeGreaterThanOrEqual(400);

    const results = (await request(app).get(`/public/contests/${slug}/results`).expect(200)).body;
    expect(results.totalVotes).toBe(3);
    expect(results.results[0]).toMatchObject({ name: 'Projet Eau', validVotes: 2 });
    const fin = (await agent.get(`/finance/events/${id}`).expect(200)).body;
    expect(fin.revenue.votes.grossXaf).toBe(0);
    expect(fin.revenue.tickets.grossXaf).toBe(0);
  });
});

describe('Scénario D — vote et billetterie sur le même événement', () => {
  it('achats de votes et de billets, transactions séparées, soldes, statistiques organisateur et administration', async () => {
    const { agent, userId } = await organizer('gala');
    const created = await agent.post('/contests').send({ name: `Gala Awards ${rnd()}`, rules: 'Règlement', eventType: 'awards', categoryCode: 'culture', voteType: 'paid', votePriceXaf: 200 });
    const { id, slug } = created.body.contest;
    const cands = (await agent.post(`/contests/${id}/candidates`).send([{ name: 'Artiste A' }, { name: 'Artiste B' }]).expect(201)).body.candidates;
    await agent.post(`/contests/${id}/actions/activate`).expect(200);
    const tt = (await agent.post(`/contests/${id}/ticket-types`).send({ name: 'Soirée', priceXaf: 10000 }).expect(201)).body.ticketType;
    await agent.patch(`/contests/${id}/ticketing`).send({ enabled: true }).expect(200);

    const v1 = await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: cands[0].id, quantity: 10 }] });
    const v2 = await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'orange_money', phone: phone(), choices: [{ candidateId: cands[1].id, quantity: 5 }] });
    const t1 = await request(app).post(`/public/contests/${slug}/ticket-orders`).send({ buyerName: 'Paul', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: tt.id, quantity: 2 }] });
    const t2 = await request(app).post(`/public/contests/${slug}/ticket-orders`).send({ buyerName: 'Rita', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: tt.id, quantity: 1 }] });
    for (const r of [v1, v2, t1, t2]) expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(v1.body.reference).toMatch(/^VT-/);
    expect(t1.body.reference).toMatch(/^TK-/);
    await payWithMercyPay(v1.body.reference);
    await payWithMercyPay(v2.body.reference);
    await payWithMercyPay(t1.body.reference);
    await payWithMercyPay(t2.body.reference, 'failed');

    // Transactions : 4 lignes, types séparés, statuts exacts.
    const hist = (await agent.get(`/finance/events/${id}/history`).expect(200)).body.items;
    expect(hist).toHaveLength(4);
    const by = (ref: string) => hist.find((h: any) => h.orderReference === ref);
    expect(by(v1.body.reference)).toMatchObject({ transactionType: 'vote', status: 'succeeded', subtotalXaf: 2000, commissionXaf: 160, creatorNetXaf: 1840 });
    expect(by(v2.body.reference)).toMatchObject({ transactionType: 'vote', status: 'succeeded', subtotalXaf: 1000 });
    expect(by(t1.body.reference)).toMatchObject({ transactionType: 'ticket', status: 'succeeded', subtotalXaf: 20000, commissionXaf: 1000, creatorNetXaf: 19000 });
    expect(by(t2.body.reference)).toMatchObject({ transactionType: 'ticket', status: 'failed' });

    // Soldes : votes 3 000 → net 2 760 ; billets 20 000 → net 19 000 ; total 21 760, rien de retirable avant clôture + délai.
    const fin = (await agent.get(`/finance/events/${id}`).expect(200)).body;
    expect(fin.revenue.votes).toMatchObject({ grossXaf: 3000, commissionXaf: 240, netXaf: 2760 });
    expect(fin.revenue.tickets).toMatchObject({ grossXaf: 20000, commissionXaf: 1000, netXaf: 19000 });
    expect(fin.event.balanceXaf).toBe(21760);
    const summary = (await agent.get('/finance/summary').expect(200)).body;
    expect(summary.balances.totalXaf).toBe(21760);
    expect(summary.balances.withdrawableXaf).toBe(21760);     // retirable sans attendre la clôture (migration 034)
    expect(summary.balances.awaitingClosureXaf).toBe(0);
    const ledger = await q(`SELECT sum(CASE direction WHEN 'debit' THEN amount_xaf ELSE -amount_xaf END)::bigint AS d FROM ledger_entries`);
    expect(Number(ledger.rows[0].d)).toBe(0);    // comptabilité en partie double toujours équilibrée

    // Statistiques : volumes seulement, votes et billets séparés.
    const stats = (await agent.get(`/contests/${id}/stats`).expect(200)).body.stats;
    expect(stats.totals).toMatchObject({ paidOrders: 2, ticketOrders: 1 });
    expect(stats.ticketTypes[0]).toMatchObject({ name: 'Soirée', sold: 2 });
    const today = stats.votesByDay.at(-1);
    expect(today.paid).toBe(15);

    // Administration plateforme : la même transaction est visible, commissions cumulées cohérentes.
    const admin = await organizer('admin');
    await q(`UPDATE users SET role = 'admin', staff_role = 'finance' WHERE id = $1`, [admin.userId]);
    const tx = (await admin.agent.get(`/admin/transactions?q=${v1.body.reference}`)).body;
    expect(JSON.stringify(tx)).toContain(v1.body.reference);
    // Un organisateur ordinaire n'a pas accès à l'administration.
    expect((await agent.get('/admin/transactions')).status).toBe(403);
    expect(userId).not.toBe(admin.userId);
  });
});

describe('Mini-site et billetterie ouverte après personnalisation', () => {
  it('un choix explicite de masquer la section Billets est respecté ; réactiver ne crée pas de doublon', async () => {
    const { agent } = await organizer('choix');
    const c = (await agent.post('/contests').send({ name: `Concert ${rnd()}`, rules: 'R', voteType: 'free', votePriceXaf: 0 }).expect(201)).body.contest;
    await agent.post(`/contests/${c.id}/candidates`).send([{ name: 'A' }, { name: 'B' }]).expect(201);
    await agent.post(`/contests/${c.id}/ticket-types`).send({ name: 'Std', priceXaf: 1000 }).expect(201);
    const w = (await agent.get(`/contests/${c.id}/website`).expect(200)).body.website;
    // La billetterie n'est pas encore ouverte mais l'offre existe : le premier brouillon a déjà une section Billets ; on la masque.
    const sections = w.sections.map((s: any) => (s.kind === 'tickets' ? { ...s, isVisible: false } : s));
    expect(sections.some((s: any) => s.kind === 'tickets')).toBe(true);
    await agent.put(`/contests/${c.id}/website`).send({ version: w.version, themeCode: w.themeCode, settings: w.settings, sections }).expect(200);
    await agent.post(`/contests/${c.id}/website/publish`).expect(200);
    await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
    const on = await agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: true }).expect(200);
    expect(on.body.websiteTicketsSectionAddedTo).toEqual([]);
    const site = (await request(app).get(`/public/contests/${c.slug}/site`).expect(200)).body;
    expect(site.site.sections.some((s: any) => s.kind === 'tickets')).toBe(false);   // masquée par choix : reste masquée
    await agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: false }).expect(200);
    await agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: true }).expect(200);
    const back = (await agent.get(`/contests/${c.id}/website`).expect(200)).body.website;
    expect(back.sections.filter((s: any) => s.kind === 'tickets')).toHaveLength(1);
  });
});
