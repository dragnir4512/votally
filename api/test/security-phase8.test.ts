import { randomUUID } from 'node:crypto';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

/**
 * Phase 8 — revue de sécurité transversale : authentification, autorisations, isolation entre organisateurs,
 * validation des entrées, injections, sécurité des paiements et des QR codes, données personnelles, journalisation.
 */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
afterAll(async () => { await pool.end(); });

async function signup(label = 'org') {
  const agent = request.agent(app);
  const email = `p8s-${label}-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: `Compte ${label}`, acceptTerms: true });
  expect(r.status).toBe(201);
  const v = await agent.post('/auth/verify').send({ email, code: r.body.devCode });
  return { agent, email, userId: v.body.user.id as string };
}

/** Événement payant actif + billetterie activée + une commande de billets payée (simulateur). */
async function fullEvent(agent: request.Agent) {
  const c = (await agent.post('/contests').send({ name: `Privé ${rnd()}`, rules: 'R', voteType: 'paid', votePriceXaf: 100, accessPassword: 'secret-1234' })).body.contest;
  const cands = (await agent.post(`/contests/${c.id}/candidates`).send([{ name: 'A' }, { name: 'B' }])).body.candidates;
  await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
  const tt = (await agent.post(`/contests/${c.id}/ticket-types`).send({ name: 'Standard', priceXaf: 1000 })).body.ticketType;
  await agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: true }).expect(200);
  const o = await request(app).post(`/public/contests/${c.slug}/ticket-orders`).send({ buyerName: 'Ada', phone: phone(), email: 'ada@exemple.cm', method: 'mtn_momo', items: [{ ticketTypeId: tt.id, quantity: 1 }] });
  await request(app).post(`/dev/mock-pay/ticket-orders/${o.body.reference}`).send({}).expect(200);
  const receipt = (await request(app).get(`/public/ticket-orders/${o.body.reference}`)).body;
  const sessions = (await agent.get(`/contests/${c.id}/voting-sessions`)).body.votingSessions;
  return { id: c.id as string, slug: c.slug as string, cands, ticketTypeId: tt.id as string, qr: receipt.tickets[0].qrPayload as string, sessionId: sessions[0].id as string };
}

describe('Authentification et protection des endpoints', () => {
  it('toutes les routes privées refusent un visiteur non connecté (401)', async () => {
    const id = randomUUID();
    const routes: Array<[string, string]> = [
      ['get', '/contests'], ['post', '/contests'], ['get', `/contests/${id}`], ['patch', `/contests/${id}`],
      ['get', `/contests/${id}/candidates`], ['get', `/contests/${id}/orders`], ['get', `/contests/${id}/results.csv`],
      ['get', `/contests/${id}/website`], ['post', `/contests/${id}/website/publish`], ['get', `/contests/${id}/voting-sessions`],
      ['get', `/contests/${id}/ticketing`], ['post', `/contests/${id}/tickets/check-in`], ['get', `/contests/${id}/ticket-sales.csv`],
      ['get', '/finance/summary'], ['get', `/finance/events/${id}`], ['get', '/me/balance'], ['get', '/me/kyc'], ['post', '/payouts'],
      ['get', '/admin/overview'], ['get', '/admin/transactions'], ['get', '/admin/users'], ['patch', '/admin/settings/commission_rate_bps'],
      ['get', '/catalog/event-types'], ['get', '/auth/sessions'],
    ];
    for (const [m, path] of routes) {
      const r = await (request(app) as any)[m](path).send({});
      expect([401], `${m.toUpperCase()} ${path} → ${r.status}`).toContain(r.status);
    }
  });

  it('un jeton forgé ou altéré est refusé', async () => {
    const forged = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.';
    expect((await request(app).get('/contests').set('Cookie', `access_token=${forged}`)).status).toBe(401);
    expect((await request(app).get('/contests').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
  });

  it('connexion : un compte inconnu coûte un vrai calcul bcrypt (pas de fuite par le temps de réponse)', async () => {
    const spy = vi.spyOn(bcrypt, 'compare');
    try {
      const r = await request(app).post('/auth/login').send({ email: `inconnu-${rnd()}@test.cm`, password: 'Motdepasse1' });
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('bad_credentials');
      const hash = String(spy.mock.calls.at(-1)?.[1]);
      expect(hash).toMatch(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/);       // hachage bien formé : bcrypt fait tout le calcul
      expect(bcrypt.getRounds(hash)).toBe(Number(process.env.BCRYPT_COST ?? 12));
    } finally { spy.mockRestore(); }
  });

  it('un compte suspendu perd l’accès immédiatement', async () => {
    const u = await signup('suspendu');
    expect((await u.agent.get('/contests')).status).toBe(200);
    await q(`UPDATE users SET account_status = 'suspended', account_status_reason = 'test sécurité' WHERE id = $1`, [u.userId]);
    expect([401, 403]).toContain((await u.agent.get('/contests')).status);
  });
});

describe('Isolation des données entre organisateurs', () => {
  it('un organisateur ne voit ni ne modifie rien de l’événement d’un autre', async () => {
    const a = await signup('a'); const b = await signup('b');
    const ev = await fullEvent(a.agent);
    const reads = [
      `/contests/${ev.id}`, `/contests/${ev.id}/candidates`, `/contests/${ev.id}/orders`, `/contests/${ev.id}/results`,
      `/contests/${ev.id}/results.csv`, `/contests/${ev.id}/dashboard`, `/contests/${ev.id}/stats`, `/contests/${ev.id}/members`,
      `/contests/${ev.id}/website`, `/contests/${ev.id}/media`, `/contests/${ev.id}/voting-sessions`, `/contests/${ev.id}/categories`,
      `/contests/${ev.id}/ticketing`, `/contests/${ev.id}/ticket-types`, `/contests/${ev.id}/ticket-orders`, `/contests/${ev.id}/ticket-sales.csv`,
      `/contests/${ev.id}/ticketing/summary`, `/contests/${ev.id}/tickets/check-ins`, `/finance/events/${ev.id}`, `/finance/events/${ev.id}/history`,
    ];
    for (const path of reads) {
      const r = await b.agent.get(path);
      expect([403, 404], `GET ${path} → ${r.status}`).toContain(r.status);
      expect(JSON.stringify(r.body)).not.toContain('Ada');
    }
    const writes: Array<[string, string, object]> = [
      ['patch', `/contests/${ev.id}`, { name: 'Piraté' }],
      ['post', `/contests/${ev.id}/candidates`, { name: 'Intrus' }],
      ['patch', `/contests/${ev.id}/candidates/${ev.cands[0].id}`, { name: 'Intrus' }],
      ['post', `/contests/${ev.id}/actions/close`, {}],
      ['delete', `/contests/${ev.id}`, {}],
      ['post', `/contests/${ev.id}/website/publish`, {}],
      ['patch', `/contests/${ev.id}/ticketing`, { enabled: false }],
      ['patch', `/contests/${ev.id}/ticket-types/${ev.ticketTypeId}`, { priceXaf: 1 }],
      ['patch', `/contests/${ev.id}/voting-sessions/${ev.sessionId}`, { votePriceXaf: 100000 }],
      ['post', `/contests/${ev.id}/members/invite`, { role: 'manager' }],
      ['post', `/contests/${ev.id}/tickets/check-in`, { qrToken: ev.qr }],
    ];
    for (const [m, path, body] of writes) {
      const r = await (b.agent as any)[m](path).send(body);
      expect([403, 404], `${m.toUpperCase()} ${path} → ${r.status}`).toContain(r.status);
    }
    // Rien n'a bougé.
    const c = (await q('SELECT name, status, ticketing_enabled FROM contests WHERE id = $1', [ev.id])).rows[0];
    expect(c).toEqual(expect.objectContaining({ status: 'active', ticketing_enabled: true }));
    expect(c.name).not.toBe('Piraté');
    const t = (await q(`SELECT t.status FROM tickets t WHERE t.qr_token_hash = digest($1, 'sha256')`, [ev.qr])).rows[0];
    expect(t.status).not.toBe('checked_in');
    // B ne voit pas l'événement de A dans sa liste ni dans ses finances.
    expect(((await b.agent.get('/contests')).body.contests as any[]).some((x) => x.id === ev.id)).toBe(false);
    expect(((await b.agent.get('/finance/summary')).body.events as any[]).some((x) => x.id === ev.id)).toBe(false);
  });

  it('un QR code valide pour l’événement A est refusé au contrôle de l’événement B du même organisateur', async () => {
    const a = await signup('qr');
    const ev1 = await fullEvent(a.agent);
    const ev2 = await fullEvent(a.agent);
    const r = await a.agent.post(`/contests/${ev2.id}/tickets/check-in`).send({ qrToken: ev1.qr });
    expect(r.status).toBe(404);
    expect((await a.agent.post(`/contests/${ev1.id}/tickets/check-in`).send({ qrToken: ev1.qr })).status).toBe(200);
  });

  it('rôles d’équipe : l’observateur lit sans modifier, le gestionnaire ne voit pas l’argent', async () => {
    const owner = await signup('owner'); const viewer = await signup('viewer'); const manager = await signup('manager');
    const ev = await fullEvent(owner.agent);
    for (const [u, role] of [[viewer, 'viewer'], [manager, 'manager']] as const) {
      const inv = await owner.agent.post(`/contests/${ev.id}/members/invite`).send({ role });
      await u.agent.post('/contests/invitations/accept').send({ token: inv.body.inviteToken }).expect(200);
    }
    expect((await viewer.agent.get(`/contests/${ev.id}/candidates`)).status).toBe(200);
    expect((await viewer.agent.post(`/contests/${ev.id}/candidates`).send({ name: 'X' })).status).toBe(403);
    expect((await viewer.agent.post(`/contests/${ev.id}/tickets/check-in`).send({ qrToken: ev.qr })).status).toBe(403);
    expect((await manager.agent.get(`/finance/events/${ev.id}`)).status).toBe(403);
    expect((await manager.agent.post(`/contests/${ev.id}/actions/close`)).status).toBe(403);
    expect((await manager.agent.post(`/contests/${ev.id}/website/publish`)).status).toBe(403);
    const dash = (await manager.agent.get(`/contests/${ev.id}/dashboard`)).body.dashboard;
    expect(dash.netXaf).toBeUndefined();
    // Le gestionnaire peut contrôler les billets (rôle prévu pour l'accueil).
    expect((await manager.agent.post(`/contests/${ev.id}/tickets/check-in`).send({ qrToken: ev.qr })).status).toBe(200);
  });

  it('administration : chaque rôle d’équipe est limité à sa matrice de permissions', async () => {
    const mod = await signup('moderator');
    await q(`UPDATE users SET role = 'admin', staff_role = 'moderator' WHERE id = $1`, [mod.userId]);
    expect((await mod.agent.get('/admin/events')).status).toBe(200);
    expect((await mod.agent.get('/admin/transactions')).status).toBe(403);
    expect((await mod.agent.patch('/admin/settings/commission_rate_bps').send({ value: 1 })).status).toBe(403);
    const support = await signup('support');
    await q(`UPDATE users SET role = 'admin', staff_role = 'support' WHERE id = $1`, [support.userId]);
    expect((await support.agent.get('/admin/kyc')).status).toBe(403);
    expect((await support.agent.patch(`/admin/users/${mod.userId}/staff-role`).send({ staffRole: 'super_admin' })).status).toBe(403);
  });
});

describe('Validation des entrées et injections', () => {
  it('les identifiants mal formés sont refusés proprement (400/404), jamais une erreur 500', async () => {
    const a = await signup('ids');
    for (const path of ["/contests/1' OR '1'='1", '/contests/../../etc/passwd', '/contests/%00', `/contests/${randomUUID()}`, "/finance/events/1;DROP TABLE users"]) {
      const r = await a.agent.get(path);
      expect([400, 404], `${path} → ${r.status}`).toContain(r.status);
    }
    for (const ref of ["VT-' OR 1=1 --", 'TK-%27%3B', '../../admin']) {
      expect([400, 404]).toContain((await request(app).get(`/public/orders/${encodeURIComponent(ref)}`)).status);
      expect([400, 404]).toContain((await request(app).get(`/public/ticket-orders/${encodeURIComponent(ref)}`)).status);
    }
  });

  it('injection SQL dans la recherche publique et l’administration : traitée comme du texte', async () => {
    const payloads = ["' OR 1=1 --", "'; DROP TABLE contests; --", '%_\\', "\\' UNION SELECT password_hash FROM users --"];
    for (const p of payloads) {
      const r = await request(app).get('/public/events').query({ q: p });
      expect(r.status, p).toBe(200);
      expect(r.body.events).toEqual([]);
    }
    const admin = await signup('sa');
    await q(`UPDATE users SET role = 'admin', staff_role = 'super_admin' WHERE id = $1`, [admin.userId]);
    for (const p of payloads) {
      for (const path of ['/admin/users', '/admin/transactions', '/admin/events', '/admin/contests']) {
        const r = await admin.agent.get(path).query({ q: p });
        expect([200, 400], `${path}?q=${p} → ${r.status}`).toContain(r.status);
        expect(JSON.stringify(r.body)).not.toMatch(/\$2[aby]\$/);       // aucun hash bcrypt divulgué
      }
    }
    expect((await q('SELECT count(*)::int AS n FROM contests')).rows[0].n).toBeGreaterThan(0);
  });

  it('le contenu saisi (XSS) est stocké tel quel et n’est jamais interprété par l’API ; champs inconnus et tailles excessives refusés', async () => {
    const a = await signup('xss');
    const xss = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    const c = await a.agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'R', description: xss });
    expect(c.status).toBe(201);
    expect((await a.agent.get(`/contests/${c.body.contest.id}`)).headers['content-type']).toMatch(/application\/json/);
    expect((await a.agent.post('/contests').send({ name: 'x'.repeat(5000), rules: 'R' })).status).toBe(400);
    expect((await a.agent.post('/contests').send({ name: 'Gala', voteType: 'paid', votePriceXaf: 10 })).status).toBe(400);
    expect((await a.agent.post('/contests').send({ name: 'Gala', voteType: 'paid', votePriceXaf: -100 })).status).toBe(400);
    const big = await a.agent.post('/contests').set('content-type', 'application/json').send(JSON.stringify({ name: 'G', rules: 'x'.repeat(200_000) }));
    expect(big.status).toBe(413);
    // Assignation de masse : un champ réservé n'est jamais pris en compte.
    await a.agent.patch(`/contests/${c.body.contest.id}`).send({ ownerId: randomUUID(), status: 'active', ticketingEnabled: true });
    const row = (await q('SELECT owner_id, status, ticketing_enabled FROM contests WHERE id = $1', [c.body.contest.id])).rows[0];
    expect(row).toEqual({ owner_id: a.userId, status: 'draft', ticketing_enabled: false });
    // Pas de promotion en administrateur via le profil.
    await a.agent.patch('/me/profile').send({ role: 'admin', staffRole: 'super_admin' });
    expect((await q('SELECT role, staff_role FROM users WHERE id = $1', [a.userId])).rows[0]).toEqual({ role: 'creator', staff_role: null });
  });
});

describe('Sécurité des paiements', () => {
  it('le prix vient du serveur ; montants envoyés par le client ignorés ; webhook non signé refusé ; aucune double confirmation', async () => {
    const a = await signup('pay');
    const ev = await fullEvent(a.agent);
    const o = await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: ev.cands[0].id, quantity: 3 }], totalXaf: 1, subtotalXaf: 1, priceXaf: 1 });
    expect(o.status).toBe(201);
    expect(o.body.subtotalXaf).toBe(300);
    const t = await request(app).post(`/public/contests/${ev.slug}/ticket-orders`).send({ buyerName: 'Z', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: ev.ticketTypeId, quantity: 2, unitPriceXaf: 1 }], totalXaf: 1 });
    expect(t.status).toBe(201);
    expect(t.body.subtotalXaf ?? 2000).toBe(2000);

    // Webhooks sans signature / signature fausse : refusés, commande toujours en attente.
    const unsigned = await request(app).post('/webhooks/payments/mock').set('content-type', 'application/json').send(JSON.stringify({ reference: o.body.reference, status: 'succeeded' }));
    expect([400, 401]).toContain(unsigned.status);
    const forged = await request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json').set('MercyPay-Signature', 't=1,v1=00').send('{"id":"evt_x","type":"payment.succeeded","data":{}}');
    expect([400, 401, 503]).toContain(forged.status);
    expect((await request(app).get(`/public/orders/${o.body.reference}`)).body.order.status).toBe('pending');

    // Confirmation, puis rejeu : votes comptés une seule fois.
    await request(app).post(`/dev/mock-pay/orders/${o.body.reference}`).send({}).expect(200);
    await request(app).post(`/dev/mock-pay/orders/${o.body.reference}`).send({}).expect(200);
    const n = (await q('SELECT sum(v.quantity)::int AS n FROM votes v JOIN vote_orders x ON x.id = v.order_id WHERE x.reference = $1', [o.body.reference])).rows[0].n;
    expect(n).toBe(3);

    // La base elle-même refuse une confirmation sans paiement réussi du bon montant.
    const t2 = await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: ev.cands[0].id, quantity: 1 }] });
    await expect(q(`UPDATE vote_orders SET status = 'confirmed' WHERE reference = $1`, [t2.body.reference])).rejects.toThrow(/paiement/);
    await expect(q(`UPDATE ticket_orders SET status = 'confirmed' WHERE reference = $1`, [t.body.reference])).rejects.toThrow(/paiement/i);
  });
});

describe('QR codes et données personnelles', () => {
  it('QR : jeton aléatoire de 256 bits, empreinte SHA-256 en base, introuvable sans la référence ; référence de commande imprévisible', async () => {
    const a = await signup('qrsec');
    const ev = await fullEvent(a.agent);
    expect(ev.qr).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    const row = (await q(`SELECT o.reference FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE t.qr_token_hash = digest($1, 'sha256')`, [ev.qr])).rows[0];
    expect(row.reference).toMatch(/^TK-[0-9A-F]{32}$/);
    // Un QR légèrement modifié ne correspond à rien.
    const tampered = ev.qr.slice(0, -1) + (ev.qr.endsWith('A') ? 'B' : 'A');
    expect((await a.agent.post(`/contests/${ev.id}/tickets/check-in`).send({ qrToken: tampered })).status).toBe(404);
  });

  it('les réponses publiques ne divulguent ni téléphone, ni email, ni hash, ni mot de passe d’accès', async () => {
    const a = await signup('pii');
    const ev = await fullEvent(a.agent);
    const voter = phone();
    const o = await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method: 'mtn_momo', phone: voter, choices: [{ candidateId: ev.cands[0].id, quantity: 1 }] });
    await request(app).post(`/dev/mock-pay/orders/${o.body.reference}`).send({}).expect(200);
    const tk = (await q('SELECT reference FROM ticket_orders WHERE contest_id = $1', [ev.id])).rows[0].reference;
    const publicBodies = [
      (await request(app).get(`/public/contests/${ev.slug}`)).body, (await request(app).get(`/public/contests/${ev.slug}/site`)).body,
      (await request(app).get(`/public/contests/${ev.slug}/results`)).body, (await request(app).get(`/public/orders/${o.body.reference}`)).body,
      (await request(app).get(`/public/ticket-orders/${tk}`)).body, (await request(app).get('/public/events').query({ q: ev.slug })).body,
    ].map((b) => JSON.stringify(b));
    for (const s of publicBodies) {
      expect(s).not.toContain(voter);
      expect(s).not.toContain('ada@exemple.cm');
      expect(s).not.toMatch(/password|_hash|\$2[aby]\$|owner_?id|ownerId/i);
    }
    // En base : numéro du votant uniquement haché + masqué.
    const vo = (await q('SELECT voter_phone_hash, voter_phone_masked FROM vote_orders WHERE reference = $1', [o.body.reference])).rows[0];
    expect(String(vo.voter_phone_masked)).not.toContain(voter.slice(2, 7));
    expect(vo.voter_phone_hash).toBeTruthy();
    // L'organisateur voit le numéro masqué, jamais en clair.
    expect(JSON.stringify((await a.agent.get(`/contests/${ev.id}/orders`)).body)).not.toContain(voter);
  });
});

describe('Journalisation des opérations sensibles (migration 032)', () => {
  it('statut, tarif, mini-site, équipe, billetterie et sessions de vote sont journalisés avec leur auteur, sans secret', async () => {
    const a = await signup('audit');
    const c = (await a.agent.post('/contests').send({ name: `Audit ${rnd()}`, rules: 'R', voteType: 'paid', votePriceXaf: 100, accessPassword: 'secret-1234' })).body.contest;
    await a.agent.post(`/contests/${c.id}/candidates`).send([{ name: 'A' }, { name: 'B' }]);
    await a.agent.patch(`/contests/${c.id}`).send({ votePriceXaf: 200 }).expect(200);
    await a.agent.get(`/contests/${c.id}/website`).expect(200);
    await a.agent.post(`/contests/${c.id}/website/publish`).expect(200);
    const act = await a.agent.post(`/contests/${c.id}/actions/activate`);
    expect(act.status, JSON.stringify(act.body)).toBe(200);
    const tt = (await a.agent.post(`/contests/${c.id}/ticket-types`).send({ name: 'Std', priceXaf: 1000 })).body.ticketType;
    await a.agent.patch(`/contests/${c.id}/ticket-types/${tt.id}`).send({ priceXaf: 1500 }).expect(200);
    await a.agent.post(`/contests/${c.id}/members/invite`).send({ role: 'viewer' }).expect(201);
    const sid = (await a.agent.get(`/contests/${c.id}/voting-sessions`)).body.votingSessions[0].id;
    await a.agent.post(`/contests/${c.id}/voting-sessions/${sid}/actions/pause`).expect(200);
    await a.agent.post(`/contests/${c.id}/actions/close`).expect(200);
    await q(`UPDATE contests SET payout_frozen_at = now(), payout_frozen_reason = 'test' WHERE id = $1`, [c.id]);

    const logs = (await q(
      `SELECT action, actor_user_id, before_data, after_data FROM audit_logs
        WHERE object_id = $1 OR object_id = $2 OR object_id = $3 OR (object_type = 'contest_members' AND after_data->>'contest_id' = $1)
        ORDER BY created_at`, [c.id, tt.id, sid])).rows;
    const actions = logs.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining([
      'contest.voting_terms_changed', 'website.publication_changed', 'contest.status_changed', 'ticket_type.updated',
      'team.member_added', 'voting_session.updated', 'update.contests',
    ]));
    expect(logs.filter((l) => l.action !== 'update.contests').every((l) => l.actor_user_id === a.userId)).toBe(true);
    const all = JSON.stringify(logs);
    expect(all).not.toMatch(/access_password_hash|password_hash|invite_token_hash|\$2[aby]\$/);
    // Le journal reste immuable.
    await expect(q(`DELETE FROM audit_logs WHERE object_id = $1`, [c.id])).rejects.toThrow(/immuable/);

    // Changement de rôle d'équipe VOTALLY : ni hash ni secret TOTP dans le journal.
    await q(`UPDATE users SET role = 'admin', staff_role = 'support' WHERE id = $1`, [a.userId]);
    const u = (await q(`SELECT before_data, after_data FROM audit_logs WHERE object_type = 'users' AND object_id = $1 ORDER BY created_at DESC LIMIT 1`, [a.userId])).rows[0];
    expect(u.after_data.staff_role).toBe('support');
    expect(JSON.stringify(u)).not.toMatch(/password_hash|totp_secret_enc|\$2[aby]\$/);
  });
});
