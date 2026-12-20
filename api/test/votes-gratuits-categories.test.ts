import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db';

// Accord de Dorcas (20/12/2026) : quota de votes gratuits par catégorie, et option « Illimité » réservée au vote 100 % gratuit.

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
afterAll(async () => { await pool.end(); });

async function setup(opts: { voteType?: 'free' | 'mixed'; quota?: number | null; categories?: boolean }) {
  const agent = request.agent(app);
  const email = `vg-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Quota', acceptTerms: true });
  await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
  const voteType = opts.voteType ?? 'free';
  const c = (await agent.post('/contests').send({ name: `Awards ${rnd()}`, rules: 'R', voteType, votePriceXaf: voteType === 'free' ? 0 : 100,
    freeVotesPerPeriod: opts.quota === undefined ? 1 : opts.quota }).expect(201)).body.contest;
  let cats: { id: string }[] = [];
  if (opts.categories !== false) cats = (await agent.post(`/contests/${c.id}/categories`).send([{ name: 'Meilleur artiste' }, { name: 'Meilleur DJ' }]).expect(201)).body.categories;
  const cands = (await agent.post(`/contests/${c.id}/candidates`).send([
    { name: 'Artiste A', categoryId: cats[0]?.id ?? null }, { name: 'Artiste B', categoryId: cats[0]?.id ?? null },
    { name: 'DJ A', categoryId: cats[1]?.id ?? null }, { name: 'DJ B', categoryId: cats[1]?.id ?? null },
  ]).expect(201)).body.candidates as { id: string; name: string }[];
  await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
  const id = (n: string) => cands.find((x) => x.name === n)!.id;
  const vote = (p: string, name: string, quantity = 1) => request(app).post(`/public/contests/${c.slug}/votes/free`).send({ phone: p, choices: [{ candidateId: id(name), quantity }] });
  return { agent, c, vote };
}

describe('Votes gratuits : quota par catégorie', () => {
  it('1 vote gratuit par jour : une fois dans CHAQUE catégorie, pas deux fois dans la même', async () => {
    const { agent, c, vote } = await setup({});
    const p = phone();
    expect((await vote(p, 'Artiste A')).status).toBe(201);
    expect((await vote(p, 'DJ B')).status).toBe(201);              // autre catégorie : accepté
    const again = await vote(p, 'Artiste B');                         // même catégorie : refusé
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('free_quota_reached');
    expect(again.body.error.message).toMatch(/dans cette catégorie/);
    expect((await vote(phone(), 'Artiste B')).status).toBe(201);   // autre numéro : accepté
    expect((await agent.get(`/contests/${c.id}/dashboard`)).body.dashboard).toMatchObject({ validVotes: 3, freeVotes: 3 });
  });

  it('sans catégories : quota sur tout l’événement, comme avant', async () => {
    const { vote } = await setup({ categories: false });
    const p = phone();
    expect((await vote(p, 'Artiste A')).status).toBe(201);
    expect((await vote(p, 'DJ B')).status).toBe(422);
  });

  it('un seul vote ne peut pas dépasser le quota d’une catégorie', async () => {
    const { vote } = await setup({ quota: 2 });
    expect((await vote(phone(), 'Artiste A', 3)).status).not.toBe(201);
  });
});

describe('Votes gratuits illimités', () => {
  it('vote 100 % gratuit : illimité accepté, le même numéro peut revoter', async () => {
    const { c, vote } = await setup({ quota: null });
    expect(c.freeVotesPerPeriod).toBeNull();
    const p = phone();
    for (let i = 0; i < 4; i++) expect((await vote(p, 'Artiste A')).status).toBe(201);
  });

  it('vote mixte (gratuit + payant) : illimité refusé avec un message clair', async () => {
    const agent = request.agent(app);
    const email = `vg-${rnd()}@test.cm`;
    const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Quota', acceptTerms: true });
    await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
    const res = await agent.post('/contests').send({ name: `Mixte ${rnd()}`, rules: 'R', voteType: 'mixed', votePriceXaf: 100, freeVotesPerPeriod: null });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/réservés aux concours 100 % gratuits/);
  });
});
