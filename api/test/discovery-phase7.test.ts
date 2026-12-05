import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

/** Phase 7 — découverte publique : seuls les événements publiés, publics, non masqués et listés apparaissent. */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
let tag = '';   // mot unique par test pour isoler ses événements dans la recherche

async function creator() {
  const agent = request.agent(app);
  const email = `p7-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Phase 7', acceptTerms: true });
  expect(r.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
  return agent;
}

async function event(agent: request.Agent, name: string, extra: Record<string, unknown> = {}, publish = true) {
  const c = await agent.post('/contests').send({ name: `${name} ${tag}`, rules: 'Règlement', voteType: 'free', votePriceXaf: 0, ...extra });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const id = c.body.contest.id as string;
  await agent.post(`/contests/${id}/candidates`).send([{ name: 'A' }, { name: 'B' }, { name: 'C' }]).expect(201);
  if (publish) await agent.post(`/contests/${id}/actions/activate`).expect(200);
  return { id, slug: c.body.contest.slug as string };
}

const names = async (query: string) => ((await request(app).get(`/public/events?q=${tag}${query}`)).body.events as { name: string }[]).map((e) => e.name.replace(` ${tag}`, '')).sort();

describe('phase 7 — découverte des événements', () => {
  beforeEach(() => { tag = `zq${rnd()}`; });
  it('filtre brouillons, privés, masqués et événements retirés de la découverte', async () => {
    const agent = await creator();
    await event(agent, 'Visible', { categoryCode: 'musique', eventType: 'music' });
    await event(agent, 'Brouillon', {}, false);
    await event(agent, 'Prive', { visibility: 'private', accessPassword: 'secret1' });
    const retire = await event(agent, 'Retire', { listedInDiscovery: false });
    const masque = await event(agent, 'Masque');
    await q(`UPDATE contests SET moderation_hidden_at = now(), moderation_reason = 'test de modération' WHERE id = $1`, [masque.id]);

    expect(await names('')).toEqual(['Visible']);
    // L'événement retiré reste accessible par son lien
    expect((await request(app).get(`/public/contests/${retire.slug}`)).status).toBe(200);
    // Réintégré par son propriétaire
    expect((await agent.patch(`/contests/${retire.id}`).send({ listedInDiscovery: true })).status).toBe(200);
    expect(await names('')).toEqual(['Retire', 'Visible']);
  });

  it('filtres catégorie, type et état de vote, pagination et carte publique', async () => {
    const agent = await creator();
    await event(agent, 'Sport', { categoryCode: 'sport', eventType: 'sport' });
    const soon = new Date(Date.now() + 5 * 86_400_000).toISOString();
    await event(agent, 'Bientot', { categoryCode: 'talents', eventType: 'talent_show', startsAt: soon });
    const done = await event(agent, 'Fini', { categoryCode: 'sport', resultsDisplay: 'on_close' });
    await agent.post(`/contests/${done.id}/actions/close`).expect(200);

    expect(await names('&category=sport')).toEqual(['Fini', 'Sport']);
    expect(await names('&type=talent_show')).toEqual(['Bientot']);
    expect(await names('&status=upcoming')).toEqual(['Bientot']);
    expect(await names('&status=ended')).toEqual(['Fini']);
    expect(await names('&status=live')).toEqual(['Sport']);

    const page = await request(app).get(`/public/events?q=${tag}&limit=2&page=2&sort=recent`);
    expect(page.body).toMatchObject({ total: 3, page: 2, pages: 2 });
    expect(page.body.events).toHaveLength(1);

    const card = (await request(app).get(`/public/events?q=${tag}&status=live`)).body.events[0];
    expect(card).toMatchObject({ phase: 'live', participantsCount: 3, totalVotes: 0, category: { code: 'sport' },
      eventType: { code: 'sport', participantLabelPlural: 'Équipes' }, voting: { voteType: 'free' } });
    expect(card).not.toHaveProperty('id');
    expect(JSON.stringify(card)).not.toMatch(/owner|password|revenue/i);
  });

  it('valide les paramètres', async () => {
    expect((await request(app).get('/public/events?status=nimporte')).status).toBe(400);
    expect((await request(app).get('/public/events?limit=500')).status).toBe(400);
    expect((await request(app).get('/public/events?q=%25%25')).status).toBe(200);
  });

  it('catalogue public : catégories, types, totaux et commissions', async () => {
    const r = await request(app).get('/public/catalog');
    expect(r.status).toBe(200);
    expect(r.body.categories.find((c: any) => c.code === 'sport').eventsCount).toBeGreaterThanOrEqual(1);
    expect(r.body.eventTypes.find((t: any) => t.code === 'awards')).toMatchObject({ label: 'Cérémonie de récompenses', participantLabelPlural: 'Nommés' });
    expect(r.body.pricing).toMatchObject({ ticketCommissionBps: 500 });
    expect(r.body.pricing.voteCommissionBps).toBeGreaterThan(0);
    expect((await request(app).get('/public/categories/sport')).body.category.label).toBe('Sport');
    expect((await request(app).get('/public/categories/inconnue')).status).toBe(404);
  });

  it('la page publique expose le type et la catégorie ; les nouvelles pages ne peuvent pas devenir un slug', async () => {
    const agent = await creator();
    const e = await event(agent, 'Awards', { eventType: 'awards', categoryCode: 'musique' });
    const r = await request(app).get(`/public/contests/${e.slug}`);
    expect(r.body.eventType).toMatchObject({ code: 'awards', participantLabelPlural: 'Nommés' });
    expect(r.body.platformCategory).toEqual({ code: 'musique', label: 'Musique' });
    const taken = await agent.post('/contests').send({ name: 'Page', slug: 'evenements', rules: 'R', voteType: 'free', votePriceXaf: 0 });
    expect(taken.status).toBeGreaterThanOrEqual(400);
  });

  it('un gestionnaire ne peut pas retirer l’événement de la découverte', async () => {
    const owner = await creator();
    const e = await event(owner, 'Equipe');
    const inv = await owner.post(`/contests/${e.id}/members/invite`).send({ role: 'manager' });
    const manager = await creator();
    await manager.post('/contests/invitations/accept').send({ token: inv.body.inviteToken }).expect(200);
    const r = await manager.patch(`/contests/${e.id}`).send({ listedInDiscovery: false });
    expect(r.status).toBe(403);
  });
});

afterAll(async () => { await pool.end(); });
