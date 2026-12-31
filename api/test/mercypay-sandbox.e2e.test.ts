import { createHmac, randomBytes } from 'node:crypto';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Tests de bout en bout contre la VRAIE sandbox Mercy Pay (aucun argent réel).
 * Ignorés sans clé : `MERCYPAY_SANDBOX_API_KEY` (secret GitHub du même nom, ou variable locale).
 * Garde-fou : refus si la clé n'est pas une clé sandbox (mp_sandbox_…).
 *
 * Les numéros de test et leur issue (réussi / échoué / en attente) sont lus dans l'API officielle
 * GET /api/v1/test_helpers/mobile_money_numbers : rien n'est recopié en dur.
 */
const SANDBOX_KEY = process.env.MERCYPAY_SANDBOX_API_KEY ?? '';
const enabled = SANDBOX_KEY.startsWith('mp_sandbox_');
const BASE = process.env.MERCYPAY_SANDBOX_API_BASE_URL || 'https://mercy-pay.com';
// La sandbox ne peut pas joindre ce runner : la réception est rejouée avec l'événement réel lu par l'API,
// signé localement avec ce secret (ou celui de l'endpoint sandbox s'il est fourni).
const WEBHOOK_SECRET = process.env.MERCYPAY_SANDBOX_WEBHOOK_SECRET || 'whsec_local_' + randomBytes(12).toString('hex');
const WAIT_MS = Number(process.env.MERCYPAY_SANDBOX_WAIT_MS ?? 90_000);

if (enabled) {
  Object.assign(process.env, {
    PAYMENT_PROVIDER: 'mercypay', PAYOUT_PROVIDER: 'mercypay', MERCYPAY_API_KEY: SANDBOX_KEY, MERCYPAY_WEBHOOK_SECRET: WEBHOOK_SECRET, MERCYPAY_API_BASE_URL: BASE,
  });
}

if (!enabled) {
  describe.skip('Mercy Pay — sandbox réelle (MERCYPAY_SANDBOX_API_KEY absente ou non sandbox)', () => { it('ignoré', () => {}); });
}

if (enabled) describe('Mercy Pay — sandbox réelle, de bout en bout', async () => {
  const { createApp } = await import('../src/app');
  const { pool, q } = await import('../src/db');
  const app = createApp();
  afterAll(async () => { await pool.end(); });

  const api = async (path: string) => {
    const r = await fetch(`${BASE}/api/v1${path}`, { headers: { Authorization: `Bearer ${SANDBOX_KEY}`, Accept: 'application/json' } });
    const body = await r.json();
    if (!r.ok) throw new Error(`Sandbox ${path} : HTTP ${r.status} ${JSON.stringify(body).slice(0, 300)}`);
    return body as any;
  };
  const numbers: Array<{ provider: string; phone: string; applies_to: string; outcome: string }> =
    (await api('/test_helpers/mobile_money_numbers?country=CMR')).data;
  const pick = (outcome: string) => {
    const n = numbers.find((x) => x.applies_to === 'payment' && x.outcome === outcome && (x.provider === 'MTN_MOMO_CMR' || x.provider === 'ORANGE_CMR'));
    if (!n) throw new Error(`Aucun numéro de test sandbox « ${outcome} » pour le Cameroun`);
    return { phone: n.phone.replace(/^237/, ''), method: n.provider === 'ORANGE_CMR' ? 'orange_money' : 'mtn_momo' };
  };

  /** Soldes marchands sandbox : un par opérateur. Un retrait part du solde de l'opérateur du bénéficiaire. */
  const wallets = async (label: string) => {
    const list = ((await api('/wallets?limit=100')).data as any[]).filter((w) => w.channel === 'mobile_money' && w.country === 'CMR')
      .map((w) => ({ provider: w.provider as string, available: w.available_balance as number, pending: w.pending_balance as number }));
    console.info('[sandbox bilan] soldes marchands', label, JSON.stringify(list));
    return list;
  };

  const rnd = () => Math.random().toString(36).slice(2, 9);
  async function event() {
    const agent = request.agent(app);
    const email = `sbx-${rnd()}@test.cm`;
    const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Sandbox Mercy', acceptTerms: true });
    await agent.post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
    const c = await agent.post('/contests').send({ name: `Sandbox ${rnd()}`, rules: 'Règlement', voteType: 'paid', votePriceXaf: 100 });
    const id = c.body.contest.id as string;
    const cands = await agent.post(`/contests/${id}/candidates`).send([{ name: 'Alice' }, { name: 'Bella' }]);
    await agent.post(`/contests/${id}/actions/activate`).expect(200);
    return { agent, id, slug: c.body.contest.slug as string, candidateId: cands.body.candidates[0].id as string };
  }
  async function until(fn: () => Promise<string>, done: (s: string) => boolean) {
    const end = Date.now() + WAIT_MS;
    let last = '';
    while (Date.now() < end) {
      last = await fn();
      if (done(last)) return last;
      await new Promise((r) => setTimeout(r, 3000));
    }
    return last;
  }
  const verifyVote = async (ref: string) => (await request(app).post(`/public/orders/${ref}/verify`).send({})).body.order?.status as string;

  it('vote payé : création, statut vérifié, confirmation, webhook réel rejoué, double confirmation impossible', async () => {
    const ev = await event();
    const { phone, method } = pick('succeeded');
    const order = await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method, phone, choices: [{ candidateId: ev.candidateId, quantity: 2 }] });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    const ref = order.body.reference as string;
    expect(await until(() => verifyVote(ref), (s) => s === 'confirmed')).toBe('confirmed');

    const pay = (await q(`SELECT p.provider_reference FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1`, [ref])).rows[0];
    const remote = (await api(`/payments/${pay.provider_reference}`)).data;
    expect(remote).toMatchObject({ status: 'succeeded', currency: 'XAF', livemode: false, metadata: { votally_reference: ref, votally_type: 'vote', votally_event_id: ev.id } });

    // Événement réel émis par la sandbox pour CE paiement, rejoué sur notre endpoint.
    const events = (await api('/events?type=payment.succeeded&limit=50')).data as any[];
    const evt = events.find((e) => e.data?.id === pay.provider_reference);
    if (evt) {
      const raw = JSON.stringify(evt);
      const t = Math.floor(Date.now() / 1000);
      const sig = `t=${t},v1=${createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex')}`;
      const first = await request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json').set('MercyPay-Signature', sig).send(raw);
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      expect(['already_confirmed']).toContain(first.body.outcome);
      const again = await request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json').set('MercyPay-Signature', sig).send(raw);
      expect(again.body.duplicate).toBe(true);
      const bad = await request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json').set('MercyPay-Signature', `t=${t},v1=00`).send(raw);
      expect(bad.status).toBe(401);
    } else {
      console.warn('Événement payment.succeeded pas encore listé par la sandbox : rejeu du webhook non exécuté.');
    }
    const votes = await q('SELECT sum(v.quantity)::int AS n FROM votes v JOIN vote_orders o ON o.id = v.order_id WHERE o.reference = $1', [ref]);
    expect(votes.rows[0].n).toBe(2);
  }, WAIT_MS + 60_000);

  it('vote échoué : le paiement est clos en échec, aucun vote', async () => {
    const ev = await event();
    const { phone, method } = pick('failed');
    const order = await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method, phone, choices: [{ candidateId: ev.candidateId, quantity: 1 }] });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    const ref = order.body.reference as string;
    const status = await until(async () => {
      await request(app).post(`/public/orders/${ref}/verify`).send({});
      return (await q(`SELECT p.status FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1`, [ref])).rows[0].status;
    }, (s) => s !== 'pending' && s !== 'initiated');
    expect(status).toBe('failed');
    expect(await verifyVote(ref)).not.toBe('confirmed');
  }, WAIT_MS + 60_000);

  it('vote en attente : reste en attente, jamais confirmé', async () => {
    const ev = await event();
    const { phone, method } = pick('pending');
    const order = await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method, phone, choices: [{ candidateId: ev.candidateId, quantity: 1 }] });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    await new Promise((r) => setTimeout(r, 8000));
    expect(await verifyVote(order.body.reference)).toBe('pending');
  }, 60_000);

  it('billet payé : billets émis une seule fois', async () => {
    const ev = await event();
    const type = await ev.agent.post(`/contests/${ev.id}/ticket-types`).send({ name: 'Standard', priceXaf: 2000 });
    await ev.agent.patch(`/contests/${ev.id}/ticketing`).send({ enabled: true }).expect(200);
    const { phone, method } = pick('succeeded');
    const buy = await request(app).post(`/public/contests/${ev.slug}/ticket-orders`).send({
      buyerName: 'Sandbox Acheteuse', phone, method, items: [{ ticketTypeId: type.body.ticketType.id, quantity: 1 }],
    });
    expect(buy.status, JSON.stringify(buy.body)).toBe(201);
    const ref = buy.body.reference as string;
    const verify = async () => (await request(app).post(`/public/ticket-orders/${ref}/verify`).send({})).body.order?.status as string;
    expect(await until(verify, (s) => s === 'confirmed')).toBe('confirmed');
    expect(await verify()).toBe('confirmed');
    const tickets = await q('SELECT count(*)::int AS n FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE o.reference = $1', [ref]);
    expect(tickets.rows[0].n).toBe(1);
  }, WAIT_MS + 60_000);

  it('billet refusé : aucun billet émis', async () => {
    const ev = await event();
    const type = await ev.agent.post(`/contests/${ev.id}/ticket-types`).send({ name: 'Standard', priceXaf: 1000 });
    await ev.agent.patch(`/contests/${ev.id}/ticketing`).send({ enabled: true }).expect(200);
    const { phone, method } = pick('failed');
    const buy = await request(app).post(`/public/contests/${ev.slug}/ticket-orders`).send({
      buyerName: 'Sandbox Refus', phone, method, items: [{ ticketTypeId: type.body.ticketType.id, quantity: 1 }],
    });
    expect(buy.status, JSON.stringify(buy.body)).toBe(201);
    const ref = buy.body.reference as string;
    const status = await until(async () => {
      await request(app).post(`/public/ticket-orders/${ref}/verify`).send({});
      return (await q(`SELECT p.status FROM ticket_payments p JOIN ticket_orders o ON o.id = p.order_id WHERE o.reference = $1`, [ref])).rows[0].status;
    }, (s) => s !== 'pending' && s !== 'initiated');
    expect(status).toBe('failed');
    expect((await q('SELECT count(*)::int AS n FROM tickets t JOIN ticket_orders o ON o.id = t.order_id WHERE o.reference = $1', [ref])).rows[0].n).toBe(0);
    console.info('[sandbox bilan] billet refusé', status);
  }, WAIT_MS + 60_000);

  it('carte bancaire : page de paiement Mercy Pay créée, commande en attente tant que rien n\'est payé', async () => {
    const ev = await event();
    const order = await request(app).post(`/public/contests/${ev.slug}/orders`).send({
      method: 'card', phone: '677000333', email: 'sandbox@test.cm', choices: [{ candidateId: ev.candidateId, quantity: 20 }],
    });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    const ref = order.body.reference as string;
    const session = (await q(`SELECT p.provider_reference FROM payments p JOIN vote_orders o ON o.id = p.order_id WHERE o.reference = $1`, [ref])).rows[0].provider_reference as string;
    expect(session).toMatch(/^cs_/);
    const remote = (await api(`/checkout_sessions/${session}`)).data;
    expect(remote).toMatchObject({ amount: order.body.totalXaf, currency: 'XAF', livemode: false, metadata: { votally_reference: ref } });
    expect(new URL(remote.checkout_url).hostname).toBe(new URL(BASE).hostname);
    expect((await fetch(remote.checkout_url)).status).toBe(200);          // la page hébergée s'ouvre réellement
    expect(await verifyVote(ref)).toBe('pending');
    expect((await q('SELECT count(*)::int AS n FROM votes v JOIN vote_orders o ON o.id = v.order_id WHERE o.reference = $1', [ref])).rows[0].n).toBe(0);
    // Page sandbox (30 min, aucun argent réel) : à payer à la main avec la carte de test 4242 4242 4242 4242.
    console.info('[sandbox bilan] carte : session', remote.status, remote.checkout_url);
  }, 60_000);

  it('carte bancaire payée : la dernière session réglée avec la carte de test est lue comme réussie', async () => {
    const { mercyPayProvider } = await import('../src/providers/mercypay');
    const list = (await api('/checkout_sessions?limit=100')).data as any[];
    const paid = list.find((x) => x.status === 'completed' && x.metadata?.votally_reference);
    if (!paid) { console.info('[sandbox bilan] carte payée : aucune session réglée récemment, non vérifié'); return; }
    const v = await mercyPayProvider.verify(paid.id);
    console.info('[sandbox bilan] carte payée', paid.id, JSON.stringify(v));
    expect(v).toMatchObject({ status: 'succeeded', amountXaf: paid.amount, currency: 'XAF', merchantReference: paid.metadata.votally_reference });
  }, 60_000);

  /**
   * Parcours complet d'un retrait, tel que l'organisateur le vit : votes payés (sandbox), identité validée, numéro vérifié,
   * code de confirmation, demande envoyée à Mercy Pay, issue lue chez Mercy Pay, webhook réel rejoué. L'issue dépend de la
   * sandbox (numéro refusé, solde marchand épuisé, voire succès) : dans tous les cas, le solde doit rester exact.
   */
  it('retrait complet d\'un organisateur : le solde reste exact quelle que soit l\'issue', async () => {
    const { settlePayouts } = await import('../src/payouts');
    const ev = await event();
    const { phone, method } = pick('succeeded');
    const order = await request(app).post(`/public/contests/${ev.slug}/orders`).send({ method, phone, choices: [{ candidateId: ev.candidateId, quantity: 200 }] });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    expect(await until(() => verifyVote(order.body.reference), (s) => s === 'confirmed')).toBe('confirmed');
    const balance = async () => (await ev.agent.get('/me/balance')).body.balance;
    expect(await balance()).toMatchObject({ totalXaf: 18_400, withdrawableXaf: 18_400, inFlightXaf: 0 });          // 20 000 − 8 %

    const png = await sharp({ create: { width: 800, height: 500, channels: 3, background: '#335599' } }).png().toBuffer();
    const doc = await ev.agent.post('/me/kyc/documents?kind=id').set('content-type', 'image/png').send(png);
    // Le numéro « paiement réussi » (issue non documentée pour un retrait), puis le numéro officiel « retrait échoué » d'Orange :
    // si le solde marchand Orange ne suffit pas, VOTALLY doit d'abord le compléter depuis MTN.
    const failing = numbers.find((x) => x.applies_to === 'payout' && x.provider === 'ORANGE_CMR') ?? numbers.find((x) => x.applies_to === 'payout')!;
    const targets = [
      { label: 'numéro de paiement « réussi »', phone, method, amount: 5000 },
      { label: 'numéro de retrait « échec »', phone: failing.phone.replace(/^237/, ''), method: failing.provider === 'ORANGE_CMR' ? 'orange_money' : 'mtn_momo', amount: 6000 },
    ];
    const kyc = await ev.agent.post('/me/kyc').send({ type: 'individual', legalName: 'Sandbox Retrait', idDocumentType: 'cni', idDocumentKey: doc.body.key,
      payoutMethod: targets[0]!.method, payoutPhone: targets[0]!.phone, payoutAccountName: 'SANDBOX RETRAIT' });
    expect(kyc.status, JSON.stringify(kyc.body)).toBe(201);
    const admin = request.agent(app);
    const adminEmail = `sbx-admin-${rnd()}@test.cm`;
    const reg = await admin.post('/auth/register').send({ email: adminEmail, password: 'Motdepasse1', fullName: 'Admin Sandbox', acceptTerms: true });
    const adminId = (await admin.post('/auth/verify').send({ email: adminEmail, code: reg.body.devCode })).body.user.id;
    await q(`UPDATE users SET role = 'admin' WHERE id = $1`, [adminId]);
    await admin.post(`/admin/kyc/${kyc.body.kyc.id}/approve`).send({ nameChecked: true }).expect(200);

    let expectedTotal = 18_400;
    for (const target of targets) {
      await wallets(`avant retrait vers ${target.method} (votes payés par ${method})`);
      await ev.agent.put('/me/payout-destinations/primary').send({ method: target.method, phone: target.phone, accountName: 'SANDBOX RETRAIT' }).expect(200);
      await q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE purpose IN ('payout_destination','payout')`);
      const ch = await ev.agent.post('/me/payout-destinations/primary/challenge').send({}).expect(200);
      await ev.agent.post('/me/payout-destinations/primary/verify').send({ challenge: ch.body.challenge, code: ch.body.devCode }).expect(200);
      const otp = await ev.agent.post('/payouts/otp').send({ amountXaf: target.amount, channel: 'email' }).expect(200);
      const res = await ev.agent.post('/payouts').send({ amountXaf: target.amount, code: otp.body.devCode, challenge: otp.body.challenge });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const id = res.body.payout.id as string;
      if (['requested', 'processing'].includes(res.body.payout.status)) {
        expect(await balance()).toMatchObject({ withdrawableXaf: expectedTotal - target.amount, inFlightXaf: target.amount });       // somme réservée
      }
      const row = async () => (await q('SELECT * FROM payouts WHERE id = $1', [id])).rows[0];
      const end = Date.now() + 45_000;
      while (['requested', 'processing'].includes((await row()).status) && Date.now() < end) {
        await new Promise((r) => setTimeout(r, 3000));
        await settlePayouts(0);
      }
      const final = await row();
      console.info('[sandbox bilan] retrait complet', target.label, JSON.stringify({ status: final.status, providerStatus: final.provider_status, code: final.provider_failure_code,
        reason: final.failure_reason, fee: final.provider_fee_xaf, net: final.provider_net_xaf, ref: final.provider_reference }));

      // Événement réel émis par la sandbox pour ce retrait, rejoué signé sur notre endpoint : aucun double effet.
      if (final.provider_reference && ['succeeded', 'failed'].includes(final.status)) {
        const type = final.status === 'succeeded' ? 'payout.paid' : 'payout.failed';
        const evt = ((await api(`/events?type=${type}&limit=50`)).data as any[]).find((e) => e.data?.id === final.provider_reference);
        console.info('[sandbox bilan] webhook', type, evt ? 'réel rejoué' : 'non listé par la sandbox');
        if (evt) {
          const raw = JSON.stringify(evt);
          const t = Math.floor(Date.now() / 1000);
          const sig = `t=${t},v1=${createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex')}`;
          const send = () => request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json').set('MercyPay-Signature', sig).send(raw);
          expect((await send()).body).toMatchObject({ received: true, payoutStatus: final.status });
          expect((await send()).body).toMatchObject({ duplicate: true });
        }
      }

      const entries = (await q(`SELECT e.direction, sum(e.amount_xaf)::int AS n FROM ledger_transactions t JOIN ledger_entries e ON e.transaction_id = t.id WHERE t.payout_id = $1 GROUP BY 1 ORDER BY 1`, [id])).rows;
      if (final.status === 'succeeded') {
        expectedTotal -= target.amount;
        expect(entries).toEqual([{ direction: 'credit', n: target.amount }, { direction: 'debit', n: target.amount }]);
      } else expect(entries).toEqual([]);                                                                          // rien de débité sans succès
      const inFlight = ['requested', 'processing'].includes(final.status) ? target.amount : 0;
      expect(await balance()).toMatchObject({ totalXaf: expectedTotal, withdrawableXaf: expectedTotal - inFlight, inFlightXaf: inFlight });
      if (inFlight) break;                                                                                         // jamais tranché par la sandbox : rien d'autre à conclure
    }
  }, WAIT_MS + 180_000);

  /**
   * Retraits : la documentation indique « Clé live seulement », mais la sandbox accepte les retraits
   * (constaté en CI le 5/12/2026). Les numéros de test « retrait » officiels sont lus dans l'API.
   * Pour chacun : création, idempotence réelle (même clé = même retrait), suivi par GET /payouts/{id}
   * jusqu'à l'issue annoncée. Un refus « solde insuffisant » (422, solde sandbox épuisé) est une issue
   * documentée : il doit être traité comme un échec net, sans retrait créé.
   */
  it('retraits sandbox : création idempotente, suivi jusqu\'à l\'issue annoncée, commission observée', async () => {
    const { mercyPayProvider } = await import('../src/providers/mercypay');
    const payoutNumbers = numbers.filter((x) => x.applies_to === 'payout' && (x.provider === 'MTN_MOMO_CMR' || x.provider === 'ORANGE_CMR'));
    console.info('[sandbox retrait] numéros de test', JSON.stringify(payoutNumbers.map((n) => ({ provider: n.provider, outcome: n.outcome }))));
    expect(payoutNumbers.length, 'aucun numéro de test « retrait » pour le Cameroun').toBeGreaterThan(0);
    const expected: Record<string, string> = { succeeded: 'succeeded', paid: 'succeeded', failed: 'failed' };
    const method = (n: { provider: string }) => (n.provider === 'ORANGE_CMR' ? 'orange_money' : 'mtn_momo') as 'mtn_momo' | 'orange_money';

    /** Crée un retrait sandbox et le suit jusqu'à son issue (le solde sandbox est rendu quand il échoue). */
    async function run(n: { provider: string; phone: string; outcome: string }, amountXaf: number) {
      const input = { reference: crypto.randomUUID(), amountXaf, netXaf: amountXaf, method: method(n), phone: n.phone, name: 'SANDBOX VOTALLY' };
      const created = await mercyPayProvider.disburse(input);
      if (created.status === 'failed' && !created.providerReference) {
        expect(created.failureCode).toBe('validation_failed');          // refus net : solde sandbox insuffisant
        return { created, final: created };
      }
      expect(created.providerReference).toMatch(/^po_/);
      expect((await mercyPayProvider.disburse(input)).providerReference).toBe(created.providerReference);   // idempotence réelle
      let final = await mercyPayProvider.verifyPayout(input.reference, { providerReference: created.providerReference, amountXaf });
      const deadline = Date.now() + 45_000;
      while (final.status === 'processing' && n.outcome !== 'pending' && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 3000));
        final = await mercyPayProvider.verifyPayout(input.reference, { providerReference: created.providerReference, amountXaf });
      }
      return { created, final };
    }

    for (const n of payoutNumbers) {
      const { created, final } = await run(n, 300);
      console.info('[sandbox retrait] issue', n.provider, n.outcome, JSON.stringify({ created, final }));
      if (created.providerReference && expected[n.outcome]) expect(final.status).toBe(expected[n.outcome]);
    }

    // Pas de relevé de commission par montant ici : Mercy Pay plafonne le compte à 10 retraits créés sur une période
    // glissante, et ce relevé (7 retraits) épuisait le plafond. Relevé du 5/12/2026 : docs/MERCYPAY.md §7 bis.
  }, 600_000);
});
