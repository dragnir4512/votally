import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { mockProvider } from '../src/providers';
import { pool, q } from '../src/db';

// Phase 2 — moteur de vote commun : éléments votables génériques, catégories, sessions de vote et leurs règles,
// résultats par catégorie, visibilité, sécurité (paiement vérifié, quotas, verrous).

const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Motdepasse1';
const phone = () => '67' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');

async function signup() {
  const agent = request.agent(app);
  const email = `v${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: PASSWORD, fullName: 'Organisatrice Test', acceptTerms: true });
  expect(r.status).toBe(201);
  expect((await agent.post('/auth/verify').send({ email, code: r.body.devCode })).status).toBe(200);
  return { agent };
}

const webhook = (body: object) => {
  const raw = JSON.stringify(body);
  return request(app).post('/webhooks/payments/mock').set('content-type', 'application/json').set('x-signature', mockProvider.sign(raw)).send(raw);
};

async function primarySession(agent: request.Agent, contestId: string) {
  const r = await agent.get(`/contests/${contestId}/voting-sessions`).expect(200);
  return r.body.votingSessions.find((s: any) => s.isPrimary);
}

afterAll(async () => { await pool.end(); });

describe('Éléments votables génériques et catégories', () => {
  it('vote pour des équipes et des éléments libres, résultats globaux et par catégorie, alias /events', async () => {
    const { agent } = await signup();
    const ev = (await agent.post('/events').send({ name: `Tournoi ${rnd()}`, rules: 'Règlement', voteType: 'free' })).body.contest;
    expect(ev.id).toBeTruthy();
    const cats = (await agent.post(`/events/${ev.id}/categories`).send([{ name: 'Seniors' }, { name: 'Juniors' }]).expect(201)).body.categories;
    const [seniors, juniors] = cats;

    // Kind « other » sans libellé : refusé
    expect((await agent.post(`/events/${ev.id}/candidates`).send({ name: 'X', kind: 'other' })).status).toBe(400);
    const items = (await agent.post(`/events/${ev.id}/candidates`).send([
      { name: 'Lions FC', kind: 'team', categoryId: seniors.id, profile: { ville: 'Douala' } },
      { name: 'Aigles FC', kind: 'team', categoryId: seniors.id },
      { name: 'Ndolé de Maman', kind: 'other', kindLabel: 'Plat', categoryId: juniors.id },
      { name: 'Les Cadets', kind: 'team', categoryId: juniors.id },
    ]).expect(201)).body.candidates;
    expect(items[2]).toMatchObject({ kind: 'other', kindLabel: 'Plat' });

    // Catégorie d'un autre événement : refusée par la base (clé étrangère composite)
    const other = (await agent.post('/contests').send({ name: `Autre ${rnd()}`, rules: 'R' })).body.contest;
    const foreignCat = (await agent.post(`/contests/${other.id}/categories`).send({ name: 'Étrangère' })).body.categories[0];
    expect((await agent.patch(`/events/${ev.id}/candidates/${items[0].id}`).send({ categoryId: foreignCat.id })).status).toBe(409);

    await agent.post(`/events/${ev.id}/actions/activate`).expect(200);
    const pub = (await request(app).get(`/public/events/${ev.slug}`).expect(200)).body;
    expect(pub.categories.map((c: any) => c.name)).toEqual(['Seniors', 'Juniors']);
    expect(pub.votingSessions).toHaveLength(1);
    expect(pub.votingSessions[0]).toMatchObject({ isPrimary: true, status: 'open', isOpenNow: true, voteType: 'free' });
    expect(pub.candidates.find((c: any) => c.name === 'Lions FC')).toMatchObject({ kind: 'team', categoryId: seniors.id, profile: { ville: 'Douala' } });

    for (const [cand, n] of [[items[0], 3], [items[1], 1], [items[2], 2]] as const) {
      for (let i = 0; i < n; i++) {
        expect((await request(app).post(`/public/contests/${ev.slug}/votes/free`).send({ phone: phone(), choices: [{ candidateId: cand.id, quantity: 1 }] })).status).toBe(201);
      }
    }
    const res = (await request(app).get(`/public/events/${ev.slug}/results`).expect(200)).body;
    expect(res.totalVotes).toBe(6);
    expect(res.results[0]).toMatchObject({ name: 'Lions FC', validVotes: 3, rank: 1, categoryRank: 1, percent: 50 });
    const bySeniors = res.byCategory.find((g: any) => g.categoryId === seniors.id);
    expect(bySeniors).toMatchObject({ categoryName: 'Seniors', totalVotes: 4 });
    expect(bySeniors.results.map((r: any) => [r.name, r.categoryRank, r.percent])).toEqual([['Lions FC', 1, 75], ['Aigles FC', 2, 25]]);
    const byJuniors = res.byCategory.find((g: any) => g.categoryId === juniors.id);
    expect(byJuniors.results[0]).toMatchObject({ name: 'Ndolé de Maman', kindLabel: 'Plat', categoryRank: 1 });

    // Les totaux par session et par concours restent identiques
    expect((await q('SELECT count(*)::int AS n FROM voting_counts_integrity WHERE contest_id = $1', [ev.id])).rows[0].n).toBe(0);
    // Une catégorie utilisée ne se supprime pas : on la désactive
    expect((await agent.delete(`/events/${ev.id}/categories/${seniors.id}`)).status).toBe(422);
    expect((await agent.patch(`/events/${ev.id}/categories/${seniors.id}`).send({ isActive: false })).body.category.isActive).toBe(false);
  });
});

describe('Publication et ouverture des votes séparées', () => {
  it('un événement publié n\'accepte des votes qu\'après l\'ouverture de la session', async () => {
    const { agent } = await signup();
    const c = (await agent.post('/contests').send({ name: `Gala ${rnd()}`, rules: 'R', voteType: 'free' })).body.contest;
    const [a] = (await agent.post(`/contests/${c.id}/candidates`).send([{ name: 'A', kind: 'artist' }, { name: 'B', kind: 'artist' }])).body.candidates;
    const s = await primarySession(agent, c.id);
    expect(s).toMatchObject({ status: 'scheduled', opensWithEvent: true });

    // Ouvrir les votes avant de publier l'événement : refusé
    expect((await agent.post(`/contests/${c.id}/voting-sessions/${s.id}/actions/open`)).status).toBe(422);

    await agent.patch(`/contests/${c.id}/voting-sessions/${s.id}`).send({ opensWithEvent: false }).expect(200);
    await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
    expect((await primarySession(agent, c.id)).status).toBe('scheduled');          // site publié, votes pas encore ouverts

    const early = await request(app).post(`/public/contests/${c.slug}/votes/free`).send({ phone: phone(), choices: [{ candidateId: a.id, quantity: 1 }] });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('voting_not_started');
    // Même en contournant l'API, la base refuse la commande
    await expect(q(`INSERT INTO vote_orders (contest_id, kind, votes_count, voter_phone_hash, expires_at) VALUES ($1,'free',1,'\\x01',now()+interval '15 min')`, [c.id]))
      .rejects.toThrow(/n'accepte pas de votes/);

    const opened = (await agent.post(`/contests/${c.id}/voting-sessions/${s.id}/actions/open`).expect(200)).body.votingSession;
    expect(opened).toMatchObject({ status: 'open', isOpenNow: true });
    expect((await request(app).post(`/public/contests/${c.slug}/votes/free`).send({ phone: phone(), choices: [{ candidateId: a.id, quantity: 1 }] })).status).toBe(201);

    // Pause de la session (le site reste publié), puis clôture de l'événement : toutes ses sessions se ferment
    await agent.post(`/contests/${c.id}/voting-sessions/${s.id}/actions/pause`).expect(200);
    expect((await request(app).post(`/public/contests/${c.slug}/votes/free`).send({ phone: phone(), choices: [{ candidateId: a.id, quantity: 1 }] })).body.error.code).toBe('voting_paused');
    await agent.post(`/contests/${c.id}/actions/close`).expect(200);
    expect((await primarySession(agent, c.id)).status).toBe('closed');
  });
});

describe('Règles de vote configurables', () => {
  it('session secondaire payante limitée à une catégorie, avec pack, plafonds et paiement vérifié côté serveur', async () => {
    const { agent } = await signup();
    const c = (await agent.post('/contests').send({ name: `Awards ${rnd()}`, rules: 'R', voteType: 'free' })).body.contest;
    const [music, film] = (await agent.post(`/contests/${c.id}/categories`).send([{ name: 'Musique' }, { name: 'Film' }])).body.categories;
    const [m1, m2, f1] = (await agent.post(`/contests/${c.id}/candidates`).send([
      { name: 'Artiste 1', kind: 'artist', categoryId: music.id }, { name: 'Artiste 2', kind: 'artist', categoryId: music.id },
      { name: 'Film 1', kind: 'artwork', categoryId: film.id }, { name: 'Film 2', kind: 'artwork', categoryId: film.id },
    ])).body.candidates;

    // Limites plateforme et cohérence
    expect((await agent.post(`/contests/${c.id}/voting-sessions`).send({ name: 'Trop cher', voteType: 'paid', votePriceXaf: 500000 })).status).toBe(422);
    expect((await agent.post(`/contests/${c.id}/voting-sessions`).send({ name: 'Incohérent', voteType: 'free', votePriceXaf: 100 })).status).toBe(422);

    const prize = (await agent.post(`/contests/${c.id}/voting-sessions`).send({
      name: 'Prix du public — Musique', categoryId: music.id, voteType: 'paid', votePriceXaf: 200, maxChoicesPerVote: 2,
      maxVotesPerOrder: 20, maxVotesPerVoter: 25, resultsDisplay: 'hidden', participationConditions: 'Un numéro camerounais par votant',
    }).expect(201)).body.votingSession;
    expect(prize).toMatchObject({ isPrimary: false, status: 'scheduled', opensWithEvent: false, votePriceXaf: 200 });
    const pack = (await agent.post(`/contests/${c.id}/packs`).send({ votesCount: 10, priceXaf: 1800, votingSessionId: prize.id }).expect(201)).body.pack;

    await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
    // La session principale (gratuite) suit l'événement ; la session « Musique » attend son ouverture manuelle
    await agent.post(`/contests/${c.id}/voting-sessions/${prize.id}/actions/open`).expect(200);

    const pub = (await request(app).get(`/public/contests/${c.slug}`)).body;
    expect(pub.contest.voteType).toBe('free');                                       // page historique : session principale
    expect(pub.packs).toHaveLength(0);
    const pubPrize = pub.votingSessions.find((s: any) => s.id === prize.id);
    expect(pubPrize).toMatchObject({ voteType: 'paid', categoryId: music.id, resultsVisible: false, participationConditions: 'Un numéro camerounais par votant' });
    expect(pubPrize.packs[0]).toMatchObject({ votesCount: 10, priceXaf: 1800 });

    const base = { method: 'mtn_momo', phone: '699123456', votingSessionId: prize.id };
    // Élément hors de la catégorie de la session
    expect((await request(app).post(`/public/contests/${c.slug}/orders`).send({ ...base, choices: [{ candidateId: f1.id, quantity: 1 }] })).body.error.code).toBe('invalid_candidate');
    // Plafond par commande
    expect((await request(app).post(`/public/contests/${c.slug}/quote`).send({ ...base, choices: [{ candidateId: m1.id, quantity: 21 }] })).body.error.code).toBe('too_many_votes');
    // Vote gratuit sur une session payante
    expect((await request(app).post(`/public/contests/${c.slug}/votes/free`).send({ phone: phone(), votingSessionId: prize.id, choices: [{ candidateId: m1.id, quantity: 1 }] })).body.error.code).toBe('free_votes_closed');
    // Pack d'une autre session refusé sur la session principale
    expect((await request(app).post(`/public/contests/${c.slug}/quote`).send({ method: 'mtn_momo', packId: pack.id, choices: [{ candidateId: m1.id, quantity: 10 }] })).status).toBe(409);

    const quote = (await request(app).post(`/public/contests/${c.slug}/quote`).send({ ...base, packId: pack.id, choices: [{ candidateId: m1.id, quantity: 6 }, { candidateId: m2.id, quantity: 4 }] })).body;
    expect(quote).toMatchObject({ votes: 10, subtotalXaf: 1800 });
    const order = await request(app).post(`/public/contests/${c.slug}/orders`).send({ ...base, packId: pack.id, choices: [{ candidateId: m1.id, quantity: 6 }, { candidateId: m2.id, quantity: 4 }] });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    expect(order.body).toMatchObject({ subtotalXaf: 1800, totalXaf: quote.totalXaf, status: 'pending' });

    // Aucun vote tant que le paiement n'est pas confirmé par le prestataire (vérification serveur à serveur)
    const ref = (await q('SELECT provider_reference AS r FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1', [order.body.reference])).rows[0].r;
    expect((await webhook({ eventId: 'e-' + rnd(), providerReference: ref })).body.outcome).toBe('pending');
    expect((await agent.get(`/contests/${c.id}/voting-sessions/${prize.id}/results`)).body.totalVotes).toBe(0);
    await expect(q('UPDATE vote_orders SET status = \'confirmed\' WHERE reference = $1', [order.body.reference])).rejects.toThrow(/aucun paiement réussi/);

    mockProvider.setStatus(ref, 'succeeded');
    expect((await webhook({ eventId: 'e-' + rnd(), providerReference: ref })).body.outcome).toBe('confirmed');
    const res = (await agent.get(`/contests/${c.id}/voting-sessions/${prize.id}/results`).expect(200)).body;
    expect(res).toMatchObject({ totalVotes: 10 });
    expect(res.results.map((r: any) => [r.name, r.validVotes, r.paidVotes])).toEqual([['Artiste 1', 6, 6], ['Artiste 2', 4, 4]]);
    expect(res.results.find((r: any) => r.name === 'Film 1')).toBeUndefined();     // hors catégorie de la session
    const primaryRes = (await agent.get(`/contests/${c.id}/voting-sessions/${(await primarySession(agent, c.id)).id}/results`)).body;
    expect(primaryRes.totalVotes).toBe(0);                                          // les sessions ne se mélangent pas

    // Plafond par votant sur la session (10 déjà commandés + 20 > 25)
    const capped = await request(app).post(`/public/contests/${c.slug}/orders`).send({ ...base, choices: [{ candidateId: m1.id, quantity: 20 }] });
    expect(capped.body.error.code).toBe('voter_limit_reached');

    // Résultats masqués au public, puis classement publié par l'organisatrice
    expect((await request(app).get(`/public/contests/${c.slug}/results?session=${prize.id}`)).status).toBe(403);
    await agent.post(`/contests/${c.id}/voting-sessions/${prize.id}/actions/publish-results`).expect(200);
    const published = (await request(app).get(`/public/contests/${c.slug}/results?session=${prize.id}`).expect(200)).body;
    expect(published.results[0]).toMatchObject({ name: 'Artiste 1', rank: 1, validVotes: 6, percent: 60 });

    // Classement sans nombre de votes
    await agent.patch(`/contests/${c.id}/voting-sessions/${prize.id}`).send({ showVoteCounts: false }).expect(200);
    const rankOnly = (await request(app).get(`/public/contests/${c.slug}/results?session=${prize.id}`).expect(200)).body;
    expect(rankOnly.totalVotes).toBeUndefined();
    expect(rankOnly.results[0]).toEqual(expect.objectContaining({ name: 'Artiste 1', rank: 1 }));
    expect(rankOnly.results[0].validVotes).toBeUndefined();

    // Historique des opérations et chronologie des votes
    const hist = (await agent.get(`/contests/${c.id}/voting-sessions/${prize.id}/history`).expect(200)).body;
    expect(hist.timeline.reduce((s: number, x: any) => s + Number(x.validVotes), 0)).toBe(10);
    expect(hist.operations.find((o: any) => o.reference === order.body.reference)).toMatchObject({ status: 'confirmed', subtotalXaf: 1800 });
    expect(hist.operations[0].choices.length).toBeGreaterThan(0);

    // Verrous après ouverture : prix et type figés (la base refuse), dates et textes modifiables
    expect((await agent.patch(`/contests/${c.id}/voting-sessions/${prize.id}`).send({ votePriceXaf: 300 })).status).toBe(422);
    await agent.patch(`/contests/${c.id}/voting-sessions/${prize.id}`).send({ specificRules: 'Votes clos à 20 h', endsAt: new Date(Date.now() + 86400000).toISOString() }).expect(200);
    // Session ouverte : non supprimable
    expect((await agent.delete(`/contests/${c.id}/voting-sessions/${prize.id}`)).status).toBe(422);
    expect((await q('SELECT count(*)::int AS n FROM voting_counts_integrity WHERE contest_id = $1', [c.id])).rows[0].n).toBe(0);
  });

  it('les règles de la session principale restent synchronisées avec le concours', async () => {
    const { agent } = await signup();
    const c = (await agent.post('/contests').send({ name: `Synchro ${rnd()}`, rules: 'R', voteType: 'paid', votePriceXaf: 100 })).body.contest;
    const s = await primarySession(agent, c.id);
    expect(s).toMatchObject({ voteType: 'paid', votePriceXaf: 100 });
    await agent.patch(`/contests/${c.id}`).send({ votePriceXaf: 250, maxChoicesPerVote: 3 }).expect(200);
    expect(await primarySession(agent, c.id)).toMatchObject({ votePriceXaf: 250, maxChoicesPerVote: 3 });
    await agent.patch(`/contests/${c.id}/voting-sessions/${s.id}`).send({ voteType: 'mixed', votePriceXaf: 150, freeVotesPerPeriod: 2 }).expect(200);
    expect((await agent.get(`/contests/${c.id}`)).body.contest).toMatchObject({ voteType: 'mixed', votePriceXaf: 150, freeVotesPerPeriod: 2 });
  });

  it('droits : le co-organisateur modifie les textes, pas les règles ; l\'observateur lit seulement', async () => {
    const owner = await signup();
    const c = (await owner.agent.post('/contests').send({ name: `Droits ${rnd()}`, rules: 'R' })).body.contest;
    const s = await primarySession(owner.agent, c.id);
    const invite = async (role: string) => {
      const token = (await owner.agent.post(`/contests/${c.id}/members/invite`).send({ role })).body.inviteToken;
      const u = await signup();
      await u.agent.post('/contests/invitations/accept').send({ token }).expect(200);
      return u.agent;
    };
    const manager = await invite('manager'); const viewer = await invite('viewer');
    await manager.patch(`/contests/${c.id}/voting-sessions/${s.id}`).send({ participationConditions: 'Majeur' }).expect(200);
    expect((await manager.patch(`/contests/${c.id}/voting-sessions/${s.id}`).send({ maxVotesPerVoter: 5 })).status).toBe(403);
    expect((await manager.post(`/contests/${c.id}/voting-sessions/${s.id}/actions/publish-results`)).status).toBe(403);
    await manager.post(`/contests/${c.id}/categories`).send({ name: 'Catégorie' }).expect(201);
    await viewer.get(`/contests/${c.id}/voting-sessions/${s.id}/results`).expect(200);
    expect((await viewer.post(`/contests/${c.id}/categories`).send({ name: 'Non' })).status).toBe(403);
    expect((await viewer.get(`/contests/${c.id}/voting-sessions/${s.id}/history`)).status).toBe(403);
    expect((await request(app).get(`/contests/${c.id}/voting-sessions`)).status).toBe(401);
  });
});
