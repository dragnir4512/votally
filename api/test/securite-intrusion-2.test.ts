import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';
import { CODES_PER_HOUR, CODE_CHECKS_PER_HOUR } from '../src/attempts';

/** Second test d'intrusion (31/12/2026) : équipe protégée du support, codes plafonnés par destinataire, export sans formule. */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
afterAll(async () => { await pool.end(); });

async function signup(staffRole?: string) {
  const agent = request.agent(app), email = `intr2-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Compte', acceptTerms: true });
  const v = await agent.post('/auth/verify').send({ email, code: r.body.devCode });
  const id = v.body.user.id as string;
  if (staffRole) await q(`UPDATE users SET role = 'admin', staff_role = $2 WHERE id = $1`, [id, staffRole]);
  return { agent, email, id };
}
/** Fait passer le délai d'une minute entre deux codes. */
const later = () => q(`UPDATE otp_codes SET created_at = created_at - interval '61 seconds' WHERE created_at > now() - interval '61 seconds'`);

describe('Comptes de l’équipe VOTALLY', () => {
  it('le support gère les organisateurs, jamais les membres de l’équipe', async () => {
    const [support, boss, other, creator] = await Promise.all([signup('support'), signup('super_admin'), signup('support'), signup()]);
    const reason = { reason: 'Essai de blocage' };
    for (const action of ['suspend', 'disable', 'reactivate']) {
      const r = await support.agent.post(`/admin/users/${boss.id}/${action}`).send(reason);
      expect([r.status, r.body.error.code]).toEqual([403, 'staff_protected']);
    }
    await support.agent.post(`/admin/users/${other.id}/suspend`).send(reason).expect(403);
    await boss.agent.get('/admin/me').expect(200);
    await support.agent.post(`/admin/users/${creator.id}/suspend`).send(reason).expect(200);
    await support.agent.post(`/admin/users/${creator.id}/reactivate`).send({}).expect(200);
    await boss.agent.post(`/admin/users/${other.id}/suspend`).send(reason).expect(200);
  });
});

describe('Codes à usage unique, par destinataire', () => {
  it('les envois sont plafonnés sans révéler que le compte existe', async () => {
    const a = await signup();
    let sent = 0; let last: request.Response | undefined;
    for (let i = 0; i < CODES_PER_HOUR + 3; i++) {
      await later();
      last = await request(app).post('/auth/password/forgot').send({ email: a.email });
      if (last.body.devCode) sent++;
    }
    expect(sent).toBe(CODES_PER_HOUR);
    const unknown = await request(app).post('/auth/password/forgot').send({ email: `inconnu-${rnd()}@test.cm` });
    expect([last!.status, last!.body]).toEqual([unknown.status, unknown.body]);
  });

  it('demander de nouveaux codes ne redonne pas des essais sans fin', async () => {
    const a = await signup();
    const attempt = (code: string) => request(app).post('/auth/password/reset').send({ email: a.email, code, newPassword: 'Nouveau123' });
    let code = '';
    for (let i = 0; i < CODE_CHECKS_PER_HOUR; i++) {
      if (i % 5 === 0) { await later(); code = (await request(app).post('/auth/password/forgot').send({ email: a.email })).body.devCode; }
      await attempt(code === '000000' ? '111111' : '000000').expect(400);
    }
    await later();
    code = (await request(app).post('/auth/password/forgot').send({ email: a.email })).body.devCode;
    const blocked = await attempt(code);
    expect([blocked.status, blocked.body.error.code]).toEqual([400, 'invalid_code']);
  });
});

it('export des résultats : un nom de candidat ne devient pas une formule de tableur', async () => {
  const a = await signup();
  const c = (await a.agent.post('/contests').send({ name: `Ev ${rnd()}`, rules: 'R' })).body.contest;
  await a.agent.post(`/contests/${c.id}/candidates`).send([{ name: '=HYPERLINK("http://x","y")' }, { name: '+1+1' }, { name: 'Normale' }]).expect(201);
  const csv = (await a.agent.get(`/contests/${c.id}/results.csv`).expect(200)).text;
  expect(csv).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
  expect(csv).toContain(`,'+1+1,`);
  expect(csv).toContain(',Normale,');
});
