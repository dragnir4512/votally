import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { mockProvider } from '../src/providers';
import { pool, q } from '../src/db';

/**
 * Phase 8 — tests de charge « pertinents » : ce qui compte pour VOTALLY sous forte affluence n'est pas le débit brut
 * mais l'exactitude quand des centaines de personnes agissent en même temps (dernières places, quotas, webhooks rejoués).
 */
const app = createApp();
const rnd = () => Math.random().toString(36).slice(2, 9);
const phone = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
afterAll(async () => { await pool.end(); });

async function setup(voteType: 'free' | 'paid' = 'free') {
  const agent = request.agent(app);
  const email = `p8c-${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Charge', acceptTerms: true });
  await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
  const c = (await agent.post('/contests').send({ name: `Charge ${rnd()}`, rules: 'R', voteType, votePriceXaf: voteType === 'paid' ? 100 : 0 })).body.contest;
  const cands = (await agent.post(`/contests/${c.id}/candidates`).send([{ name: 'A' }, { name: 'B' }])).body.candidates;
  await agent.post(`/contests/${c.id}/actions/activate`).expect(200);
  return { agent, id: c.id as string, slug: c.slug as string, cands };
}

describe('Concurrence et charge', () => {
  it('dernières places : 40 achats simultanés pour 5 places VIP, jamais de survente', async () => {
    const ev = await setup();
    const tt = (await ev.agent.post(`/contests/${ev.id}/ticket-types`).send({ name: 'VIP', priceXaf: 1000, capacity: 5 })).body.ticketType;
    await ev.agent.patch(`/contests/${ev.id}/ticketing`).send({ enabled: true }).expect(200);
    const attempts = await Promise.all(Array.from({ length: 40 }, () => request(app).post(`/public/contests/${ev.slug}/ticket-orders`)
      .send({ buyerName: 'Fan', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: tt.id, quantity: 1 }] })));
    const ok = attempts.filter((r) => r.status === 201);
    expect(ok.length).toBe(5);
    expect(attempts.every((r) => r.status === 201 || (r.status >= 400 && r.status < 500))).toBe(true);   // aucune erreur 500
    await Promise.all(ok.map((r) => request(app).post(`/dev/mock-pay/ticket-orders/${r.body.reference}`).send({})));
    const sold = (await q(`SELECT count(*)::int AS n FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE t.ticket_type_id = $1 AND o.status = 'confirmed'`, [tt.id])).rows[0].n;
    expect(sold).toBe(5);
  });

  it('quota de vote gratuit : 30 requêtes simultanées du même numéro → 1 seul vote', async () => {
    const ev = await setup();
    const p = phone();
    const rs = await Promise.all(Array.from({ length: 30 }, () => request(app).post(`/public/contests/${ev.slug}/votes/free`).send({ phone: p, choices: [{ candidateId: ev.cands[0].id, quantity: 1 }] })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.some((r) => r.status >= 500)).toBe(false);
    expect((await request(app).get(`/public/contests/${ev.slug}/results`)).body.totalVotes).toBe(1);
  });

  it('webhook rejoué 25 fois en parallèle : votes crédités une seule fois, comptabilité équilibrée', async () => {
    const ev = await setup('paid');
    const o = (await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method: 'mtn_momo', phone: phone(), choices: [{ candidateId: ev.cands[0].id, quantity: 7 }] })).body;
    const ref = (await q(`SELECT p.provider_reference FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1`, [o.reference])).rows[0].provider_reference;
    mockProvider.setStatus(ref, 'succeeded');
    const raw = JSON.stringify({ eventId: `evt_${rnd()}`, providerReference: ref });
    const rs = await Promise.all(Array.from({ length: 25 }, (_, i) => {
      const body = i % 2 ? raw : JSON.stringify({ eventId: `evt_${rnd()}`, providerReference: ref });   // même événement ET événements distincts
      return request(app).post('/webhooks/payments/mock').set('content-type', 'application/json').set('x-signature', mockProvider.sign(body)).send(body);
    }));
    expect(rs.filter((r) => r.status >= 500).map((r) => JSON.stringify(r.body))).toEqual([]);
    const n = (await q(`SELECT sum(v.quantity)::int AS n FROM votes v JOIN vote_orders o ON o.id = v.order_id WHERE o.reference = $1`, [o.reference])).rows[0].n;
    expect(n).toBe(7);
    const bal = (await q(`SELECT sum(CASE direction WHEN 'debit' THEN amount_xaf ELSE -amount_xaf END)::bigint AS d FROM ledger_entries`)).rows[0].d;
    expect(Number(bal)).toBe(0);
  });

  it('pic de lecture : 300 consultations simultanées (page, résultats, découverte) sans erreur, temps médian mesuré', async () => {
    const ev = await setup();
    const paths = [`/public/contests/${ev.slug}`, `/public/contests/${ev.slug}/results`, `/public/contests/${ev.slug}/site`, '/public/events'];
    const t0 = Date.now(); const times: number[] = [];
    const rs = await Promise.all(Array.from({ length: 300 }, async (_, i) => {
      const s = Date.now(); const r = await request(app).get(paths[i % paths.length]!); times.push(Date.now() - s); return r;
    }));
    const total = Date.now() - t0;
    times.sort((a, b) => a - b);
    expect(rs.every((r) => r.status === 200)).toBe(true);
    console.log(`[charge] 300 lectures en ${total} ms ; médiane ${times[150]} ms ; p95 ${times[285]} ms (une seule instance, base locale)`);
  });
});
