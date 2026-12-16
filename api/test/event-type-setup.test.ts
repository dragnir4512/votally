import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db';

/** Création simplifiée par type d'événement (migration 036) : assistant, Miss / Mister, fiche candidat, publication. */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);

async function creator() {
  const agent = request.agent(app);
  const email = `cs-${rnd()}@test.cm`;
  const registered = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Miss', acceptTerms: true });
  expect(registered.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: registered.body.devCode }).expect(200);
  return agent;
}

afterAll(async () => { await pool.end(); });

describe('Assistant de création par type', () => {
  it('le catalogue décrit les catégories, champs et présentation de chaque type de vote', async () => {
    const agent = await creator();
    const r = await agent.get('/catalog/event-types').expect(200);
    const beauty = r.body.eventTypes.find((t: any) => t.code === 'beauty_pageant');
    expect(beauty.setup.layout).toBe('portraits');
    expect(Object.keys(beauty.setup.audiences).sort()).toEqual(['both', 'miss', 'mister']);
    expect(beauty.setup.categories.map((c: any) => c.name)).toEqual(expect.arrayContaining(['Miss', 'Mister']));
    expect(beauty.setup.fields.map((f: any) => f.key)).toEqual(expect.arrayContaining(['age', 'city', 'height']));
    expect(beauty.setup.rules).toContain('{nom}');
    const awards = r.body.eventTypes.find((t: any) => t.code === 'awards');
    expect(awards.setup.layout).toBe('categories');
    const election = r.body.eventTypes.find((t: any) => t.code === 'election');
    expect(election.setup.resultsDisplay).toBe('on_close');
    // Les types en billetterie seule n'ont pas d'assistant de vote.
    expect(r.body.eventTypes.find((t: any) => t.code === 'show').setup).toEqual({});
  });

  it('Mister seulement : le vocabulaire public, le tableau de bord et la fiche candidat suivent le choix', async () => {
    const agent = await creator();
    const created = await agent.post('/contests').send({
      name: `Mister Campus ${rnd()}`, eventType: 'beauty_pageant', voteType: 'paid', votePriceXaf: 100,
      rules: 'Règlement du concours', siteContent: { audience: 'mister', location: 'Yaoundé' },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.contest.id as string;
    const slug = created.body.contest.slug as string;
    expect(created.body.contest.siteContent.audience).toBe('mister');

    const [cat] = (await agent.post(`/contests/${id}/categories`).send([{ name: 'Mister' }]).expect(201)).body.categories;
    await agent.post(`/contests/${id}/candidates`).send([
      { name: 'Paul Ndi', categoryId: cat.id, profile: { age: 23, city: 'Bertoua', occupation: 'Étudiant' } },
      { name: 'Eric Mba', categoryId: cat.id, profile: { city: 'Douala' } },
    ]).expect(201);
    await agent.post(`/contests/${id}/actions/activate`).expect(200);

    const pub = await request(app).get(`/public/contests/${slug}`).expect(200);
    expect(pub.body.eventType).toMatchObject({ code: 'beauty_pageant', participantLabel: 'Candidat', participantLabelPlural: 'Candidats', layout: 'portraits' });
    expect(pub.body.eventType.fields.map((f: any) => f.key)).toContain('age');
    const paul = pub.body.candidates.find((c: any) => c.name === 'Paul Ndi');
    expect(paul.profile).toMatchObject({ age: 23, city: 'Bertoua' });
    expect(paul.categoryId).toBe(cat.id);

    const mine = await agent.get('/contests').expect(200);
    const row = mine.body.contests.find((c: any) => c.id === id);
    expect(row.eventTypeVocabulary.participant).toMatchObject({ fr_pl: 'Candidats' });
  });

  it('sans choix Miss / Mister, le vocabulaire du type reste celui d’origine', async () => {
    const agent = await creator();
    const created = await agent.post('/contests').send({ name: `Miss ${rnd()}`, eventType: 'beauty_pageant', rules: 'R' }).expect(201);
    await agent.post(`/contests/${created.body.contest.id}/candidates`).send([{ name: 'A' }, { name: 'B' }]).expect(201);
    await agent.post(`/contests/${created.body.contest.id}/actions/activate`).expect(200);
    const pub = await request(app).get(`/public/contests/${created.body.contest.slug}`).expect(200);
    expect(pub.body.eventType.participantLabelPlural).toBe('Candidates');
  });

  it('une modification sans contenu public ne l’efface plus, et un envoi partiel fusionne', async () => {
    const agent = await creator();
    const created = await agent.post('/contests').send({ name: `Miss ${rnd()}`, eventType: 'beauty_pageant', siteContent: { audience: 'miss', location: 'Kribi' } }).expect(201);
    const id = created.body.contest.id;
    const r1 = await agent.patch(`/contests/${id}`).send({ voteType: 'paid', votePriceXaf: 200 }).expect(200);
    expect(r1.body.contest.siteContent).toMatchObject({ audience: 'miss', location: 'Kribi' });
    const r2 = await agent.patch(`/contests/${id}`).send({ siteContent: { tagline: 'La plus belle', location: null } }).expect(200);
    expect(r2.body.contest.siteContent).toMatchObject({ audience: 'miss', tagline: 'La plus belle', location: null });
  });

  it('refuse un public inconnu', async () => {
    const agent = await creator();
    await agent.post('/contests').send({ name: `Miss ${rnd()}`, eventType: 'beauty_pageant', siteContent: { audience: 'tous' } }).expect(400);
  });
});
