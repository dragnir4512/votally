import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Défense CSRF et mini-sites : un vote, un achat ou une connexion envoyés depuis <slug>.<ROOT_DOMAIN> ou depuis un
 * domaine personnalisé VÉRIFIÉ passent par /api du site et portent cette origine : ils doivent être acceptés.
 * Toute autre origine reste refusée.
 */
process.env.ROOT_DOMAIN = 'votally.test';
const { createApp, isAllowedOrigin } = await import('../src/app');
const { pool, q } = await import('../src/db');
const app = createApp();
const domain = `vote-${randomBytes(4).toString('hex')}.example.cm`;
const pending = `attente-${randomBytes(4).toString('hex')}.example.cm`;

beforeAll(async () => {
  const agent = request.agent(app);
  const email = `orig-${randomBytes(4).toString('hex')}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Origines', acceptTerms: true });
  await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
  const c = (await agent.post('/contests').send({ name: 'Origines', rules: 'R', voteType: 'free' })).body.contest;
  const c2 = (await agent.post('/contests').send({ name: 'Origines 2', rules: 'R', voteType: 'free' })).body.contest;
  await agent.get(`/contests/${c.id}/website`).expect(200);
  await agent.get(`/contests/${c2.id}/website`).expect(200);
  const token = randomBytes(16).toString('hex');
  await q('UPDATE event_websites SET custom_domain = $2, domain_token = $3, domain_verified_at = now() WHERE contest_id = $1', [c.id, domain, token]);
  await q('UPDATE event_websites SET custom_domain = $2, domain_token = $3 WHERE contest_id = $1', [c2.id, pending, randomBytes(16).toString('hex')]);
});
afterAll(async () => { await pool.end(); });

describe('Origines acceptées pour les actions', () => {
  it('site principal, mini-sites d’un seul niveau et domaine personnalisé vérifié', async () => {
    expect(await isAllowedOrigin('http://localhost:3001')).toBe(true);           // CORS_ORIGINS du .env de test
    expect(await isAllowedOrigin('https://miss-yaounde.votally.test')).toBe(true);
    expect(await isAllowedOrigin(`https://${domain}`)).toBe(true);
  });

  it('refuse les imitations, les sous-niveaux, les domaines non vérifiés et les origines malformées', async () => {
    for (const o of ['https://votally.test.evil.cm', 'https://evilvotally.test', 'https://a.b.votally.test', `https://${pending}`,
      'https://inconnu.example.cm', `https://${domain}:8443`, 'null', 'https://miss.votally.test/chemin', 'ftp://miss.votally.test']) {
      expect(await isAllowedOrigin(o), o).toBe(false);
    }
  });

  it('de bout en bout : un vote depuis un mini-site n’est plus bloqué par la défense CSRF', async () => {
    const fromSite = await request(app).post('/public/contests/inexistant/votes').set('Origin', 'https://miss.votally.test').send({});
    expect(fromSite.body.error?.code).not.toBe('origin_not_allowed');
    const fromElsewhere = await request(app).post('/public/contests/inexistant/votes').set('Origin', 'https://pirate.example').send({});
    expect(fromElsewhere.status).toBe(403);
    expect(fromElsewhere.body.error.code).toBe('origin_not_allowed');
  });
});
