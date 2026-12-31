import request from 'supertest';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';

// Phase 3 — Générateur de mini-sites : brouillon, thèmes, sections, médias, publication, droits, domaine.

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Motdepasse1';
const png = (w = 900, h = 400) => sharp({ create: { width: w, height: h, channels: 4, background: { r: 20, g: 80, b: 200, alpha: 0.5 } } }).png().toBuffer();

async function signup() {
  const agent = request.agent(app);
  const email = `w${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: PASSWORD, fullName: 'Organisatrice Site', acceptTerms: true });
  expect(r.status).toBe(201);
  expect((await agent.post('/auth/verify').send({ email, code: r.body.devCode })).status).toBe(200);
  return agent;
}

async function contest(agent: request.Agent, extra: object = {}) {
  const c = (await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'Règlement', description: 'Une soirée unique', category: 'Miss',
    siteContent: { contactEmail: 'contact@gala.cm' }, ...extra }).expect(201)).body.contest;
  await agent.post(`/contests/${c.id}/candidates`).send([{ name: 'Awa' }, { name: 'Brice' }]).expect(201);
  return c;
}

afterAll(async () => { await pool.end(); });

describe('Mini-site : brouillon et thèmes', () => {
  it('crée un premier brouillon à partir des données de l’événement, sans double saisie', async () => {
    const agent = await signup();
    const c = await contest(agent);
    const r = (await agent.get(`/contests/${c.id}/website`).expect(200)).body;
    expect(r.themes.map((t: any) => t.code)).toEqual(['signature', 'cinematic', 'horizon', 'glamour', 'editorial', 'premium', 'minimal', 'sport', 'artistic', 'institutional', 'spotlight', 'dynamic']);
    expect(r.website.themeCode).toBe('signature');                // thème par défaut, quel que soit le type
    const kinds = r.website.sections.map((s: any) => s.kind);
    expect(kinds[0]).toBe('header'); expect(kinds.at(-1)).toBe('footer');
    expect(kinds).toEqual(expect.arrayContaining(['hero', 'about', 'participants', 'ranking', 'contact']));
    expect(r.website.sections.find((s: any) => s.kind === 'hero').content).toEqual({});   // le titre vient du nom de l'événement
    expect(r.data.contest.name).toBe(c.name);
    expect(r.data.candidates).toHaveLength(2);
    expect(r.website.publishedVersion).toBeNull();
    // Idempotent : une seconde ouverture ne recrée rien
    const again = (await agent.get(`/contests/${c.id}/website`).expect(200)).body;
    expect(again.website.version).toBe(1);
    expect(again.website.sections.map((s: any) => s.key)).toEqual(r.website.sections.map((s: any) => s.key));
  });

  it('enregistre le brouillon (ordre, visibilité, disposition, design), refuse les valeurs inconnues et les conflits de version', async () => {
    const agent = await signup();
    const c = await contest(agent);
    const w = (await agent.get(`/contests/${c.id}/website`)).body.website;
    const sections = [
      w.sections[0],
      { key: 'faq', kind: 'faq', isVisible: true, layout: 'two-columns', content: { title: 'Questions', items: [{ title: 'Où ?', text: 'À Douala' }] } },
      ...w.sections.slice(1).map((s: any) => (s.kind === 'about' ? { ...s, isVisible: false } : s)),
    ];
    const doc = { version: w.version, themeCode: 'sport', settings: { design: { colors: { primary: '#112233' }, fonts: { heading: 'Anton' }, radius: 'full', animation: 'none' }, identity: {}, seo: { title: 'Gala' }, nav: { sticky: true } }, sections };
    const saved = (await agent.put(`/contests/${c.id}/website`).send(doc).expect(200)).body;
    expect(saved.version).toBe(w.version + 1);
    const back = (await agent.get(`/contests/${c.id}/website`)).body.website;
    expect(back.themeCode).toBe('sport');
    expect(back.sections[1]).toMatchObject({ key: 'faq', layout: 'two-columns' });
    expect(back.sections.find((s: any) => s.kind === 'about').isVisible).toBe(false);
    expect(back.settings.design.fonts.heading).toBe('Anton');

    // Ancienne version : conflit (deux onglets ouverts)
    expect((await agent.put(`/contests/${c.id}/website`).send(doc)).body.error.code).toBe('version_conflict');
    const v = back.version;
    const bad = async (patch: object) => (await agent.put(`/contests/${c.id}/website`).send({ ...doc, version: v, ...patch })).status;
    expect(await bad({ themeCode: 'inexistant' })).toBe(422);
    expect(await bad({ settings: { ...doc.settings, design: { colors: { primary: 'red; background:url(x)' } } } })).toBe(400);
    expect(await bad({ settings: { ...doc.settings, design: { fonts: { heading: 'Comic Sans' } } } })).toBe(400);
    expect(await bad({ sections: [{ key: 'x', kind: 'hero', layout: 'inconnue' }] })).toBe(400);
    expect(await bad({ sections: [{ key: 'x', kind: 'hero', content: { ctaHref: 'javascript:alert(1)' } }] })).toBe(400);
    expect(await bad({ sections: [{ key: 'h1', kind: 'header' }, { key: 'h2', kind: 'header' }] })).toBe(400);
    expect(await bad({ sections: [{ key: 'x', kind: 'hero', content: { imageKey: 'a'.repeat(32) + '.webp' } }] })).toBe(422);   // image inconnue
    expect(await bad({ sections: [{ key: 'x', kind: 'hero', content: { script: '<script>' } }] })).toBe(400);           // champ inconnu
  });
});

describe('Mini-site : publication', () => {
  it('le site public reste la page historique tant que rien n’est publié ; publier copie le brouillon ; dépublier revient en arrière', async () => {
    const agent = await signup();
    const c = await contest(agent);
    await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
    expect((await request(app).get(`/public/contests/${c.slug}/site`).expect(200)).body.site).toBeNull();

    const w = (await agent.get(`/contests/${c.id}/website`)).body.website;
    const hidden = w.sections.map((s: any) => (s.kind === 'about' ? { ...s, isVisible: false } : s));
    await agent.put(`/contests/${c.id}/website`).send({ version: w.version, themeCode: 'dynamic', settings: w.settings, sections: hidden }).expect(200);
    expect((await request(app).get(`/public/contests/${c.slug}/site`)).body.site).toBeNull();     // brouillon jamais visible du public

    const pub = (await agent.post(`/contests/${c.id}/website/publish`).expect(200)).body;
    expect(pub.publishedVersion).toBe(w.version + 1);
    const site = (await request(app).get(`/public/contests/${c.slug}/site`).expect(200)).body.site;
    expect(site.themeCode).toBe('dynamic');
    expect(site.design.fonts.heading).toBe('Sora');                                   // valeur du thème
    expect(site.sections.some((s: any) => s.kind === 'about')).toBe(false);           // section masquée non envoyée
    expect(site.sections.find((s: any) => s.kind === 'participants').layout).toBe('grid');   // disposition du thème

    // Nouvelle modification du brouillon : le public garde la version publiée
    const w2 = (await agent.get(`/contests/${c.id}/website`)).body.website;
    expect(w2.hasUnpublishedChanges).toBe(false);
    await agent.put(`/contests/${c.id}/website`).send({ version: w2.version, themeCode: 'minimal', settings: w2.settings, sections: w2.sections }).expect(200);
    expect((await request(app).get(`/public/contests/${c.slug}/site`)).body.site.themeCode).toBe('dynamic');
    expect((await agent.get(`/contests/${c.id}/website`)).body.website.hasUnpublishedChanges).toBe(true);

    await agent.post(`/contests/${c.id}/website/unpublish`).expect(200);
    expect((await request(app).get(`/public/contests/${c.slug}/site`)).body.site).toBeNull();
    // Publier le site n'ouvre pas les votes : seul le statut de l'événement et les sessions décident
    expect((await q('SELECT status FROM contests WHERE id = $1', [c.id])).rows[0].status).toBe('active');
  });

  it('droits : le gestionnaire modifie le brouillon mais ne publie pas ; l’observateur lit seulement ; un inconnu ne voit rien', async () => {
    const owner = await signup();
    const c = await contest(owner);
    const invite = async (role: string) => {
      const t = (await owner.post(`/contests/${c.id}/members/invite`).send({ role }).expect(201)).body.inviteToken;
      const a = await signup();
      await a.post('/contests/invitations/accept').send({ token: t }).expect(200);
      return a;
    };
    const manager = await invite('manager');
    const viewer = await invite('viewer');
    const stranger = await signup();
    const w = (await manager.get(`/contests/${c.id}/website`).expect(200)).body.website;
    await manager.put(`/contests/${c.id}/website`).send({ version: w.version, themeCode: w.themeCode, settings: w.settings, sections: w.sections }).expect(200);
    expect((await manager.post(`/contests/${c.id}/website/publish`)).status).toBe(403);
    await viewer.get(`/contests/${c.id}/website`).expect(200);
    expect((await viewer.put(`/contests/${c.id}/website`).send({ ...w, version: w.version + 1 })).status).toBe(403);
    expect((await stranger.get(`/contests/${c.id}/website`)).status).toBe(404);
    expect((await request(app).get(`/contests/${c.id}/website`)).status).toBe(401);
  });

  it('refuse de publier un site sans section visible', async () => {
    const agent = await signup();
    const c = await contest(agent);
    const w = (await agent.get(`/contests/${c.id}/website`)).body.website;
    await agent.put(`/contests/${c.id}/website`).send({ version: w.version, themeCode: w.themeCode, settings: w.settings,
      sections: w.sections.map((s: any) => ({ ...s, isVisible: s.kind === 'header' || s.kind === 'footer' })) }).expect(200);
    expect((await agent.post(`/contests/${c.id}/website/publish`)).body.error.code).toBe('empty_site');
  });
});

describe('Mini-site : médias et images', () => {
  it('galerie photos (traitées, publiques), vidéos en liens d’une liste blanche, images du site utilisables dans le design', async () => {
    const agent = await signup();
    const c = await contest(agent);
    const photo = (await agent.post(`/contests/${c.id}/media/photos?caption=Soir%C3%A9e`).set('content-type', 'image/png').send(await png()).expect(201)).body.media;
    expect(photo).toMatchObject({ kind: 'photo', caption: 'Soirée' });
    const served = await request(app).get(`/media/${photo.uploadKey}`).expect(200);
    const meta = await sharp(served.body).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 900, 400]);      // proportions conservées

    const video = (await agent.post(`/contests/${c.id}/media/videos`).send({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', caption: 'Teaser' }).expect(201)).body.media;
    expect(video.kind).toBe('video');
    for (const url of ['http://youtube.com/watch?v=x', 'https://evil.example/video.mp4', 'javascript:alert(1)', 'https://user:pw@youtube.com/x']) {
      expect((await agent.post(`/contests/${c.id}/media/videos`).send({ url })).status).toBe(422);
    }
    await agent.patch(`/contests/${c.id}/media/${video.id}`).send({ caption: 'Bande-annonce', sortOrder: 0 }).expect(200);
    const list = (await agent.get(`/contests/${c.id}/media`).expect(200)).body.media;
    expect(list.map((m: any) => m.caption)).toEqual(['Bande-annonce', 'Soirée']);
    await agent.delete(`/contests/${c.id}/media/${photo.id}`).expect(204);

    const asset = (await agent.post(`/contests/${c.id}/website/assets`).set('content-type', 'image/png').send(await png(2400, 1200)).expect(201)).body.key;
    const w = (await agent.get(`/contests/${c.id}/website`)).body;
    expect(w.data.media).toHaveLength(1);
    const sections = w.website.sections.map((s: any) => (s.kind === 'hero' ? { ...s, layout: 'fullscreen', content: { imageKey: asset, overlay: 40 } } : s));
    await agent.put(`/contests/${c.id}/website`).send({ version: w.website.version, themeCode: 'spotlight',
      settings: { ...w.website.settings, identity: { logoKey: asset } }, sections }).expect(200);
    const other = await signup();
    const oc = await contest(other);
    expect((await other.post(`/contests/${c.id}/media/videos`).send({ url: 'https://youtu.be/x' })).status).toBe(404);
    expect((await other.delete(`/contests/${oc.id}/media/${video.id}`)).status).toBe(204);           // n'efface rien hors de son événement
    expect((await agent.get(`/contests/${c.id}/media`)).body.media).toHaveLength(1);
  });
});

describe('Mini-site : domaine personnalisé', () => {
  it('déclare un domaine, fournit le jeton TXT, ne le sert qu’après vérification', async () => {
    const agent = await signup();
    const c = await contest(agent);
    await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
    const domain = `gala-${rnd()}.example.cm`;
    const r = (await agent.put(`/contests/${c.id}/website/domain`).send({ domain: domain.toUpperCase() }).expect(200)).body;
    expect(r.customDomain).toBe(domain);
    expect(r.txtRecord.name).toBe(`_votally.${domain}`);
    expect((await agent.put(`/contests/${c.id}/website/domain`).send({ domain: 'pas un domaine' })).status).toBe(400);
    expect((await request(app).get(`/public/domains/${domain}`)).status).toBe(404);              // pas encore vérifié
    await q('UPDATE event_websites SET domain_verified_at = now() WHERE contest_id = $1', [c.id]);   // simule un TXT trouvé
    expect((await request(app).get(`/public/domains/${domain}`).expect(200)).body.slug).toBe(c.slug);
    await agent.put(`/contests/${c.id}/website/domain`).send({ domain: null }).expect(200);
    expect((await request(app).get(`/public/domains/${domain}`)).status).toBe(404);
  });
});
