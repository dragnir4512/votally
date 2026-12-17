import request from 'supertest';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

/**
 * Refonte UX/UI (captures 3 et 6) :
 *  - mot de passe de 8 caractères minimum, même règle à l'inscription et à la réinitialisation ;
 *  - délai avant un nouveau code renvoyé au client (retryAfter) ;
 *  - numéros de retrait principal et secondaire, vérifiés par code, vérification remise à zéro à chaque modification,
 *    retrait refusé vers un numéro non vérifié, numéro figé sur le retrait.
 */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 8);
afterAll(async () => { await pool.end(); });
const ageCodes = (purpose: string) => q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE purpose = $1`, [purpose]);

async function signup(role: 'creator' | 'admin' = 'creator') {
  const agent = request.agent(app);
  const email = `rf${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Abcdef12', fullName: 'Refonte Test', acceptTerms: true });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const v = await agent.post('/auth/verify').send({ email, code: r.body.devCode });
  const userId = v.body.user.id as string;
  if (role === 'admin') await q(`UPDATE users SET role = 'admin' WHERE id = $1`, [userId]);
  return { agent, userId, email };
}

describe('Mot de passe et délai des codes', () => {
  it('accepte 8 caractères, refuse 7, et applique la même règle à la réinitialisation', async () => {
    expect((await request(app).post('/auth/register').send({ email: `p8${rnd()}@test.cm`, password: 'Abcdef12', fullName: 'Huit', acceptTerms: true })).status).toBe(201);
    const short = await request(app).post('/auth/register').send({ email: `p7${rnd()}@test.cm`, password: 'Abcde12', fullName: 'Sept', acceptTerms: true });
    expect(short.status).toBe(400);
    expect(short.body.error.message).toContain('8 caractères minimum');
    const u = await signup();
    await ageCodes('password_reset');
    const forgot = await request(app).post('/auth/password/forgot').send({ email: u.email });
    expect(forgot.body.retryAfter).toBe(60);
    expect((await request(app).post('/auth/password/reset').send({ email: u.email, code: forgot.body.devCode, newPassword: 'Abcde12' })).status).toBe(400);
    expect((await request(app).post('/auth/password/reset').send({ email: u.email, code: forgot.body.devCode, newPassword: 'Nouveau8' })).status).toBe(200);
  });

  it('indique le délai restant quand un code est redemandé trop tôt', async () => {
    const agent = request.agent(app);
    const email = `cd${rnd()}@test.cm`;
    const r = await agent.post('/auth/register').send({ email, password: 'Abcdef12', fullName: 'Délai', acceptTerms: true });
    expect(r.body.retryAfter).toBe(60);
    await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
    const login = await request(app).post('/auth/login').send({ email, password: 'Abcdef12' });
    const first = await request(app).post('/auth/login/send-code').send({ challenge: login.body.challenge, channel: 'email' });
    expect(first.status).toBe(200);
    expect(first.body.retryAfter).toBe(60);
    const again = await request(app).post('/auth/login/send-code').send({ challenge: login.body.challenge, channel: 'email' });
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe('otp_throttled');
    expect(again.body.error.retryAfter).toBeGreaterThan(0);
    expect(again.body.error.retryAfter).toBeLessThanOrEqual(60);
    expect(again.headers['retry-after']).toBe(String(again.body.error.retryAfter));
    expect(again.body.error.message).toMatch(/dans \d+ s/);
  });
});

async function approvedCreator() {
  const creator = await signup(); const admin = await signup('admin');
  const png = await sharp({ create: { width: 800, height: 500, channels: 3, background: '#335599' } }).png().toBuffer();
  const doc = await creator.agent.post('/me/kyc/documents?kind=id').set('content-type', 'image/png').send(png);
  const phone = '6' + String(Math.floor(70_000_000 + Math.random() * 9_999_999));
  const k = await creator.agent.post('/me/kyc').send({ type: 'individual', legalName: 'Refonte Retrait', idDocumentType: 'cni', idDocumentKey: doc.body.key,
    payoutMethod: 'mtn_momo', payoutPhone: phone, payoutAccountName: 'REFONTE RETRAIT' });
  expect(k.status, JSON.stringify(k.body)).toBe(201);
  await admin.agent.post(`/admin/kyc/${k.body.kyc.id}/approve`).send({ nameChecked: true }).expect(200);
  return { ...creator, phone };
}
async function verify(agent: request.Agent, slot: 'primary' | 'secondary') {
  await ageCodes('payout_destination');
  const ch = await agent.post(`/me/payout-destinations/${slot}/challenge`).send({});
  expect(ch.status, JSON.stringify(ch.body)).toBe(200);
  return agent.post(`/me/payout-destinations/${slot}/verify`).send({ challenge: ch.body.challenge, code: ch.body.devCode });
}
describe('Numéros de retrait vérifiés par code', () => {
  it('crée le numéro principal à partir du dossier, non vérifié, puis le vérifie par SMS au numéro lui-même', async () => {
    const c = await approvedCreator();
    const list = (await c.agent.get('/me/payout-destinations')).body.destinations;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ slot: 'primary', method: 'mtn_momo', verified: false });
    expect(JSON.stringify(list)).not.toContain(c.phone.slice(1, 7));             // numéro masqué
    const bad = await c.agent.post('/me/payout-destinations/primary/challenge').send({});
    expect((await c.agent.post('/me/payout-destinations/primary/verify').send({ challenge: bad.body.challenge, code: '000000' })).body.error.code).toBe('invalid_code');
    expect((await c.agent.get('/me/payout-destinations')).body.destinations[0].verified).toBe(false);
    const ok = await verify(c.agent, 'primary');
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.destination.verified).toBe(true);
  });

  it('ajoute un numéro secondaire indépendant et remet la vérification à zéro à chaque modification', async () => {
    const c = await approvedCreator();
    expect((await verify(c.agent, 'primary')).status).toBe(200);
    const same = await c.agent.put('/me/payout-destinations/secondary').send({ method: 'mtn_momo', phone: c.phone });
    expect(same.body.error.code).toBe('destination_duplicate');
    const sec = await c.agent.put('/me/payout-destinations/secondary').send({ method: 'orange_money', phone: '699111222', accountName: 'Refonte Retrait' });
    expect(sec.status, JSON.stringify(sec.body)).toBe(200);
    expect(sec.body.destination).toMatchObject({ slot: 'secondary', method: 'orange_money', verified: false });
    expect((await verify(c.agent, 'secondary')).body.destination.verified).toBe(true);
    // Le principal reste vérifié : les deux vérifications sont indépendantes.
    let all = (await c.agent.get('/me/payout-destinations')).body.destinations;
    expect(all.map((d: any) => [d.slot, d.verified])).toEqual([['primary', true], ['secondary', true]]);
    // Modification du numéro principal : nouvelle vérification obligatoire.
    await c.agent.put('/me/payout-destinations/primary').send({ method: 'mtn_momo', phone: '677555444' }).expect(200);
    all = (await c.agent.get('/me/payout-destinations')).body.destinations;
    expect(all.map((d: any) => [d.slot, d.verified])).toEqual([['primary', false], ['secondary', true]]);
    // Code demandé pour l'ancien numéro, puis numéro changé avant validation : le code ne vérifie rien.
    await ageCodes('payout_destination');
    const ch = await c.agent.post('/me/payout-destinations/primary/challenge').send({});
    await c.agent.put('/me/payout-destinations/primary').send({ method: 'mtn_momo', phone: '677555445' }).expect(200);
    const stale = await c.agent.post('/me/payout-destinations/primary/verify').send({ challenge: ch.body.challenge, code: ch.body.devCode });
    expect(stale.body.error.code).toBe('destination_changed');
    // La base elle-même refuse un « vérifié » à la création.
    const forced = await q(`INSERT INTO payout_destinations (user_id, slot, method, payout_phone, account_name, verified_at, deleted_at)
                            VALUES ($1, 'secondary', 'mtn_momo', '+237677000999', 'X Y', now(), now()) RETURNING verified_at`, [c.userId]);
    expect(forced.rows[0].verified_at).toBeNull();
    // Suppression du secondaire (douce : les retraits passés gardent leur référence).
    await c.agent.delete('/me/payout-destinations/secondary').expect(200);
    expect((await c.agent.get('/me/payout-destinations')).body.destinations).toHaveLength(1);
  });

  it('refuse un code de retrait vers un numéro non vérifié et fige le numéro choisi sur le retrait', async () => {
    const c = await approvedCreator();
    expect((await c.agent.post('/payouts/otp').send({ amountXaf: 5000, channel: 'email' })).body.error.code).toBe('destination_required');
    await verify(c.agent, 'primary');
    await c.agent.put('/me/payout-destinations/secondary').send({ method: 'orange_money', phone: '699333444' }).expect(200);
    const secId = (await c.agent.get('/me/payout-destinations')).body.destinations[1].id;
    expect((await c.agent.post('/payouts/otp').send({ amountXaf: 5000, channel: 'email', destinationId: secId })).body.error.code).toBe('destination_unverified');
    await verify(c.agent, 'secondary');
    await ageCodes('payout');
    const otp = await c.agent.post('/payouts/otp').send({ amountXaf: 5000, channel: 'email', destinationId: secId });
    expect(otp.status, JSON.stringify(otp.body)).toBe(200);
    // Numéro modifié après l'envoi du code : la confirmation est refusée.
    await c.agent.put('/me/payout-destinations/secondary').send({ method: 'orange_money', phone: '699333445' }).expect(200);
    const r = await c.agent.post('/payouts').send({ amountXaf: 5000, code: otp.body.devCode, challenge: otp.body.challenge });
    expect(r.body.error.code).toBe('payout_details_changed');
  });
});
