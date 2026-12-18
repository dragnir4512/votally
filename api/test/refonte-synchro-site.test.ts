import request from 'supertest';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

// Refonte (capture 20) : une seule source pour le nom, le logo, la bannière et la couleur publique de l'événement.

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 8);
const png = (w = 900, h = 400) => sharp({ create: { width: w, height: h, channels: 4, background: { r: 30, g: 90, b: 60, alpha: 1 } } }).png().toBuffer();

async function signup() {
  const agent = request.agent(app);
  const email = `sy${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Synchro', acceptTerms: true });
  expect(r.status).toBe(201);
  expect((await agent.post('/auth/verify').send({ email, code: r.body.devCode })).status).toBe(200);
  return agent;
}

afterAll(async () => { await pool.end(); });

describe('Premier brouillon du mini-site', () => {
  it('deux ouvertures simultanées voient le site complet (création atomique)', async () => {
    const agent = await signup();
    const c = (await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'Règlement', category: 'Miss' }).expect(201)).body.contest;
    const [a, b, d] = await Promise.all([0, 1, 2].map(() => agent.get(`/contests/${c.id}/website`)));
    const counts = [a, b, d].map((r) => r.body.website.sections.length);
    expect(counts[0]).toBeGreaterThan(3);
    expect(new Set(counts).size).toBe(1);
    const stored = (await q(`SELECT count(*)::int AS n FROM website_sections WHERE contest_id = $1 AND stage = 'draft'`, [c.id])).rows[0].n;
    expect(stored).toBe(counts[0]);
  });
});

describe('Synchronisation Informations générales ↔ éditeur du mini-site', () => {
  it('le brouillon ne stocke ni le nom, ni le logo, ni la bannière : ils viennent de l’événement', async () => {
    const agent = await signup();
    const c = (await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'Règlement', category: 'Miss' }).expect(201)).body.contest;
    const w = (await agent.get(`/contests/${c.id}/website`).expect(200)).body.website;
    // Un éditeur resté ouvert envoie encore un ancien nom : il est ignoré, pas recopié
    await agent.put(`/contests/${c.id}/website`).send({ version: w.version, themeCode: w.themeCode, settings: { ...w.settings, identity: { siteName: 'Ancien nom' } }, sections: w.sections }).expect(200);
    const row = (await q('SELECT settings FROM event_websites WHERE contest_id = $1', [c.id])).rows[0];
    expect(row.settings.identity).toEqual({});
    const back = (await agent.get(`/contests/${c.id}/website`)).body;
    expect(back.website.settings.identity.siteName).toBeUndefined();

    // Logo et bannière posés par les routes de l'événement : visibles dans les données de l'éditeur
    const logo = (await agent.post(`/contests/${c.id}/logo`).set('Content-Type', 'image/png').send(await png(400, 400)).expect(201)).body.logoKey;
    const banner = (await agent.post(`/contests/${c.id}/banner`).set('Content-Type', 'image/png').send(await png()).expect(201)).body.bannerKey;
    await agent.patch(`/contests/${c.id}`).send({ name: 'Nouveau nom du gala' }).expect(200);
    const data = (await agent.get(`/contests/${c.id}/website`)).body.data.contest;
    expect(data.name).toBe('Nouveau nom du gala');
    expect(data.bannerKey).toBe(banner);
    expect(data.theme.logoKey).toBe(logo);

    // Retrait depuis l'un ou l'autre écran : même donnée
    await agent.delete(`/contests/${c.id}/logo`).expect(200);
    await agent.delete(`/contests/${c.id}/banner`).expect(200);
    const after = (await q('SELECT theme, banner_key FROM contests WHERE id = $1', [c.id])).rows[0];
    expect(after.theme.logoKey).toBeUndefined();
    expect(after.banner_key).toBeNull();
  });

  it('publier recopie la couleur principale du site dans l’événement ; un inconnu ne peut rien retirer', async () => {
    const agent = await signup();
    const c = (await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'Règlement', category: 'Miss' }).expect(201)).body.contest;
    await agent.post(`/contests/${c.id}/candidates`).send([{ name: 'Awa' }]).expect(201);
    const w = (await agent.get(`/contests/${c.id}/website`)).body.website;
    await agent.put(`/contests/${c.id}/website`).send({ version: w.version, themeCode: w.themeCode, settings: { ...w.settings, design: { colors: { primary: '#1e7a46' } } }, sections: w.sections }).expect(200);
    // Le brouillon seul ne change pas la couleur publique
    expect((await q('SELECT theme FROM contests WHERE id = $1', [c.id])).rows[0].theme.primaryColor).not.toBe('#1e7a46');
    await agent.post(`/contests/${c.id}/website/publish`).expect(200);
    expect((await q('SELECT theme FROM contests WHERE id = $1', [c.id])).rows[0].theme.primaryColor).toBe('#1e7a46');

    const stranger = await signup();
    expect((await stranger.delete(`/contests/${c.id}/logo`)).status).toBeGreaterThanOrEqual(403);
    expect((await stranger.delete(`/contests/${c.id}/banner`)).status).toBeGreaterThanOrEqual(403);
  });

  it('capture 15 : la présentation (« À propos ») est placée après les participants, juste avant Partager', async () => {
    const agent = await signup();
    const c = (await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'Règlement', category: 'Miss', siteContent: { contactEmail: 'a@b.cm' } }).expect(201)).body.contest;
    const kinds = (await agent.get(`/contests/${c.id}/website`)).body.website.sections.map((s: any) => s.kind);
    expect(kinds.indexOf('about')).toBeGreaterThan(kinds.indexOf('participants'));
    expect(kinds.indexOf('about')).toBe(kinds.indexOf('cta') - 1);
    expect(kinds.at(-1)).toBe('footer');
  });
});
