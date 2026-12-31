import request from 'supertest';
import sharp from 'sharp';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeMercyPay } from './helpers/fake-mercypay';
import { verifyPrimaryDestination } from './helpers/payout-destination';

/**
 * Retraits des organisateurs par Mercy Pay — tests automatiques sur un double fidèle au contrat officiel
 * (POST /api/v1/payouts avec Idempotency-Key, GET /api/v1/payouts/{id}, GET /api/v1/payouts,
 * webhooks payout.paid / payout.failed / payout.canceled signés MercyPay-Signature).
 *
 * Couvre : succès, échec, annulation, doublon (idempotence), solde Mercy Pay insuffisant, webhook
 * (rejoué, mal signé, contenu non fiable), issue réseau incertaine, contrôle du solde retirable,
 * cohérence d'environnement et traçabilité.
 *
 * Les encaissements restent simulés ici (PAYMENT_PROVIDER=mock) pour alimenter les soldes ; seuls les
 * retraits passent par Mercy Pay (PAYOUT_PROVIDER=mercypay).
 */
const BASE = 'https://mercy-pay.test';
const KEY = 'mp_sandbox_votally_payout_tests_0123';
const SECRET = 'whsec_votally_payout_tests_0123';
Object.assign(process.env, {
  PAYMENT_PROVIDER: 'mock',
  PAYOUT_PROVIDER: 'mercypay',
  MERCYPAY_API_KEY: KEY,
  MERCYPAY_WEBHOOK_SECRET: SECRET,
  MERCYPAY_API_BASE_URL: BASE,
  MERCYPAY_RETRY_BASE_MS: '0',
  MERCYPAY_TIMEOUT_MS: '2000',
});

const { createApp } = await import('../src/app');
const { pool, q } = await import('../src/db');
const { settlePayouts, dispatchPayout } = await import('../src/payouts');
const { mercyPayProvider, mercyPayPayoutIdempotencyKey } = await import('../src/providers/mercypay');
const { payoutMode, defaultPayoutProvider } = await import('../src/providers');

const app = createApp();
const fake = installFakeMercyPay({ baseUrl: BASE, apiKey: KEY, webhookSecret: SECRET });
const rnd = () => Math.random().toString(36).slice(2, 8);
afterAll(async () => { fake.restore(); await pool.end(); });
beforeEach(() => { fake.merchant.balance = 1_000_000; });
afterEach(() => { fake.failNext(); fake.split.wallets = null; fake.split.limited = false; fake.split.walletsDown = false; });

async function signup(role: 'creator' | 'admin' = 'creator') {
  const agent = request.agent(app);
  const email = `po${rnd()}@test.cm`;
  const r = await agent.post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Test Retraits', acceptTerms: true });
  const v = await agent.post('/auth/verify').send({ email, code: r.body.devCode });
  const userId = v.body.user.id as string;
  if (role === 'admin') await q(`UPDATE users SET role = 'admin' WHERE id = $1`, [userId]);
  return { agent, userId };
}

/** Organisateur avec KYC validé et un concours clos dont 5 520 FCFA sont retirables (60 votes à 100 FCFA, commission 8 %). */
async function fundedCreator() {
  const creator = await signup(); const admin = await signup('admin');
  const c = await creator.agent.post('/contests').send({ name: `Retraits ${rnd()}`, rules: 'R', voteType: 'paid', votePriceXaf: 100 });
  const id = c.body.contest.id as string;
  const cands = (await creator.agent.post(`/contests/${id}/candidates`).send([{ name: 'A' }, { name: 'B' }])).body.candidates;
  await creator.agent.post(`/contests/${id}/actions/activate`).expect(200);
  const o = await request(app).post(`/public/contests/${c.body.contest.slug}/orders`).send({ method: 'mtn_momo', phone: '677000333', choices: [{ candidateId: cands[0].id, quantity: 60 }] });
  expect((await request(app).post(`/dev/mock-pay/orders/${o.body.reference}`).send({})).body.outcome).toBe('confirmed');
  await creator.agent.post(`/contests/${id}/actions/close`).expect(200);
  await q(`UPDATE contests SET closed_at = now() - interval '80 hours' WHERE id = $1`, [id]);

  const png = await sharp({ create: { width: 800, height: 500, channels: 3, background: '#335599' } }).png().toBuffer();
  const doc = await creator.agent.post('/me/kyc/documents?kind=id').set('content-type', 'image/png').send(png);
  const k = await creator.agent.post('/me/kyc').send({ type: 'individual', legalName: 'Awa Retrait', idDocumentType: 'cni', idDocumentKey: doc.body.key,
    payoutMethod: 'mtn_momo', payoutPhone: '677123456', payoutAccountName: 'AWA RETRAIT' });
  expect(k.status, JSON.stringify(k.body)).toBe(201);
  await admin.agent.post(`/admin/kyc/${k.body.kyc.id}/approve`).send({ nameChecked: true }).expect(200);
  await verifyPrimaryDestination(creator.agent, q);
  expect((await creator.agent.get('/me/balance')).body.balance.withdrawableXaf).toBe(5520);
  return creator;
}

async function payout(agent: request.Agent, amountXaf: number) {
  const otp = await agent.post('/payouts/otp').send({ amountXaf, channel: 'email' });
  expect(otp.status, JSON.stringify(otp.body)).toBe(200);
  await q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes', expires_at = expires_at - interval '2 minutes' WHERE purpose = 'payout'`);
  return agent.post('/payouts').send({ amountXaf, code: otp.body.devCode, challenge: otp.body.challenge });
}

const row = async (id: string) => (await q(`SELECT * FROM payouts WHERE id = $1`, [id])).rows[0];
const ledger = async (id: string) => (await q(
  `SELECT a.code, e.direction, e.amount_xaf::int AS amount_xaf FROM ledger_transactions t
     JOIN ledger_entries e ON e.transaction_id = t.id JOIN ledger_accounts a ON a.id = e.account_id
    WHERE t.payout_id = $1 ORDER BY e.direction, a.code`, [id])).rows;
const payoutCreations = (votallyId: string) =>
  fake.calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/payouts' && c.body?.metadata?.votally_payout_id === votallyId);
const sendWebhook = (raw: string, signature?: string) => {
  const r = request(app).post('/webhooks/payments/mercypay').set('content-type', 'application/json');
  if (signature) r.set('MercyPay-Signature', signature);
  return r.send(raw);
};

describe('Retraits Mercy Pay — configuration et frais', () => {
  it('le fournisseur de retraits est Mercy Pay, en mode sandbox avec une clé de test', async () => {
    expect(defaultPayoutProvider().name).toBe('mercypay');
    expect(payoutMode()).toBe('sandbox');
    const s = await (await signup()).agent.get('/finance/summary');
    expect(s.body.payouts.mode).toBe('sandbox');
  });

  it('commission Mercy Pay annoncée avant confirmation (2,3 %, arrondi supérieur : jamais plus promis que reçu)', async () => {
    const creator = await signup();
    expect((await creator.agent.get('/payouts/quote?amountXaf=5000')).body).toEqual({ amountXaf: 5000, feeXaf: 115, netXaf: 4885 });
    expect((await creator.agent.get('/payouts/quote?amountXaf=5025')).body).toEqual({ amountXaf: 5025, feeXaf: 116, netXaf: 4909 });
  });
});

describe('Retraits Mercy Pay — parcours', () => {
  it('succès : demande conforme au contrat, somme réservée, puis webhook payout.paid vérifié et comptabilisé une seule fois', async () => {
    const creator = await fundedCreator();
    const res = await payout(creator.agent, 5025);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.payout).toMatchObject({ status: 'processing', amountXaf: 5025, feeXaf: 115, netXaf: 4910 });   // montants réellement appliqués par Mercy Pay
    const id = res.body.payout.id as string;

    // Requête envoyée : montant brut, devise, destination Mobile Money, clé d'idempotence liée au retrait.
    const [create] = payoutCreations(id);
    expect(create).toMatchObject({
      idempotencyKey: mercyPayPayoutIdempotencyKey(id),
      body: { amount: 5025, currency: 'XAF', destination: { type: 'mobile_money', country: 'CMR', provider: 'MTN_MOMO_CMR', phone: '237677123456' },
        metadata: { votally_payout_id: id, votally_type: 'payout' } },
    });
    // Traçabilité : référence po_…, statut brut, commission et net réellement appliqués par Mercy Pay.
    const mp = fake.payoutByVotallyId(id);
    let r = await row(id);
    expect(r).toMatchObject({ status: 'processing', provider: 'mercypay', provider_reference: mp.id, provider_status: 'requested',
      provider_status_detail: 'pending_processing', provider_fee_xaf: 115, provider_net_xaf: 4910, dispatch_attempts: 1 });
    expect(fake.merchant.balance).toBe(1_000_000 - 5025);

    // Tant que le retrait est en cours : somme réservée, rien de comptabilisé.
    expect((await creator.agent.get('/me/balance')).body.balance).toMatchObject({ withdrawableXaf: 495, inFlightXaf: 5025 });
    expect(await ledger(id)).toEqual([]);
    expect((await payout(creator.agent, 5000)).status).toBe(422);              // la somme réservée ne peut pas être retirée deux fois

    fake.settlePayout(mp.id, 'paid');
    const hook = fake.webhook('payout.paid', mp);
    expect((await sendWebhook(hook.raw, hook.signature)).body).toMatchObject({ received: true, payoutStatus: 'succeeded' });
    r = await row(id);
    expect(r).toMatchObject({ status: 'succeeded', provider_status: 'paid' });
    expect(r.completed_at).not.toBeNull();
    // Écriture comptable : organisateur débité du brut ; net et commission Mercy Pay réellement appliqués.
    expect(await ledger(id)).toEqual([
      { code: 'CLEARING:mercypay', direction: 'credit', amount_xaf: 4910 },
      { code: 'LIABILITY:PROVIDER_FEES', direction: 'credit', amount_xaf: 115 },
      { code: `LIABILITY:CREATOR:${creator.userId}`, direction: 'debit', amount_xaf: 5025 },
    ]);
    expect((await creator.agent.get('/me/balance')).body.balance).toMatchObject({ totalXaf: 495, withdrawableXaf: 495, inFlightXaf: 0 });

    // Webhook rejoué : aucun effet ; tâche de fond rejouée : aucun effet.
    expect((await sendWebhook(hook.raw, hook.signature)).body).toMatchObject({ duplicate: true });
    await settlePayouts(0);
    expect((await ledger(id)).length).toBe(3);
    expect(payoutCreations(id)).toHaveLength(1);
  });

  it('échec chez l\'opérateur (payout.failed) : retrait en échec avec motif, aucun débit, solde rendu', async () => {
    const creator = await fundedCreator();
    const id = (await payout(creator.agent, 5000)).body.payout.id as string;
    const mp = fake.settlePayout(fake.payoutByVotallyId(id).id, 'failed');
    const hook = fake.webhook('payout.failed', mp);
    expect((await sendWebhook(hook.raw, hook.signature)).body).toMatchObject({ payoutStatus: 'failed' });
    expect(await row(id)).toMatchObject({ status: 'failed', provider_status: 'failed', provider_failure_code: 'recipient_not_found',
      failure_reason: 'Compte Mobile Money introuvable' });
    expect(await ledger(id)).toEqual([]);
    expect((await creator.agent.get('/me/balance')).body.balance).toMatchObject({ totalXaf: 5520, withdrawableXaf: 5520, inFlightXaf: 0 });
    expect((await creator.agent.get('/payouts')).body.payouts[0]).toMatchObject({ id, status: 'failed', failureReason: 'Compte Mobile Money introuvable' });
  });

  it('retrait annulé chez Mercy Pay (payout.canceled) : échec sans débit', async () => {
    const creator = await fundedCreator();
    const id = (await payout(creator.agent, 5000)).body.payout.id as string;
    const mp = fake.settlePayout(fake.payoutByVotallyId(id).id, 'canceled');
    const hook = fake.webhook('payout.canceled', mp);
    expect((await sendWebhook(hook.raw, hook.signature)).body).toMatchObject({ payoutStatus: 'failed' });
    expect(await row(id)).toMatchObject({ status: 'failed', provider_status: 'canceled', failure_reason: 'Retrait annulé chez Mercy Pay' });
    expect(await ledger(id)).toEqual([]);
  });

  it('solde Mercy Pay de VOTALLY insuffisant (422) : échec immédiat et clair, rien de débité, l\'organisateur garde son solde', async () => {
    const creator = await fundedCreator();
    fake.merchant.balance = 3000;
    const res = await payout(creator.agent, 5000);
    expect(res.status).toBe(201);
    expect(res.body.payout.status).toBe('failed');
    const r = await row(res.body.payout.id);
    expect(r.provider_reference).toBeNull();
    expect(r.provider_failure_code).toBe('validation_failed');
    expect(r.failure_reason).toMatch(/Solde Mercy Pay de VOTALLY insuffisant/);
    expect(await ledger(res.body.payout.id)).toEqual([]);
    expect(fake.merchant.balance).toBe(3000);
    expect((await creator.agent.get('/me/balance')).body.balance).toMatchObject({ withdrawableXaf: 5520, inFlightXaf: 0 });
    // La tâche de fond ne renvoie jamais un retrait en échec.
    await settlePayouts(0);
    expect(payoutCreations(res.body.payout.id)).toHaveLength(1);
  });

  it('solde retirable contrôlé avant tout appel à Mercy Pay', async () => {
    const creator = await fundedCreator();
    const before = fake.calls.length;
    expect((await payout(creator.agent, 9000)).status).toBe(422);              // au-delà du solde retirable
    expect((await payout(creator.agent, 1000)).status).toBe(422);              // sous le seuil minimal
    expect(fake.calls.length).toBe(before);
  });
});

describe('Retraits Mercy Pay — soldes par opérateur et plafond du compte', () => {
  it('argent encaissé chez Orange, retrait vers MTN : le solde MTN est complété, puis le retrait part', async () => {
    const creator = await fundedCreator();
    fake.split.wallets = { MTN_MOMO_CMR: 1000, ORANGE_CMR: 20_000 };
    const before = fake.transfers.length;
    const res = await payout(creator.agent, 5000);
    expect(res.body.payout.status).toBe('processing');
    expect(fake.transfers.slice(before)).toMatchObject([{ from: 'ORANGE_CMR', to: 'MTN_MOMO_CMR', amount: 4000 }]);
    expect(fake.split.wallets).toEqual({ MTN_MOMO_CMR: 0, ORANGE_CMR: 16_000 });
  });

  it('solde suffisant chez le bon opérateur, ou insuffisant au total : aucun virement', async () => {
    const before = fake.transfers.length;
    fake.split.wallets = { MTN_MOMO_CMR: 5000, ORANGE_CMR: 20_000 };
    expect((await payout((await fundedCreator()).agent, 5000)).body.payout.status).toBe('processing');
    fake.split.wallets = { MTN_MOMO_CMR: 1000, ORANGE_CMR: 2000 };
    const poor = await payout((await fundedCreator()).agent, 5000);
    expect(poor.body.payout).toMatchObject({ status: 'failed', failureReason: expect.stringMatching(/Solde Mercy Pay de VOTALLY insuffisant/) });
    expect(fake.transfers.length).toBe(before);
  });

  it('soldes illisibles : le retrait part quand même', async () => {
    const creator = await fundedCreator();
    fake.split.walletsDown = true;
    expect((await payout(creator.agent, 5000)).body.payout.status).toBe('processing');
  });

  it('plafond de retraits du compte Mercy Pay : motif exact, rien de débité, nouvelle demande possible ensuite', async () => {
    const creator = await fundedCreator();
    fake.split.limited = true;
    const res = await payout(creator.agent, 5000);
    expect(res.body.payout.status).toBe('failed');
    expect(res.body.payout.failureReason).toMatch(/limite le nombre de retraits/);
    expect(res.body.payout.failureReason).not.toMatch(/insuffisant/);
    expect((await creator.agent.get('/me/balance')).body.balance).toMatchObject({ withdrawableXaf: 5520, inFlightXaf: 0 });
    fake.split.limited = false;
    expect((await payout(creator.agent, 5000)).body.payout.status).toBe('processing');
  });
});

describe('Retraits Mercy Pay — numéro vérifié d\'un autre opérateur que le dossier KYC (migration 044)', () => {
  it('dossier MTN, numéro secondaire Orange vérifié : le retrait part vers Orange', async () => {
    const creator = await fundedCreator();
    await creator.agent.put('/me/payout-destinations/secondary').send({ method: 'orange_money', phone: '699111222' }).expect(200);
    await q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE purpose IN ('payout_destination','payout')`);
    const ch = await creator.agent.post('/me/payout-destinations/secondary/challenge').send({}).expect(200);
    const dest = (await creator.agent.post('/me/payout-destinations/secondary/verify').send({ challenge: ch.body.challenge, code: ch.body.devCode }).expect(200)).body.destination;
    const otp = await creator.agent.post('/payouts/otp').send({ amountXaf: 5000, channel: 'email', destinationId: dest.id }).expect(200);
    const res = await creator.agent.post('/payouts').send({ amountXaf: 5000, code: otp.body.devCode, challenge: otp.body.challenge });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(fake.payoutByVotallyId(res.body.payout.id).destination).toMatchObject({ provider: 'ORANGE_CMR', phone: '237699111222' });
  });

  it('la base refuse un numéro non vérifié, ou différent du numéro vérifié', async () => {
    const creator = await fundedCreator();
    const kyc = (await q(`SELECT id FROM creator_kyc WHERE user_id = $1`, [creator.userId])).rows[0].id;
    const d = (await q(`SELECT * FROM payout_destinations WHERE user_id = $1`, [creator.userId])).rows[0];
    const insert = (method: string, phone: string) => q(
      `INSERT INTO payouts (user_id, kyc_id, amount_xaf, fee_xaf, net_xaf, method, destination_phone_masked, twofa_verified_at, destination_id, payout_phone, payout_account_name)
       VALUES ($1,$2,5000,115,4885,$3,'+237** *** *00', now(), $4, $5, 'X Y')`, [creator.userId, kyc, method, d.id, phone]);
    await expect(insert('orange_money', d.payout_phone)).rejects.toThrow(/numéro de retrait vérifié/);
    await expect(insert(d.method, '+237677999888')).rejects.toThrow(/numéro de retrait vérifié/);
    await q(`UPDATE payout_destinations SET payout_phone = '+237677999888' WHERE id = $1`, [d.id]);      // modifié : à revérifier
    await expect(insert(d.method, '+237677999888')).rejects.toThrow(/numéro de retrait vérifié/);
  });
});

describe('Retraits Mercy Pay — doublons et issues incertaines', () => {
  it('doublon : même retrait renvoyé = même retrait Mercy Pay (Idempotency-Key), jamais deux décaissements', async () => {
    const creator = await fundedCreator();
    const id = (await payout(creator.agent, 5000)).body.payout.id as string;
    const first = fake.payoutByVotallyId(id);
    // Nouvel envoi applicatif : refusé car le retrait est déjà parti.
    expect(await dispatchPayout(id)).toBe('processing');
    // Nouvel envoi direct à Mercy Pay avec la même clé : Mercy Pay rejoue la même réponse.
    const again = await mercyPayProvider.disburse({ reference: id, amountXaf: 5000, netXaf: 4885, method: 'mtn_momo', phone: '+237677123456', name: 'AWA RETRAIT' });
    expect(again.providerReference).toBe(first.id);
    expect([...fake.payouts.values()].filter((p) => p.metadata?.votally_payout_id === id)).toHaveLength(1);
    expect(fake.merchant.balance).toBe(1_000_000 - 5000);
  });

  it('réponse perdue après création : le retrait reste « demandé », puis est retrouvé chez Mercy Pay sans second envoi', async () => {
    const creator = await fundedCreator();
    fake.failNext('lost', 'network', 'network');            // créé chez Mercy Pay, mais aucune réponse reçue (3 tentatives)
    const res = await payout(creator.agent, 5000);
    expect(res.body.payout.status).toBe('requested');
    const id = res.body.payout.id as string;
    expect(await row(id)).toMatchObject({ status: 'requested', provider_reference: null });
    expect((await creator.agent.get('/me/balance')).body.balance).toMatchObject({ inFlightXaf: 5000 });   // somme réservée
    const mp = fake.payoutByVotallyId(id);
    expect(mp).toBeDefined();

    await settlePayouts(0);                                  // recherche par référence VOTALLY (GET /payouts), pas de renvoi
    expect(await row(id)).toMatchObject({ status: 'processing', provider_reference: mp.id });
    expect([...fake.payouts.values()].filter((p) => p.metadata?.votally_payout_id === id)).toHaveLength(1);

    fake.settlePayout(mp.id, 'paid');
    await settlePayouts(0);                                  // sans webhook, la tâche de fond relit GET /payouts/{id}
    expect(await row(id)).toMatchObject({ status: 'succeeded', provider_status: 'paid' });
    expect((await ledger(id)).length).toBe(3);
  });

  it('jamais parti (réseau coupé) : renvoyé par la tâche de fond avec la même clé, créé une seule fois', async () => {
    const creator = await fundedCreator();
    fake.failNext('network', 'network', 'network');
    const id = (await payout(creator.agent, 5000)).body.payout.id as string;
    expect(fake.payoutByVotallyId(id)).toBeUndefined();
    await settlePayouts(0);
    const mp = fake.payoutByVotallyId(id);
    expect(mp).toBeDefined();
    expect(await row(id)).toMatchObject({ status: 'processing', provider_reference: mp.id, dispatch_attempts: 2 });
    const keys = new Set(payoutCreations(id).map((c) => c.idempotencyKey));
    expect([...keys]).toEqual([mercyPayPayoutIdempotencyKey(id)]);
  });

  it('webhook du retrait reçu avant la réponse de création : rattaché par la référence VOTALLY', async () => {
    const creator = await fundedCreator();
    fake.failNext('lost', 'network', 'network');
    const id = (await payout(creator.agent, 5000)).body.payout.id as string;
    const mp = fake.settlePayout(fake.payoutByVotallyId(id).id, 'paid');
    const hook = fake.webhook('payout.paid', mp);
    expect((await sendWebhook(hook.raw, hook.signature)).body).toMatchObject({ payoutStatus: 'succeeded' });
    expect(await row(id)).toMatchObject({ status: 'succeeded', provider_reference: mp.id });
  });
});

describe('Retraits Mercy Pay — webhooks non fiables', () => {
  it('signature invalide ou absente : refusé, rien ne change', async () => {
    const creator = await fundedCreator();
    const id = (await payout(creator.agent, 5000)).body.payout.id as string;
    const mp = fake.settlePayout(fake.payoutByVotallyId(id).id, 'paid');
    const forged = fake.webhook('payout.paid', mp, { secret: 'mauvais-secret' });
    expect((await sendWebhook(forged.raw, forged.signature)).status).toBe(401);
    expect((await sendWebhook(forged.raw)).status).toBe(401);
    expect((await row(id)).status).toBe('processing');
  });

  it('le contenu du webhook ne décide jamais : un « payout.paid » non confirmé par Mercy Pay ne paie rien', async () => {
    const creator = await fundedCreator();
    const id = (await payout(creator.agent, 5000)).body.payout.id as string;
    const mp = fake.payoutByVotallyId(id);                   // toujours « requested » chez Mercy Pay
    const hook = fake.webhook('payout.paid', { ...mp, status: 'paid' });
    expect((await sendWebhook(hook.raw, hook.signature)).body).toMatchObject({ payoutStatus: 'processing' });
    expect(await ledger(id)).toEqual([]);
  });

  it('environnement incohérent (retrait réel lu avec une clé de test) : jamais appliqué', async () => {
    const creator = await fundedCreator();
    const id = (await payout(creator.agent, 5000)).body.payout.id as string;
    const mp = fake.settlePayout(fake.payoutByVotallyId(id).id, 'paid', { livemode: true });
    const hook = fake.webhook('payout.paid', mp);
    expect((await sendWebhook(hook.raw, hook.signature)).status).toBe(500);   // Mercy Pay renverra l'événement ; revue requise
    expect((await row(id)).status).toBe('processing');
    expect(await ledger(id)).toEqual([]);
  });
});
