import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';
import { LOGIN_ATTEMPTS, EVENT_ACCESS_ATTEMPTS, PASSWORD_CONFIRM_ATTEMPTS, clearAttempts } from '../src/attempts';
import { email as mailer } from '../src/providers';

/** Corrections du test d'intrusion (31/12/2026) : essais ratés limités par cible, changement de coordonnées protégé. */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
afterAll(async () => { await pool.end(); });

async function signup() {
  const agent = request.agent(app), email = `intr-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Compte', acceptTerms: true });
  const v = await agent.post('/auth/verify').send({ email, code: r.body.devCode });
  return { agent, email, id: v.body.user.id as string };
}
async function event(agent: request.Agent, extra = {}) {
  const c = (await agent.post('/contests').send({ name: `Ev ${rnd()}`, rules: 'R', voteType: 'paid', votePriceXaf: 100, ...extra })).body.contest;
  await agent.post(`/contests/${c.id}/candidates`).send([{ name: 'A' }, { name: 'B' }]);
  await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
  return c as { id: string; slug: string };
}
const login = (email: string, password: string) => request(app).post('/auth/login').send({ email, password });

describe('Essais de mot de passe sur un compte', () => {
  it('bloqués après la limite, même simultanés, sans révéler si le compte existe ; débloqués par une réinitialisation', async () => {
    const a = await signup(), unknown = `inconnu-${rnd()}@test.cm`;
    for (const target of [a.email, unknown]) {
      const codes = (await Promise.all(Array.from({ length: LOGIN_ATTEMPTS + 3 }, () => login(target, 'faux')))).map((r) => r.status);
      expect(codes.filter((s) => s === 401)).toHaveLength(LOGIN_ATTEMPTS);
      expect(codes.filter((s) => s === 429)).toHaveLength(3);
    }
    const locked = await login(a.email, 'Motdepasse1');
    expect(locked.status).toBe(429);
    expect(locked.body.error.retryAfter).toBeGreaterThan(0);
    const f = await request(app).post('/auth/password/forgot').send({ email: a.email });
    await request(app).post('/auth/password/reset').send({ email: a.email, code: f.body.devCode, newPassword: 'Nouveau123' }).expect(200);
    await login(a.email, 'Nouveau123').expect(200);
  }, 60_000);

  it('une connexion réussie remet le compteur à zéro', async () => {
    const a = await signup();
    for (let i = 0; i < 3; i++) await login(a.email, 'faux').expect(401);
    await login(a.email, 'Motdepasse1').expect(200);
    expect((await Promise.all(Array.from({ length: LOGIN_ATTEMPTS }, () => login(a.email, 'faux')))).every((r) => r.status === 401)).toBe(true);
  }, 60_000);
});

describe('Accès à un événement', () => {
  it('mot de passe d’un événement privé : essais ratés limités, visites normales jamais comptées', async () => {
    const o = await signup(), c = await event(o.agent, { visibility: 'private', accessPassword: 'secret-1234' });
    const get = (p?: string) => { const r = request(app).get(`/public/contests/${c.slug}`); return p ? r.set('x-contest-password', p) : r; };
    for (let i = 0; i < EVENT_ACCESS_ATTEMPTS + 5; i++) { await get().expect(401); if (i % 5 === 0) await get('secret-1234').expect(200); }
    for (let i = 0; i < EVENT_ACCESS_ATTEMPTS; i++) await get('faux').expect(401);
    await get('faux').expect(429);
    await clearAttempts('event-password', `${c.id}:::ffff:127.0.0.1`);
  }, 60_000);

  it('un invité saisit le mot de passe : accès à cet événement seulement, retiré si le mot de passe change', async () => {
    const o = await signup(), c = await event(o.agent, { visibility: 'private', accessPassword: 'secret-1234', voteType: 'mixed' });
    const other = await event(o.agent, { visibility: 'private', accessPassword: 'autre-1234' });
    const guest = request.agent(app), url = `/public/contests/${c.slug}`;
    const wrong = await guest.post(`${url}/access`).send({ password: 'faux' });
    expect(wrong.status).toBe(403); expect(wrong.headers['set-cookie']).toBeUndefined();
    const ok = await guest.post(`${url}/access`).send({ password: 'secret-1234' }).expect(200);
    expect(ok.headers['set-cookie'][0]).toMatch(/HttpOnly.*SameSite=Lax/);
    const page = await guest.get(url).expect(200);
    await guest.get(`${url}/results`).expect(200);
    await guest.post(`${url}/votes/free`).send({ phone: phone(), choices: [{ candidateId: page.body.candidates[0].id, quantity: 1 }] }).expect(201);
    const tt = (await o.agent.post(`/contests/${c.id}/ticket-types`).send({ name: 'Libre', priceXaf: 0 })).body.ticketType;
    await o.agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: true }).expect(200);
    await guest.post(`${url}/ticket-orders`).send({ buyerName: 'Ada', phone: phone(), items: [{ ticketTypeId: tt.id, quantity: 1 }] }).expect(201);
    await request(app).get(url).expect(401);
    // Le cookie d'un événement, même renommé, n'ouvre ni un autre événement ni un compte.
    const token = ok.headers['set-cookie'][0].split(';')[0].split('=')[1];
    await request(app).get(`/public/contests/${other.slug}`).set('Cookie', `votally_event_${other.slug}=${token}`).expect(401);
    await request(app).get('/auth/me').set('Cookie', `votally_session=${token}`).expect(401);
    await o.agent.patch(`/contests/${c.id}`).send({ visibility: 'private', accessPassword: 'nouveau-1234' }).expect(200);
    await guest.get(url).expect(401);
  }, 60_000);

  it('code d’accès de billets : devinettes limitées sur la liste, le devis et la commande ; les offres publiques restent en vente', async () => {
    const o = await signup(), c = await event(o.agent);
    const mk = async (b: object) => (await o.agent.post(`/contests/${c.id}/ticket-types`).send(b)).body.ticketType.id as string;
    const pub = await mk({ name: 'Standard', priceXaf: 1000 });
    const secret = await mk({ name: 'Presse', priceXaf: 1000, visibility: 'code', accessCode: 'PRESSE2026' });
    await o.agent.patch(`/contests/${c.id}/ticketing`).send({ enabled: true }).expect(200);
    const base = `/public/contests/${c.slug}`;
    const quote = (id: string, accessCode?: string) => request(app).post(`${base}/ticket-quote`).send({ items: [{ ticketTypeId: id, quantity: 1 }], accessCode });
    for (let i = 0; i < 5; i++) await quote(secret, 'PRESSE2026').expect(200);
    for (let i = 0; i < 30; i++) await quote(pub, 'FAUX').expect(200);          // code inutile : pas un essai
    for (let i = 0; i < EVENT_ACCESS_ATTEMPTS - 2; i++) await request(app).get(`${base}/ticket-types?code=AAA${i}`).expect(200);
    await quote(secret, 'FAUX').expect(400);
    await request(app).post(`${base}/ticket-orders`).send({ buyerName: 'Ada', phone: phone(), method: 'mtn_momo', accessCode: 'FAUX', items: [{ ticketTypeId: secret, quantity: 1 }] }).expect(400);
    await request(app).get(`${base}/ticket-types?code=PRESSE2026`).expect(429);
    await quote(secret, 'PRESSE2026').expect(429);
    await quote(pub, 'FAUX').expect(200);
    await request(app).get(`${base}/ticket-types`).expect(200);
  }, 60_000);
});

describe('Coordonnées du compte', () => {
  it('le mot de passe actuel est exigé, ses essais sont limités, l’ancienne adresse est prévenue', async () => {
    const a = await signup(), target = `neuf-${rnd()}@test.cm`;
    const ask = (currentPassword?: string) => a.agent.post('/me/contacts/challenge').send({ channel: 'email', target, currentPassword });
    expect((await ask()).body.error.code).toBe('password_confirmation_required');
    expect((await ask('faux')).body.error.code).toBe('password_confirmation_invalid');
    const send = vi.spyOn(mailer, 'send');
    const ch = await ask('Motdepasse1'); expect(ch.status).toBe(200);
    await a.agent.post('/me/contacts/verify').send({ challenge: ch.body.challenge, code: ch.body.devCode }).expect(200);
    expect((await q('SELECT email FROM users WHERE id = $1', [a.id])).rows[0].email).toBe(target);
    expect(send.mock.calls.map((c) => c[0].to)).toEqual([target, a.email]);
    send.mockRestore();
    for (let i = 0; i < PASSWORD_CONFIRM_ATTEMPTS - 1; i++) expect((await ask('faux')).status).toBe(403);
    expect((await ask('Motdepasse1')).status).toBe(429);
  }, 60_000);
});
