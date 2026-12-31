import { createHmac, randomBytes } from 'node:crypto';

/**
 * Double de test de l'API Mercy Pay, fidèle au contrat OpenAPI officiel (v1.0.0) pour les routes
 * utilisées par VOTALLY : POST /api/v1/payments (Idempotency-Key obligatoire, rejouable) et
 * GET /api/v1/payments/{id}. Il remplace `fetch` pour la seule base Mercy Pay ; tout le reste passe.
 * Il ne sert qu'aux tests automatiques : les tests réels passent par la sandbox (mercypay-sandbox.e2e.test.ts).
 */
export type FakeFailure = 'network' | 'timeout' | 500 | 429 | 422 | 'in_use' | 'lost';

export function installFakeMercyPay(opts: { baseUrl: string; apiKey: string; webhookSecret: string; livemode?: boolean }) {
  const payments = new Map<string, any>();
  /** Sessions de paiement (carte, page hébergée) : POST/GET /api/v1/checkout_sessions. */
  const sessions = new Map<string, any>();
  const payouts = new Map<string, any>();
  const payoutKeys = new Map<string, { id: string; body: string }>();
  /** Solde Mercy Pay du marchand (retraits) ; débité du montant brut à la création du retrait. */
  const merchant = { balance: 1_000_000 };
  /** Soldes par opérateur (GET /wallets, POST /wallet_transfers) ; null : un seul solde, `merchant.balance`. */
  const split: { wallets: Record<string, number> | null; limited: boolean; walletsDown: boolean } = { wallets: null, limited: false, walletsDown: false };
  const transfers: Array<{ from: string; to: string; amount: number; key: string }> = [];
  const idempotency = new Map<string, string>();
  const failures: FakeFailure[] = [];
  const calls: Array<{ method: string; path: string; idempotencyKey?: string | null; body?: any }> = [];
  const realFetch = globalThis.fetch;

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'request-id': 'req_' + randomBytes(6).toString('hex') } });
  const error = (status: number, code: string, message: string) =>
    json(status, { error: { type: 'invalid_request_error', code, message, param: null, request_id: 'req_test' } });

  const fake = async (input: any, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (!url.href.startsWith(opts.baseUrl)) return realFetch(input, init);
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: url.pathname, idempotencyKey: headers.get('idempotency-key'), body });

    // La lecture des soldes précède chaque retrait : elle a sa propre panne et ne consomme pas failNext().
    const failure = url.pathname === '/api/v1/wallets' ? (split.walletsDown ? 'network' : undefined) : failures.shift();
    if (failure === 'lost') {
      // La requête arrive chez Mercy Pay et est traitée, mais la réponse se perd en route.
      await route(method, url, headers, body);
      throw new TypeError('fetch failed');
    }
    if (failure === 'network') throw new TypeError('fetch failed');
    if (failure === 'timeout') { const e = new Error('The operation was aborted due to timeout'); e.name = 'TimeoutError'; throw e; }
    if (failure === 'in_use') return json(409, { error: { type: 'idempotency_error', code: 'idempotency_key_in_use', message: 'Requête en cours', param: null } });
    if (typeof failure === 'number') return error(failure, failure === 429 ? 'rate_limited' : failure === 422 ? 'validation_failed' : 'api_error', 'Erreur simulée');

    return route(method, url, headers, body);
  };

  const route = async (method: string, url: URL, headers: Headers, body: any): Promise<Response> => {
    if (headers.get('authorization') !== `Bearer ${opts.apiKey}`) return error(401, 'invalid_api_key', 'Clé API invalide');

    // ---- Soldes par opérateur (contrat officiel) ----
    if (method === 'GET' && url.pathname === '/api/v1/wallets') {
      const w = split.wallets ?? { MTN_MOMO_CMR: merchant.balance, ORANGE_CMR: merchant.balance };
      return json(200, { object: 'list', has_more: false, next_cursor: null, data: Object.entries(w).map(([provider, balance]) => ({
        id: 'wal_' + provider, object: 'wallet', livemode: opts.livemode ?? false, channel: 'mobile_money', country: 'CMR', provider, currency: 'XAF', available_balance: balance, pending_balance: 0 })) });
    }
    if (method === 'POST' && url.pathname === '/api/v1/wallet_transfers') {
      const key = headers.get('idempotency-key');
      if (!key) return error(400, 'idempotency_key_missing', 'Idempotency-Key obligatoire');
      const from = String(body.from_wallet).replace('wal_', '');
      if (!split.wallets || split.wallets[from]! < body.amount) return error(422, 'validation_failed', 'Solde disponible insuffisant pour ce montant.');
      if (!transfers.some((t) => t.key === key)) {
        split.wallets[from]! -= body.amount;
        split.wallets[body.to_provider] = (split.wallets[body.to_provider] ?? 0) + body.amount;
        transfers.push({ from, to: body.to_provider, amount: body.amount, key });
      }
      return json(201, { data: { id: 'wtr_1', object: 'wallet_transfer', livemode: false, from_wallet: body.from_wallet, to_wallet: 'wal_' + body.to_provider, amount: body.amount, currency: 'XAF' } });
    }

    // ---- Retraits (POST/GET /api/v1/payouts, contrat officiel) ----
    if (method === 'POST' && url.pathname === '/api/v1/payouts') {
      const key = headers.get('idempotency-key');
      if (!key) return error(400, 'idempotency_key_missing', 'Idempotency-Key obligatoire');
      const raw = JSON.stringify(body);
      const known = payoutKeys.get(key);
      if (known) {
        if (known.body !== raw) return json(409, { error: { type: 'idempotency_error', code: 'idempotency_key_reused', message: 'Clé réutilisée avec d\'autres paramètres', param: null } });
        const r = json(201, { data: payouts.get(known.id) });
        r.headers.set('idempotent-replayed', 'true');
        return r;
      }
      if (!Number.isInteger(body?.amount) || body.amount < 1) return error(422, 'validation_failed', 'Montant invalide');
      if (!['MTN_MOMO_CMR', 'ORANGE_CMR'].includes(body?.destination?.provider)) return error(422, 'validation_failed', 'Opérateur invalide');
      // Plafond du compte : même code et même `param` qu'un solde insuffisant (constaté en sandbox le 31/12/2026).
      if (split.limited) {
        return json(422, { error: { type: 'invalid_request_error', code: 'validation_failed', message: 'Trop de demandes de retrait récentes pour ce compte. Réessayez plus tard ou contactez le support.', param: 'amount', request_id: 'req_test' } });
      }
      if (body.amount > (split.wallets ? split.wallets[body.destination.provider] ?? 0 : merchant.balance)) {
        return json(422, { error: { type: 'invalid_request_error', code: 'validation_failed', message: 'Solde disponible insuffisant pour ce montant.', param: 'amount', request_id: 'req_test' } });
      }
      if (split.wallets) split.wallets[body.destination.provider]! -= body.amount;
      else merchant.balance -= body.amount;
      const fee = Math.floor(body.amount * 0.023);         // ~2,3 % comme constaté en sandbox (11 sur 500, 23 sur 1 000), arrondi inférieur
      const id = 'po_' + randomBytes(16).toString('hex');
      const payout = {
        id, object: 'payout', livemode: opts.livemode ?? false, created: new Date().toISOString(),
        amount: body.amount, fee_amount: fee, net_amount: body.amount - fee, currency: body.currency,
        destination: body.destination, status: 'requested', status_detail: 'pending_processing', origin: 'api',
        failure_code: null, failure_reason: null, metadata: body.metadata ?? null,
      };
      payouts.set(id, payout);
      payoutKeys.set(key, { id, body: raw });
      return json(201, { data: payout });
    }
    if (method === 'GET' && url.pathname === '/api/v1/payouts') {
      const gte = Number(url.searchParams.get('created[gte]') ?? 0) * 1000;
      const data = [...payouts.values()].filter((p) => new Date(p.created).getTime() >= gte).reverse();
      return json(200, { object: 'list', url: '/api/v1/payouts', has_more: false, next_cursor: null, data });
    }
    const po = url.pathname.match(/^\/api\/v1\/payouts\/(po_[a-f0-9]+)$/);
    if (method === 'GET' && po) {
      const payout = payouts.get(po[1]!);
      return payout ? json(200, { data: payout }) : error(404, 'resource_missing', 'Retrait introuvable');
    }

    // ---- Sessions de paiement (contrat officiel : docs.mercy-pay.com/api/checkout-sessions) ----
    if (method === 'POST' && url.pathname === '/api/v1/checkout_sessions') {
      const key = headers.get('idempotency-key');
      const existing = key ? idempotency.get(key) : undefined;
      if (existing) return json(201, { data: sessions.get(existing) });
      if (!Number.isInteger(body?.amount) || body.amount < 1) return error(422, 'validation_failed', 'Montant invalide');
      const id = 'cs_' + randomBytes(16).toString('hex');
      const session = {
        id, object: 'checkout_session', livemode: opts.livemode ?? false, created: new Date().toISOString(),
        amount: body.amount, currency: body.currency, description: body.description ?? null,
        payer_name: body.payer_name ?? null, payer_email: body.payer_email ?? null, payer_phone: body.payer_phone ?? null,
        payer_address: null, payment_link: null, custom_fields: {},
        success_url: body.success_url ?? null, cancel_url: body.cancel_url ?? null,
        payment_method_types: body.payment_method_types ?? null, preferred_payment_method: body.preferred_payment_method ?? null,
        allowed_countries: null, status: 'created', ui_mode: 'hosted', client_secret: null, metadata: body.metadata ?? null,
        checkout_url: `${opts.baseUrl}/paiement/${id}`, expires_at: new Date(Date.now() + 30 * 60_000).toISOString(), payment: null,
      };
      sessions.set(id, session);
      if (key) idempotency.set(key, id);
      return json(201, { data: session });
    }
    const cs = url.pathname.match(/^\/api\/v1\/checkout_sessions\/(cs_[a-f0-9]+)$/);
    if (method === 'GET' && cs) {
      const session = sessions.get(cs[1]!);
      return session ? json(200, { data: { ...session, payment: session.payment ? payments.get(session.payment) : null } }) : error(404, 'resource_not_found', 'Session introuvable');
    }

    if (method === 'POST' && url.pathname === '/api/v1/payments') {
      const key = headers.get('idempotency-key');
      if (!key) return error(400, 'idempotency_key_missing', 'Idempotency-Key obligatoire');
      const existing = idempotency.get(key);
      if (existing) return json(201, { data: payments.get(existing) });
      const id = 'pay_' + randomBytes(16).toString('hex');
      const payment = {
        id, object: 'payment', livemode: opts.livemode ?? false, created: new Date().toISOString(), checkout_session: null,
        amount: body.amount, fee_amount: Math.ceil(body.amount * 0.05), net_amount: body.amount - Math.ceil(body.amount * 0.05),
        fee_paid_by: 'merchant', amount_refunded: 0, currency: body.currency, payment_method: 'mobile_money',
        mobile_money_country: body.country, mobile_money_provider: body.provider,
        payer: { name: body.payer_name ?? null, email: body.payer_email ?? null, phone: body.phone },
        status: 'pending', failure_code: null, failure_reason: null, metadata: body.metadata ?? null, next_action: null,
      };
      payments.set(id, payment);
      idempotency.set(key, id);
      return json(201, { data: payment });
    }
    const match = url.pathname.match(/^\/api\/v1\/payments\/(pay_[a-f0-9]+)$/);
    if (method === 'GET' && match) {
      const payment = payments.get(match[1]!);
      return payment ? json(200, { data: payment }) : error(404, 'resource_missing', 'Paiement introuvable');
    }
    return error(404, 'not_found', 'Route inconnue du double de test');
  };

  globalThis.fetch = fake as typeof fetch;

  return {
    payments, calls, payouts, merchant, sessions, split, transfers,
    restore() { globalThis.fetch = realFetch; },
    failNext(...f: FakeFailure[]) { failures.push(...f); },
    /** Fait évoluer un paiement comme le ferait l'opérateur. */
    settle(id: string, status: 'succeeded' | 'failed' | 'expired' | 'processing' | 'refunded', patch: Record<string, unknown> = {}) {
      const p = payments.get(id);
      if (!p) throw new Error('paiement inconnu ' + id);
      Object.assign(p, { status }, status === 'failed' ? { failure_code: 'insufficient_balance', failure_reason: 'Solde insuffisant' } : {}, patch);
      return p;
    },
    /** Fait évoluer un retrait comme Mercy Pay (paid, failed, rejected, canceled, processing…). */
    settlePayout(id: string, status: string, patch: Record<string, unknown> = {}) {
      const p = payouts.get(id);
      if (!p) throw new Error('retrait inconnu ' + id);
      Object.assign(p, { status, status_detail: null },
        status === 'failed' ? { failure_code: 'recipient_not_found', failure_reason: 'Compte Mobile Money introuvable' } : {}, patch);
      if (['failed', 'rejected', 'canceled'].includes(status)) merchant.balance += p.amount;    // remboursé au solde marchand
      return p;
    },
    /**
     * Le payeur saisit sa carte sur la page hébergée : un paiement « pay_… » est créé, rattaché à la session.
     * Comme dans les exemples de la doc, ses métadonnées sont vides (celles de la session ne sont pas recopiées).
     */
    payCheckout(sessionId: string, status: 'succeeded' | 'failed' | 'pending' = 'succeeded', patch: Record<string, unknown> = {}) {
      const session = sessions.get(sessionId);
      if (!session) throw new Error('session inconnue ' + sessionId);
      const id = 'pay_' + randomBytes(16).toString('hex');
      const fee = Math.ceil(session.amount * 0.035);
      payments.set(id, {
        id, object: 'payment', livemode: session.livemode, created: new Date().toISOString(), checkout_session: sessionId,
        amount: session.amount, fee_amount: fee, net_amount: session.amount - fee, fee_paid_by: 'merchant', amount_refunded: 0,
        currency: session.currency, payment_method: 'card', mobile_money_country: null, mobile_money_provider: null,
        payer: { name: session.payer_name, email: session.payer_email, phone: session.payer_phone },
        status, failure_code: status === 'failed' ? 'card_declined' : null, failure_reason: status === 'failed' ? 'Carte refusée' : null,
        metadata: null, next_action: null, ...patch,
      });
      session.payment = id;
      session.status = status === 'succeeded' ? 'completed' : 'pending_payment';
      return payments.get(id);
    },
    /** La session expire (30 min sans paiement réussi). */
    expireCheckout(sessionId: string) {
      const session = sessions.get(sessionId);
      if (!session) throw new Error('session inconnue ' + sessionId);
      session.status = 'expired';
      return session;
    },
    sessionByReference(reference: string) {
      return [...sessions.values()].find((x) => x.metadata?.votally_reference === reference);
    },
    payoutByVotallyId(payoutId: string) {
      return [...payouts.values()].find((p) => p.metadata?.votally_payout_id === payoutId);
    },
    byReference(reference: string) {
      return [...payments.values()].find((p) => p.metadata?.votally_reference === reference);
    },
    /** Corps et en-têtes d'un webhook signé exactement comme Mercy Pay (t=…,v1=HMAC-SHA256("t.corps")). */
    webhook(type: string, payment: any, o: { eventId?: string; secret?: string; timestamp?: number } = {}) {
      const raw = JSON.stringify({ id: o.eventId ?? 'evt_' + randomBytes(10).toString('hex'), object: 'event', livemode: payment.livemode, created: new Date().toISOString(), type, data: payment });
      const t = o.timestamp ?? Math.floor(Date.now() / 1000);
      const v1 = createHmac('sha256', o.secret ?? opts.webhookSecret).update(`${t}.${raw}`).digest('hex');
      return { raw, signature: `t=${t},v1=${v1}` };
    },
  };
}
