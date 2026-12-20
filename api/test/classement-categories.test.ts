import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

// Demande du 18/12/2026 : avec plusieurs catégories (awards, Miss / Mister…), un classement par catégorie, pas de classement unique.

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 8);

async function signup() {
  const agent = request.agent(app);
  const email = `cl${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Awards', acceptTerms: true });
  expect(r.status).toBe(201);
  expect((await agent.post('/auth/verify').send({ email, code: r.body.devCode })).status).toBe(200);
  return agent;
}

/** Compteurs posés directement : on teste ici la lecture du classement, pas l'enregistrement des votes. */
async function setVotes(candidateId: string, contestId: string, votes: number) {
  await q(`INSERT INTO candidate_vote_counts (candidate_id, contest_id, paid_votes, free_votes, valid_votes) VALUES ($1, $2, $3, 0, $3)
           ON CONFLICT (candidate_id) DO UPDATE SET paid_votes = $3, free_votes = 0, valid_votes = $3`, [candidateId, contestId, votes]);
}

afterAll(async () => { await pool.end(); });

describe('Classement par catégorie côté organisateur', () => {
  it('rang dans la catégorie, export CSV par catégorie et meneur de chaque catégorie', async () => {
    const agent = await signup();
    const c = (await agent.post('/contests').send({ name: `Awards ${rnd()}`, rules: 'Règlement', category: 'Awards' }).expect(201)).body.contest;
    const artiste = (await agent.post(`/contests/${c.id}/categories`).send({ name: 'Meilleur artiste', sortOrder: 0 }).expect(201)).body.categories[0];
    const dj = (await agent.post(`/contests/${c.id}/categories`).send({ name: 'Meilleur DJ', sortOrder: 1 }).expect(201)).body.categories[0];
    const cands = (await agent.post(`/contests/${c.id}/candidates`).send([
      { name: 'Artiste A', categoryId: artiste.id }, { name: 'Artiste B', categoryId: artiste.id },
      { name: 'DJ A', categoryId: dj.id }, { name: 'DJ B', categoryId: dj.id },
    ]).expect(201)).body.candidates as { id: string; name: string }[];
    const id = (n: string) => cands.find((x) => x.name === n)!.id;
    await setVotes(id('Artiste A'), c.id, 50); await setVotes(id('Artiste B'), c.id, 40);
    await setVotes(id('DJ A'), c.id, 5); await setVotes(id('DJ B'), c.id, 9);

    const rows = (await agent.get(`/contests/${c.id}/results`).expect(200)).body.results as any[];
    const djB = rows.find((r) => r.name === 'DJ B');
    expect(djB).toMatchObject({ rank: 3, categoryRank: 1, categoryName: 'Meilleur DJ', categoryId: dj.id });
    expect(rows.find((r) => r.name === 'Artiste B')).toMatchObject({ rank: 2, categoryRank: 2 });

    const csv = (await agent.get(`/contests/${c.id}/results.csv`).expect(200)).text.replace(/^\uFEFF/, '').split('\n');
    expect(csv[0]).toBe('categorie,rang_dans_la_categorie,numero,nom,votes_valides,votes_payants,votes_gratuits');
    expect(csv[1]).toMatch(/^Meilleur artiste,1,\d+,Artiste A,50,/);
    expect(csv[3]).toMatch(/^Meilleur DJ,1,\d+,DJ B,9,/);

    const mine = (await agent.get('/contests').expect(200)).body.contests.find((x: any) => x.id === c.id);
    expect(mine.categoryLeaders).toEqual([
      { category: 'Meilleur artiste', name: 'Artiste A', number: expect.any(Number), validVotes: 50 },
      { category: 'Meilleur DJ', name: 'DJ B', number: expect.any(Number), validVotes: 9 },
    ]);
  });

  it('une seule catégorie : classement unique, comme avant', async () => {
    const agent = await signup();
    const c = (await agent.post('/contests').send({ name: `Miss ${rnd()}`, rules: 'Règlement', category: 'Miss' }).expect(201)).body.contest;
    await agent.post(`/contests/${c.id}/candidates`).send([{ name: 'Awa' }, { name: 'Brenda' }]).expect(201);
    expect((await agent.get(`/contests/${c.id}/results.csv`).expect(200)).text).toContain('rang,numero,nom');
    expect((await agent.get('/contests').expect(200)).body.contests.find((x: any) => x.id === c.id).categoryLeaders).toBeNull();
  });
});
