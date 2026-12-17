import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { mockProvider } from '../src/providers';
import { pool, q } from '../src/db';

/**
 * Écran « Vote enregistré » : la confirmation n'existe qu'une fois le paiement confirmé par le prestataire
 * (webhook signé) ET les votes comptés chez VOTALLY. Avant / Maintenant = instantané au moment du comptage.
 */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 8);
const phone = () => `69${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function organizerWithContest(over: Record<string, unknown> = {}) {
  const agent = request.agent(app);
  const email = `conf${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Organisatrice Test', acceptTerms: true });
  await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
  const c = await agent.post('/contests').send({ name: `Miss ${rnd()}`, rules: 'Règlement', voteType: 'paid', votePriceXaf: 100, ...over });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const id = c.body.contest.id as string;
  const cand = await agent.post(`/contests/${id}/candidates`).send([{ name: "Amba'a Emmanuelle Jirisse" }, { name: 'Bella Ngo' }]);
  await agent.post(`/contests/${id}/actions/activate`).expect(200);
  return { agent, id, slug: c.body.contest.slug as string, candidates: cand.body.candidates as { id: string }[] };
}

const webhook = (body: object) => {
  const raw = JSON.stringify(body);
  return request(app).post('/webhooks/payments/mock').set('content-type', 'application/json').set('x-signature', mockProvider.sign(raw)).send(raw);
};

async function order(slug: string, choices: { candidateId: string; quantity: number }[]) {
  const o = await request(app).post(`/public/contests/${slug}/orders`).send({ method: 'orange_money', phone: phone(), choices });
  expect(o.status, JSON.stringify(o.body)).toBe(201);
  return o.body.reference as string;
}

/** Le prestataire déclare le paiement réussi, puis envoie son webhook signé. */
async function payViaWebhook(reference: string) {
  const pay = (await q('SELECT provider_reference FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1', [reference])).rows[0];
  mockProvider.setStatus(pay.provider_reference, 'succeeded');
  expect((await webhook({ eventId: 'evt-' + rnd(), providerReference: pay.provider_reference })).body.outcome).toBe('confirmed');
}

const read = async (reference: string) => (await request(app).get(`/public/orders/${reference}`)).body;

afterAll(async () => { await pool.end(); });

describe('Confirmation de vote (écran « Vote enregistré »)', () => {
  it('aucune confirmation tant que le prestataire n’a pas confirmé le paiement', async () => {
    const c = await organizerWithContest();
    const ref = await order(c.slug, [{ candidateId: c.candidates[0]!.id, quantity: 10 }]);
    const pending = await read(ref);
    expect(pending.order.status).toBe('pending');
    expect(pending.confirmation).toBeNull();
    // Refonte (capture 11) : couleur de l'événement pour l'écran de confirmation (jamais une valeur non validée)
    await q(`UPDATE contests SET theme = jsonb_set(theme, '{primaryColor}', '"#2244aa"') WHERE id = $1`, [c.id]);
    expect((await read(ref)).order.accentColor).toBe('#2244aa');
    await q(`UPDATE contests SET theme = jsonb_set(theme, '{primaryColor}', '"red;x"') WHERE id = $1`, [c.id]);
    expect((await read(ref)).order.accentColor).toBeNull();

    // Le prestataire répond encore « en attente » : toujours rien.
    const pay = (await q('SELECT provider_reference FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1', [ref])).rows[0];
    expect((await webhook({ eventId: 'evt-' + rnd(), providerReference: pay.provider_reference })).body.outcome).toBe('pending');
    expect((await read(ref)).confirmation).toBeNull();
  });

  it('après le webhook : votes comptés, Avant → Maintenant cohérents et figés', async () => {
    const c = await organizerWithContest();
    const amba = c.candidates[0]!.id;

    const first = await order(c.slug, [{ candidateId: amba, quantity: 6 }]);
    await payViaWebhook(first);
    const ref = await order(c.slug, [{ candidateId: amba, quantity: 10 }]);
    await payViaWebhook(ref);

    const body = await read(ref);
    expect(body.order.status).toBe('confirmed');
    expect(body.confirmation).toMatchObject({ counted: true, votesAdded: 10, showCounts: true, resultsVisible: true });
    expect(body.confirmation.items).toEqual([
      expect.objectContaining({ candidateId: amba, name: "Amba'a Emmanuelle Jirisse", votesAdded: 10, before: 6, after: 16 }),
    ]);

    // Un vote arrivé ensuite ne modifie pas l'instantané de cette commande…
    const later = await order(c.slug, [{ candidateId: amba, quantity: 3 }]);
    await payViaWebhook(later);
    expect((await read(ref)).confirmation.items[0]).toMatchObject({ before: 6, after: 16 });
    expect((await read(later)).confirmation.items[0]).toMatchObject({ before: 16, after: 19 });

    // … et correspond bien au classement public.
    const results = (await request(app).get(`/public/contests/${c.slug}/results`)).body;
    expect(results.results.find((x: { candidateId: string }) => x.candidateId === amba).validVotes).toBe(19);
  });

  it('vote réparti sur plusieurs candidates : une ligne par candidate', async () => {
    const c = await organizerWithContest({ maxChoicesPerVote: 2 });
    const ref = await order(c.slug, [{ candidateId: c.candidates[0]!.id, quantity: 2 }, { candidateId: c.candidates[1]!.id, quantity: 5 }]);
    await payViaWebhook(ref);
    const conf = (await read(ref)).confirmation;
    expect(conf.votesAdded).toBe(7);
    expect(conf.items.map((i: { name: string; votesAdded: number; after: number }) => [i.name, i.votesAdded, i.after]))
      .toEqual([['Bella Ngo', 5, 5], ["Amba'a Emmanuelle Jirisse", 2, 2]]);
  });

  it('résultats masqués par l’organisateur : confirmation sans aucun chiffre du classement', async () => {
    const c = await organizerWithContest({ resultsDisplay: 'hidden' });
    const ref = await order(c.slug, [{ candidateId: c.candidates[0]!.id, quantity: 4 }]);
    await payViaWebhook(ref);
    const conf = (await read(ref)).confirmation;
    expect(conf).toMatchObject({ counted: true, votesAdded: 4, showCounts: false, resultsVisible: false });
    expect(conf.items[0]).not.toHaveProperty('before');
    expect(conf.items[0]).not.toHaveProperty('after');
  });

  it('votes invalidés ensuite (fraude) : la commande n’est plus présentée comme comptée', async () => {
    const c = await organizerWithContest();
    const ref = await order(c.slug, [{ candidateId: c.candidates[0]!.id, quantity: 3 }]);
    await payViaWebhook(ref);
    await q(`UPDATE votes SET is_valid = false, invalidated_at = now(), invalidation_reason = 'test'
              WHERE order_id = (SELECT id FROM vote_orders WHERE reference = $1)`, [ref]);
    const conf = (await read(ref)).confirmation;
    expect(conf).toMatchObject({ counted: false, showCounts: false });
  });

  it('la vérification manuelle auprès du prestataire renvoie aussi la confirmation', async () => {
    const c = await organizerWithContest();
    const ref = await order(c.slug, [{ candidateId: c.candidates[1]!.id, quantity: 2 }]);
    const pay = (await q('SELECT provider_reference FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1', [ref])).rows[0];
    mockProvider.setStatus(pay.provider_reference, 'succeeded');
    const v = await request(app).post(`/public/orders/${ref}/verify`).send({});
    expect(v.status).toBe(200);
    expect(v.body.order.status).toBe('confirmed');
    expect(v.body.confirmation).toMatchObject({ counted: true, votesAdded: 2, items: [expect.objectContaining({ before: 0, after: 2 })] });
  });
});
