import request from 'supertest';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { pool, q } from '../src/db';
import { createTicketPdf } from '../src/ticket-pdf';
import { readTicketSettings, resolveTicketLook, ticketSettingsSchema, THEMATIQUE_LOOKS } from '../src/ticketing/look';

// Toujours dans le futur : la vente s'arrête après le jour de l'événement (migration 041).
const EVENT_DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
const png = (w = 600, h = 300) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 180, g: 40, b: 60 } } }).png().toBuffer();
const pdfBytes = (r: request.Response) => (Buffer.isBuffer(r.body) ? r.body : Buffer.from(r.text ?? '', 'binary'));
const binary = (res: any, cb: (e: Error | null, b: Buffer) => void) => {
  const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function creator() {
  const agent = request.agent(app);
  const email = `tk-${rnd()}@test.cm`;
  const registered = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Billets', acceptTerms: true });
  expect(registered.status).toBe(201);
  await agent.post('/auth/verify').send({ email, code: registered.body.devCode }).expect(200);
  return agent;
}

async function event(agent: request.Agent) {
  const created = await agent.post('/contests').send({ name: `Miss Gala ${rnd()}`, rules: 'Règlement', voteType: 'free', votePriceXaf: 0 });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const contestId = created.body.contest.id as string;
  await agent.post(`/contests/${contestId}/candidates`).send([{ name: 'A' }, { name: 'B' }]).expect(201);
  await agent.post(`/contests/${contestId}/actions/activate`).expect(200);
  return { contestId, slug: created.body.contest.slug as string };
}

afterAll(async () => { await pool.end(); });

describe('Billets personnalisés — réglages', () => {
  it('valide strictement les réglages et retombe sur le billet automatique si la valeur enregistrée est invalide', () => {
    expect(ticketSettingsSchema.safeParse({ event: { date: '06/12/2026' } }).success).toBe(false);
    expect(ticketSettingsSchema.safeParse({ event: { startTime: '25:00' } }).success).toBe(false);
    expect(ticketSettingsSchema.safeParse({ design: { primary: 'red' } }).success).toBe(false);
    expect(ticketSettingsSchema.safeParse({ design: { layout: 'neon' } }).success).toBe(false);
    expect(ticketSettingsSchema.safeParse({ qr: 'x' }).success).toBe(false);
    expect(ticketSettingsSchema.safeParse({ design: { customText: 'x'.repeat(141) } }).success).toBe(false);
    const ok = ticketSettingsSchema.parse({ event: { date: EVENT_DAY, startTime: '19:30', venue: '  Palais des Congrès ' } });
    expect(ok.event.venue).toBe('Palais des Congrès');
    expect(readTicketSettings({ design: { primary: 'nope' } })).toEqual(ticketSettingsSchema.parse({}));
  });

  it('reprend la thématique du mini-site, puis les couleurs du site, puis celles du billet ; le texte reste lisible', () => {
    const src = { themeCode: 'royal', ownDesign: null, siteLogoKey: 'a'.repeat(32) + '.webp', contestLogoKey: null, eventType: 'beauty_pageant', category: null };
    const base = resolveTicketLook(src, readTicketSettings({}));
    expect(THEMATIQUE_LOOKS.some((t) => t.id === base.thematiqueId)).toBe(true);
    expect(base.logoKey).toBe(src.siteLogoKey);
    const site = resolveTicketLook({ ...src, ownDesign: { colors: { primary: '#0A6E5C' } } }, readTicketSettings({}));
    expect(site.colors.primary).toBe('#0A6E5C');
    const own = resolveTicketLook({ ...src, ownDesign: { colors: { primary: '#0A6E5C' } } }, readTicketSettings({ design: { primary: '#123456', layout: 'classique' }, logoKey: 'b'.repeat(32) + '.webp' }));
    expect(own.colors.primary).toBe('#123456');
    expect(own.layout).toBe('classique');
    expect(own.logoKey).toBe('b'.repeat(32) + '.webp');
    // Un fond clair choisi par l'organisateur impose un texte foncé.
    const pale = resolveTicketLook({ ...src, ownDesign: { colors: { background: '#FFFFFF', text: '#FAFAFA' } } }, readTicketSettings({}));
    expect(pale.colors.text).not.toBe('#FAFAFA');
  });

  it('lecture, enregistrement, aperçu, spécimen et droits', async () => {
    const owner = await creator();
    const ev = await event(owner);
    const contestId = ev.contestId;
    await q(`UPDATE contests SET site_content = jsonb_set(COALESCE(site_content, '{}'::jsonb), '{location}', '"Hôtel Hilton, Yaoundé"') WHERE id = $1`, [contestId]);

    const initial = await owner.get(`/contests/${contestId}/ticket-settings`);
    expect(initial.status, JSON.stringify(initial.body)).toBe(200);
    expect(initial.body.event.venue).toBe('Hôtel Hilton, Yaoundé'); // lieu repris automatiquement
    expect(initial.body.inherited.venue).toBe('Hôtel Hilton, Yaoundé');
    expect(initial.body.look.layout).toBeTruthy();

    // Image : uniquement un fichier public déposé pour l'événement.
    const asset = (await owner.post(`/contests/${contestId}/website/assets`).set('content-type', 'image/png').send(await png()).expect(201)).body.key as string;
    const intruder = await creator();
    const ev2 = await event(intruder);
    const foreign = (await intruder.post(`/contests/${ev2.contestId}/website/assets`).set('content-type', 'image/png').send(await png()).expect(201)).body.key as string;
    const refused = await owner.put(`/contests/${contestId}/ticket-settings`).send({ design: { backgroundImageKey: foreign } });
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('invalid_image');
    expect((await owner.put(`/contests/${contestId}/ticket-settings`).send({ event: { date: '2026-31-02' } })).status).toBe(400);

    // Aperçu : rien n'est enregistré.
    const preview = await owner.post(`/contests/${contestId}/ticket-settings/preview`).send({ event: { venue: 'Salle des fêtes' }, design: { primary: '#1F3A5F', layout: 'editorial' } });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.event.venue).toBe('Salle des fêtes');
    expect(preview.body.look.colors.primary).toBe('#1F3A5F');
    expect((await owner.get(`/contests/${contestId}/ticket-settings`)).body.event.venue).toBe('Hôtel Hilton, Yaoundé');

    const settings = {
      event: { date: EVENT_DAY, startTime: '19:30', doorsTime: '18:30', venue: 'Palais des Congrès', city: 'Yaoundé', practicalInfo: 'Parking gratuit', instructions: 'Présentez le QR code à l’entrée' },
      logoKey: asset,
      design: { layout: 'affiche', primary: '#7A1F2B', accent: '#C9A227', backgroundImageKey: asset, artImageKey: null, customText: 'Tenue de soirée exigée' },
    };
    const saved = await owner.put(`/contests/${contestId}/ticket-settings`).send(settings);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.event.date).toBe(EVENT_DAY);
    expect(saved.body.look.logoKey).toBe(asset);
    const audit = await q(`SELECT action FROM audit_logs WHERE object_id = $1 AND action = 'ticketing.settings_updated'`, [contestId]);
    expect(audit.rowCount).toBe(1);

    const specimen = await owner.post(`/contests/${contestId}/ticket-settings/specimen.pdf`).send(settings).buffer(true).parse(binary);
    expect(specimen.status).toBe(200);
    expect(specimen.headers['content-type']).toContain('application/pdf');
    const text = pdfBytes(specimen).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('SP\\311CIMEN'); // « SPÉCIMEN » en WinAnsi
    expect(text).toContain('Palais des Congr\\350s');

    // Droits : un autre organisateur ne lit ni n'écrit ces réglages.
    expect((await intruder.get(`/contests/${contestId}/ticket-settings`)).status).toBe(404);
    expect((await intruder.put(`/contests/${contestId}/ticket-settings`).send({})).status).toBe(404);
    expect((await request(app).get(`/contests/${contestId}/ticket-settings`)).status).toBe(401);
  });

  it('billet acheté : PDF habillé, informations de l’événement, QR sans donnée sensible, passage unique', async () => {
    const owner = await creator();
    const ev = await event(owner);
    await owner.put(`/contests/${ev.contestId}/ticket-settings`).send({ event: { date: EVENT_DAY, startTime: '20:00', venue: 'Palais des Congrès', city: 'Yaoundé' } }).expect(200);
    const type = await owner.post(`/contests/${ev.contestId}/ticket-types`).send({ name: 'VIP', priceXaf: 5000 });
    expect(type.status).toBe(201);
    await owner.patch(`/contests/${ev.contestId}/ticketing`).send({ enabled: true }).expect(200);

    const buyerPhone = phone();
    const order = await request(app).post(`/public/contests/${ev.slug}/ticket-orders`).send({
      buyerName: 'Awa Acheteuse', phone: buyerPhone, method: 'mtn_momo', items: [{ ticketTypeId: type.body.ticketType.id, quantity: 2 }],
    });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    const ref = order.body.reference as string;

    // Paiement en attente : aucun billet, PDF refusé.
    const pending = await request(app).get(`/public/ticket-orders/${ref}`);
    expect(pending.body.order.status).toBe('pending');
    expect(pending.body.tickets).toEqual([]);
    expect(pending.body.order.contestId).toBeUndefined();
    expect((await request(app).get(`/public/ticket-orders/${ref}/pdf`)).status).toBe(409);

    await request(app).post(`/dev/mock-pay/ticket-orders/${ref}`).send({}).expect(200);
    const receipt = (await request(app).get(`/public/ticket-orders/${ref}`)).body;
    expect(receipt.tickets).toHaveLength(2);
    expect(receipt.event.venue).toBe('Palais des Congrès');
    expect(receipt.event.date).toBe(EVENT_DAY);
    expect(receipt.look.colors.primary).toMatch(/^#[0-9A-Fa-f]{6}$/);
    for (const t of receipt.tickets) {
      expect(t.qrPayload).not.toContain(buyerPhone.slice(-6));
      expect(t.qrPayload).not.toContain('Awa');
    }

    const pdf = await request(app).get(`/public/ticket-orders/${ref}/pdf`).buffer(true).parse(binary);
    expect(pdf.status).toBe(200);
    const text = pdfBytes(pdf).toString('latin1');
    expect(text).toContain('Palais des Congr\\350s');
    expect(text).toContain(receipt.tickets[0].ticketCode);
    expect(text).not.toContain('SP\\311CIMEN');

    const first = await owner.post(`/contests/${ev.contestId}/tickets/check-in`).send({ qrToken: receipt.tickets[0].qrPayload });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const second = await owner.post(`/contests/${ev.contestId}/tickets/check-in`).send({ qrToken: receipt.tickets[0].qrPayload });
    expect(second.status).not.toBe(200);
    expect(JSON.stringify(second.body)).toContain('ticket_already_checked_in');
  });

  it('génère un PDF pour chaque mise en page et chaque thématique', async () => {
    for (const th of THEMATIQUE_LOOKS) {
      for (const layout of ['affiche', 'editorial', 'classique'] as const) {
        const look = resolveTicketLook({ themeCode: th.code, ownDesign: null, siteLogoKey: null, contestLogoKey: null, eventType: null, category: null }, readTicketSettings({ design: { layout } }));
        const buf = await createTicketPdf([{ ticketCode: 'VTL-TEST', qrToken: 'x'.repeat(40), ticketType: 'Standard', contestName: 'Événement test', buyerName: 'Prénom Nom', orderReference: 'TK-TEST' }],
          { look, event: { date: EVENT_DAY, startTime: '19:00', doorsTime: null, venue: 'Lieu', city: null, practicalInfo: null, instructions: null } });
        expect(buf.subarray(0, 8).toString()).toBe('%PDF-1.4');
      }
    }
  });
});

describe('Billets — lien PDF ouvert avant confirmation', () => {
  it('redirige un navigateur vers la page des billets, garde le 409 pour les appels API', async () => {
    const owner = await creator();
    const ev = await event(owner);
    const type = await owner.post(`/contests/${ev.contestId}/ticket-types`).send({ name: 'Standard', priceXaf: 2000 });
    await owner.patch(`/contests/${ev.contestId}/ticketing`).send({ enabled: true }).expect(200);
    const order = await request(app).post(`/public/contests/${ev.slug}/ticket-orders`).send({
      buyerName: 'Awa', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: type.body.ticketType.id, quantity: 1 }],
    });
    const ref = order.body.reference as string;
    const browser = await request(app).get(`/public/ticket-orders/${ref}/pdf`).set('accept', 'text/html,application/xhtml+xml');
    expect(browser.status).toBe(303);
    expect(browser.headers.location).toBe(`/paiement/billets/${ref}`);
    const apiCall = await request(app).get(`/public/ticket-orders/${ref}/pdf`).set('accept', 'application/json');
    expect(apiCall.status).toBe(409);
  });
});
