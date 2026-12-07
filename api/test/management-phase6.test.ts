import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
afterAll(async () => { await pool.end(); });

async function signup(staffRole?: 'super_admin' | 'finance' | 'moderator' | 'support') {
  const agent = request.agent(app);
  const email = `p6-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: `Compte ${rnd()}`, acceptTerms: true });
  expect(r.status).toBe(201);
  const v = await agent.post('/auth/verify').send({ email, code: r.body.devCode });
  const userId = v.body.user.id as string;
  if (staffRole) await q(`UPDATE users SET role = 'admin', staff_role = $2 WHERE id = $1`, [userId, staffRole]);
  return { agent, email, userId };
}

/** Événement payant actif (100 FCFA / vote), 2 participants, billetterie activée avec une offre à 2 000 FCFA. */
async function mixedEvent(agent: request.Agent, extra: Record<string, unknown> = {}) {
  const created = await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'Règlement', voteType: 'paid', votePriceXaf: 100, ...extra });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.contest.id as string; const slug = created.body.contest.slug as string;
  const cands = (await agent.post(`/contests/${id}/candidates`).send([{ name: 'Awa' }, { name: 'Béa' }])).body.candidates as { id: string }[];
  await agent.post(`/contests/${id}/actions/activate`).expect(200);
  const type = await agent.post(`/contests/${id}/ticket-types`).send({ name: 'Standard', priceXaf: 2000 });
  expect(type.status, JSON.stringify(type.body)).toBe(201);
  await agent.patch(`/contests/${id}/ticketing`).send({ enabled: true }).expect(200);
  return { id, slug, cands, ticketTypeId: type.body.ticketType.id as string };
}
async function buyVotes(slug: string, candidateId: string, quantity: number) {
  const o = await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId, quantity }] });
  expect(o.status, JSON.stringify(o.body)).toBe(201);
  expect(o.body.reference).toMatch(/^VT-/);
  await request(app).post(`/dev/mock-pay/orders/${o.body.reference}`).send({}).expect(200);
  return o.body.reference as string;
}
async function buyTickets(slug: string, ticketTypeId: string, quantity: number) {
  const o = await request(app).post(`/public/contests/${slug}/ticket-orders`).send({ buyerName: 'Acheteur', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId, quantity }] });
  expect(o.status, JSON.stringify(o.body)).toBe(201);
  expect(o.body.reference).toMatch(/^TK-/);
  await request(app).post(`/dev/mock-pay/ticket-orders/${o.body.reference}`).send({}).expect(200);
  return o.body.reference as string;
}

describe('Phase 6 — tableau de bord organisateur', () => {
  it('liste les événements avec type, statut, participants, votes, meneur, billets vendus et recettes séparées (propriétaire seulement)', async () => {
    const owner = await signup(); const manager = await signup();
    const ev = await mixedEvent(owner.agent, { eventType: 'awards', categoryCode: 'culture' });
    await buyVotes(ev.slug, ev.cands[1]!.id, 10);            // 1 000 FCFA -> net 920
    await buyTickets(ev.slug, ev.ticketTypeId, 2);           // 4 000 FCFA -> net 3 800
    const inv = await owner.agent.post(`/contests/${ev.id}/members/invite`).send({ role: 'manager' });
    await manager.agent.post('/contests/invitations/accept').send({ token: inv.body.inviteToken }).expect(200);

    const list = (await owner.agent.get('/contests').expect(200)).body.contests;
    const row = list.find((c: any) => c.id === ev.id);
    expect(row.eventType).toBe('awards');
    expect(row.eventTypeLabel.fr).toBe('Cérémonie de récompenses');
    expect(row.eventTypeVocabulary.participant.fr_pl).toBe('Nommés');
    expect(row.categoryLabel).toBe('Culture');
    expect(row.status).toBe('active');
    expect(row.candidatesCount).toBe(2);
    expect(row.totalVotes).toBe(10);
    expect(row.leader).toMatchObject({ name: 'Béa', validVotes: 10 });
    expect(row.ticketingEnabled).toBe(true);
    expect(row.ticketsSold).toBe(2);
    expect(row.voteRevenueXaf).toBe(920);
    expect(row.ticketRevenueXaf).toBe(3800);
    expect(row.sitePublished).toBe(false);

    const asManager = (await manager.agent.get('/contests').expect(200)).body.contests.find((c: any) => c.id === ev.id);
    expect(asManager.ticketsSold).toBe(2);
    expect(asManager.voteRevenueXaf).toBeNull();
    expect(asManager.ticketRevenueXaf).toBeNull();
  });

  it('le type ne change qu\'en brouillon, par le propriétaire, et seulement vers un type actif', async () => {
    const owner = await signup();
    const draft = await owner.agent.post('/contests').send({ name: `Brouillon ${rnd()}` });
    expect(draft.body.contest.eventType).toBe('contest');
    const id = draft.body.contest.id;
    expect((await owner.agent.patch(`/contests/${id}`).send({ eventType: 'music' })).status).toBe(200);
    expect((await owner.agent.patch(`/contests/${id}`).send({ eventType: 'inexistant' })).status).toBe(422);
    expect((await owner.agent.patch(`/contests/${id}`).send({ categoryCode: 'inexistante' })).status).toBe(422);

    const ev = await mixedEvent(owner.agent);
    const locked = await owner.agent.patch(`/contests/${ev.id}`).send({ eventType: 'music' });
    expect(locked.status).toBe(422);
  });
});

describe('Phase 6 — gestion financière', () => {
  it('sépare votes et billets, applique 8 % / 5 % côté serveur et distingue les soldes', async () => {
    const owner = await signup();
    const ev = await mixedEvent(owner.agent);
    await buyVotes(ev.slug, ev.cands[0]!.id, 25);            // 2 500 -> commission 200, net 2 300
    await buyTickets(ev.slug, ev.ticketTypeId, 1);           // 2 000 -> commission 100, net 1 900

    const s = (await owner.agent.get('/finance/summary').expect(200)).body;
    expect(s.revenue.votes).toMatchObject({ grossXaf: 2500, commissionXaf: 200, netXaf: 2300, votesSold: 25 });
    expect(s.revenue.tickets).toMatchObject({ grossXaf: 2000, commissionXaf: 100, netXaf: 1900, ticketsSold: 1 });
    expect(s.commissions).toMatchObject({ votesXaf: 200, ticketsXaf: 100, totalXaf: 300, rates: { voteBps: 800, ticketBps: 500 } });
    expect(s.balances.totalXaf).toBe(4200);
    expect(s.balances.availableXaf).toBe(4200);
    expect(s.balances.withdrawableXaf).toBe(4200);           // retirable même événement en cours (migration 034)
    expect(s.balances.awaitingClosureXaf).toBe(0);
    expect(s.payouts.mode).toBe('simulation');                // jamais présenté comme réel hors production
    expect(s.events.find((e: any) => e.id === ev.id)).toMatchObject({ voteNetXaf: 2300, ticketNetXaf: 1900, balanceXaf: 4200 });

    // Gel des fonds : le solde reste total, mais n'est plus disponible.
    await q('UPDATE contests SET payout_frozen_at = now(), payout_frozen_reason = $2 WHERE id = $1', [ev.id, 'Contrôle test']);
    const frozen = (await owner.agent.get('/finance/summary')).body.balances;
    expect(frozen.totalXaf).toBe(4200);
    expect(frozen.frozenXaf).toBe(4200);
    expect(frozen.availableXaf).toBe(0);
    expect(frozen.withdrawableXaf).toBe(0);                    // un gel bloque toujours le retrait

    // Historique : références et types distincts, filtrables.
    const votes = (await owner.agent.get('/finance/history?type=vote').expect(200)).body.items;
    expect(votes.every((x: any) => x.transactionType === 'vote' && x.orderReference.startsWith('VT-'))).toBe(true);
    const tickets = (await owner.agent.get(`/finance/events/${ev.id}/history?type=ticket`).expect(200)).body.items;
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ transactionType: 'ticket', commissionRateBps: 500, commissionXaf: 100, status: 'succeeded' });

    const one = (await owner.agent.get(`/finance/events/${ev.id}`).expect(200)).body;
    expect(one.revenue.votes.netXaf).toBe(2300);
    expect(one.revenue.tickets.netXaf).toBe(1900);
    expect(one.event).toMatchObject({ frozen: true, balanceXaf: 4200 });
  });

  it('réserve les finances d\'un événement au propriétaire', async () => {
    const owner = await signup(); const stranger = await signup(); const manager = await signup();
    const ev = await mixedEvent(owner.agent);
    const inv = await owner.agent.post(`/contests/${ev.id}/members/invite`).send({ role: 'manager' });
    await manager.agent.post('/contests/invitations/accept').send({ token: inv.body.inviteToken }).expect(200);
    expect((await manager.agent.get(`/finance/events/${ev.id}`)).status).toBe(403);
    expect((await stranger.agent.get(`/finance/events/${ev.id}`)).status).toBe(404);
    expect((await manager.agent.get('/finance/summary')).body.revenue.votes.grossXaf).toBe(0);   // pas ses événements
  });

  it('statistiques : volumes par jour, sans montants, votes et billets séparés', async () => {
    const owner = await signup();
    const ev = await mixedEvent(owner.agent);
    await buyVotes(ev.slug, ev.cands[0]!.id, 3);
    await buyTickets(ev.slug, ev.ticketTypeId, 2);
    const st = (await owner.agent.get(`/contests/${ev.id}/stats?days=7`).expect(200)).body.stats;
    expect(st.votesByDay).toHaveLength(7);
    expect(st.votesByDay.at(-1)).toMatchObject({ paid: 3, free: 0 });
    expect(st.ticketsByDay.at(-1).sold).toBe(2);
    expect(st.ticketTypes[0]).toMatchObject({ name: 'Standard', sold: 2, checkedIn: 0 });
    expect(st.totals).toMatchObject({ paidOrders: 1, ticketOrders: 1 });
    expect(JSON.stringify(st)).not.toMatch(/Xaf/);
  });
});

describe('Phase 6 — administration : rôles et permissions', () => {
  it('applique la matrice des rôles côté serveur', async () => {
    const finance = await signup('finance'); const moderator = await signup('moderator'); const support = await signup('support');
    const creator = await signup();
    expect((await creator.agent.get('/admin/me')).status).toBe(403);
    expect((await finance.agent.get('/admin/me')).body.permissions).toContain('finance.read');
    expect((await finance.agent.get('/admin/transactions')).status).toBe(200);
    expect((await moderator.agent.get('/admin/transactions')).status).toBe(403);
    expect((await support.agent.get('/admin/commissions')).status).toBe(403);
    expect((await support.agent.get('/admin/users')).status).toBe(200);
    expect((await moderator.agent.post('/admin/event-types').send({ code: 'xx_test', label: { fr: 'Test' } })).status).toBe(403);
    expect((await finance.agent.patch('/admin/settings/min_payout_xaf').send({ value: 6000 })).status).toBe(403);
    // Anciennes routes protégées aussi : un modérateur ne valide pas les identités.
    expect((await moderator.agent.get('/admin/kyc')).status).toBe(403);
  });

  it('le super administrateur attribue les rôles, sans pouvoir se rétrograder ni retirer le dernier super administrateur', async () => {
    const boss = await signup('super_admin'); const user = await signup();
    const promoted = await boss.agent.patch(`/admin/users/${user.userId}/staff-role`).send({ staffRole: 'support' });
    expect(promoted.status, JSON.stringify(promoted.body)).toBe(200);
    expect(promoted.body.user).toMatchObject({ role: 'admin', staffRole: 'support' });
    expect((await user.agent.get('/admin/me')).body.staffRole).toBe('support');
    await boss.agent.patch(`/admin/users/${user.userId}/staff-role`).send({ staffRole: null }).expect(200);
    expect((await user.agent.get('/admin/me')).status).toBe(403);
    expect((await boss.agent.patch(`/admin/users/${boss.userId}/staff-role`).send({ staffRole: 'finance' })).status).toBe(409);
    const audit = await q(`SELECT 1 FROM audit_logs WHERE object_type = 'users' AND object_id = $1`, [user.userId]);
    expect(audit.rows.length).toBeGreaterThan(0);
  });

  it('l\'ancien chemin de promotion (role = admin) donne le rôle super administrateur', async () => {
    const u = await signup();
    await q(`UPDATE users SET role = 'admin' WHERE id = $1`, [u.userId]);
    expect((await q('SELECT staff_role FROM users WHERE id = $1', [u.userId])).rows[0].staff_role).toBe('super_admin');
  });
});

describe('Phase 6 — administration : référentiels', () => {
  it('crée et modifie un type d\'événement sans jamais le supprimer ; un type désactivé n\'est plus proposé', async () => {
    const boss = await signup('super_admin'); const creator = await signup();
    const code = `t_${rnd()}`;
    const created = await boss.agent.post('/admin/event-types').send({
      code, label: { fr: 'Salon test' }, vocabulary: { participant: { fr: 'Exposant', fr_pl: 'Exposants' } },
      defaultModules: ['participants'], allowedModules: ['ticketing'],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect((await creator.agent.get('/catalog/event-types')).body.eventTypes.map((t: any) => t.code)).toContain(code);
    const ev = await creator.agent.post('/contests').send({ name: `Salon ${rnd()}`, eventType: code });
    expect(ev.status).toBe(201);
    expect((await boss.agent.post('/admin/event-types').send({ code: `u_${rnd()}`, label: { fr: 'Mauvais' }, defaultModules: ['voting'], allowedModules: ['voting'] })).status).toBe(422);
    await boss.agent.patch(`/admin/event-types/${code}`).send({ isActive: false }).expect(200);
    expect((await creator.agent.get('/catalog/event-types')).body.eventTypes.map((t: any) => t.code)).not.toContain(code);
    expect((await creator.agent.post('/contests').send({ name: `Salon ${rnd()}`, eventType: code })).status).toBe(422);
    // L'événement existant garde son type.
    expect((await creator.agent.get(`/contests/${ev.body.contest.id}`)).body.contest.eventType).toBe(code);
    expect((await boss.agent.patch('/admin/event-types/contest').send({ isActive: false })).status).toBe(422);
    await expect(q('DELETE FROM event_types WHERE code = $1', [code])).rejects.toThrow();
  });

  it('gère les catégories de la plateforme', async () => {
    const boss = await signup('super_admin'); const creator = await signup();
    const code = `c_${rnd()}`;
    await boss.agent.post('/admin/categories').send({ code, label: `Catégorie ${code}` }).expect(201);
    expect((await creator.agent.get('/catalog/categories')).body.categories.map((c: any) => c.code)).toContain(code);
    await boss.agent.patch(`/admin/categories/${code}`).send({ isActive: false }).expect(200);
    expect((await creator.agent.get('/catalog/categories')).body.categories.map((c: any) => c.code)).not.toContain(code);
  });

  it('paramètres globaux : bornes, commissions non modifiables, journalisation', async () => {
    const boss = await signup('super_admin');
    const before = (await q(`SELECT value FROM platform_settings WHERE key = 'min_payout_xaf'`)).rows[0].value;
    expect((await boss.agent.patch('/admin/settings/commission_rate_bps').send({ value: 500 })).status).toBe(403);
    expect((await boss.agent.patch('/admin/settings/min_payout_xaf').send({ value: 10 })).status).toBe(400);
    await boss.agent.patch('/admin/settings/min_payout_xaf').send({ value: 5000 }).expect(200);
    const s = (await boss.agent.get('/admin/settings').expect(200)).body;
    expect(s.items.find((x: any) => x.key === 'commission_rate_bps').editable).toBe(false);
    expect(s.fixed.ticketCommissionBps).toBe(500);
    await q(`UPDATE platform_settings SET value = $1 WHERE key = 'min_payout_xaf'`, [JSON.stringify(before)]);
  });
});

describe('Phase 6 — administration : transactions, commissions, litiges, modération', () => {
  it('transactions et commissions séparées votes / billets', async () => {
    const owner = await signup(); const fin = await signup('finance');
    const ev = await mixedEvent(owner.agent);
    const vt = await buyVotes(ev.slug, ev.cands[0]!.id, 10);
    const tk = await buyTickets(ev.slug, ev.ticketTypeId, 1);
    const v = (await fin.agent.get(`/admin/transactions?type=vote&q=${vt}`).expect(200)).body.items;
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ transactionType: 'vote', commissionXaf: 80, commissionRateBps: 800 });
    const t = (await fin.agent.get(`/admin/transactions?type=ticket&q=${tk}`).expect(200)).body.items;
    expect(t[0]).toMatchObject({ transactionType: 'ticket', commissionXaf: 100, commissionRateBps: 500 });
    const c = (await fin.agent.get('/admin/commissions').expect(200)).body;
    expect(c.rates).toEqual({ voteBps: 800, ticketBps: 500 });
    const mine = c.events.find((e: any) => e.id === ev.id);
    // La liste ne garde que les 20 événements les plus rémunérateurs : sur une base de test déjà remplie,
    // celui-ci peut en sortir ; on vérifie alors qu'il en sort à juste titre.
    if (mine || c.events.length < 20) expect(mine).toMatchObject({ votesXaf: 80, ticketsXaf: 100 });
    else expect(c.events.every((e: any) => e.votesXaf + e.ticketsXaf >= 180)).toBe(true);
    expect(c.totals.votesXaf).toBeGreaterThanOrEqual(80);
  });

  it('ouvre un litige lié à une transaction réelle, le suit avec des notes et le clôt avec une résolution', async () => {
    const owner = await signup(); const sup = await signup('support');
    const ev = await mixedEvent(owner.agent);
    const tk = await buyTickets(ev.slug, ev.ticketTypeId, 1);
    expect((await sup.agent.post('/admin/disputes').send({ transactionType: 'ticket', transactionReference: 'TK-INCONNU', subject: 'Billet non reçu', description: 'Le client dit ne rien avoir reçu' })).status).toBe(404);
    expect((await sup.agent.post('/admin/disputes').send({ transactionType: 'vote', transactionReference: tk, subject: 'Mauvais type', description: 'Référence de billet donnée comme vote' })).status).toBe(404);
    const d = await sup.agent.post('/admin/disputes').send({ transactionType: 'ticket', transactionReference: tk, complainantName: 'Client', subject: 'Billet non reçu', description: 'Le client dit ne rien avoir reçu' });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(d.body.dispute.reference).toMatch(/^LT-/);
    const id = d.body.dispute.id;
    await sup.agent.post(`/admin/disputes/${id}/notes`).send({ body: 'Billet renvoyé par e-mail' }).expect(201);
    expect((await sup.agent.patch(`/admin/disputes/${id}`).send({ status: 'resolved' })).status).toBe(422);   // résolution obligatoire
    await sup.agent.patch(`/admin/disputes/${id}`).send({ status: 'investigating', assignedTo: sup.userId }).expect(200);
    const done = await sup.agent.patch(`/admin/disputes/${id}`).send({ status: 'resolved', resolution: 'Billet valide renvoyé au client' });
    expect(done.status).toBe(200);
    expect(done.body.dispute.closedAt).toBeTruthy();
    const full = (await sup.agent.get(`/admin/disputes/${id}`).expect(200)).body;
    expect(full.dispute).toMatchObject({ contestId: ev.id, orderReference: tk, paymentStatus: 'succeeded', transactionType: 'ticket' });
    expect(full.notes).toHaveLength(1);
    await expect(q('DELETE FROM disputes WHERE id = $1', [id])).rejects.toThrow();
  });

  it('modération : un événement masqué disparaît du public et n\'accepte plus de commandes, puis revient', async () => {
    const owner = await signup(); const mod = await signup('moderator');
    const ev = await mixedEvent(owner.agent);
    const paidBefore = await buyTickets(ev.slug, ev.ticketTypeId, 1);
    expect((await mod.agent.post(`/admin/events/${ev.id}/hide`).send({ reason: 'x' })).status).toBe(400);
    await mod.agent.post(`/admin/events/${ev.id}/hide`).send({ reason: 'Contenu signalé, en vérification' }).expect(200);
    expect((await request(app).get(`/public/contests/${ev.slug}`)).status).toBe(404);
    expect((await request(app).get(`/public/contests/${ev.slug}/ticket-types`)).status).toBe(404);
    expect((await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: ev.cands[0]!.id, quantity: 1 }] })).status).toBe(404);
    // Garde en base, même sans passer par l'API publique.
    await expect(q(`INSERT INTO ticket_orders (contest_id, buyer_name, buyer_phone_hash, buyer_phone_masked, subtotal_xaf, total_xaf, commission_xaf, creator_net_xaf, expires_at)
                    VALUES ($1, 'X', '\\x00', '6**', 2000, 2000, 100, 1900, now() + interval '10 minutes')`, [ev.id])).rejects.toThrow(/modération/);
    // Le billet déjà payé reste consultable.
    expect((await request(app).get(`/public/ticket-orders/${paidBefore}`)).status).toBe(200);
    const listed = (await mod.agent.get(`/admin/events?q=${ev.slug}`).expect(200)).body.items[0];
    expect(listed.moderationHiddenAt).toBeTruthy();
    expect((await mod.agent.post(`/admin/events/${ev.id}/freeze`).send({ reason: 'pas son rôle' })).status).toBe(404);
    expect((await mod.agent.post(`/admin/contests/${ev.id}/freeze`).send({ reason: 'pas son rôle' })).status).toBe(403);
    await mod.agent.post(`/admin/events/${ev.id}/unhide`).send({}).expect(200);
    expect((await request(app).get(`/public/contests/${ev.slug}`)).status).toBe(200);
  });
});
