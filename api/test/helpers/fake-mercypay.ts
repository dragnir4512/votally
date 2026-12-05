import { createHmac, randomBytes } from 'node:crypto';

/**
 * Double de test de l'API Mercy Pay, fidèle au contrat OpenAPI officiel (v1.0.0) pour les routes
 * utilisées par VOTALLY : POST /api/v1/payments (Idempotency-Key obligatoire, rejouable) et
 * GET /api/v1/payments/{id}. Il remplace `fetch` pour la seule base Mercy Pay ; tout le reste passe.
 * Il ne sert qu'aux tests automatiques : les tests réels passent par la sandbox (mercypay-sandbox.e2e.test.ts).
 */
export type FakeFailure = 'network' | 'timeout' | 500 | 429 | 422 | 'in_use';

export function installFakeMercyPay(opts: { baseUrl: string; apiKey: string; webhookSecret: string; livemode?: boolean }) {
  const payments = new Map<string, any>();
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

    const failure = failures.shift();
    if (failure === 'network') throw new TypeError('fetch failed');
    if (failure === 'timeout') { const e = new Error('The operation was aborted due to timeout'); e.name = 'TimeoutError'; throw e; }
    if (failure === 'in_use') return json(409, { error: { type: 'idempotency_error', code: 'idempotency_key_in_use', message: 'Requête en cours', param: null } });
    if (typeof failure === 'number') return error(failure, failure === 429 ? 'rate_limited' : failure === 422 ? 'validation_failed' : 'api_error', 'Erreur simulée');

    if (headers.get('authorization') !== `Bearer ${opts.apiKey}`) return error(401, 'invalid_api_key', 'Clé API invalide');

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
    payments, calls,
    restore() { globalThis.fetch = realFetch; },
    failNext(...f: FakeFailure[]) { failures.push(...f); },
    /** Fait évoluer un paiement comme le ferait l'opérateur. */
    settle(id: string, status: 'succeeded' | 'failed' | 'expired' | 'processing' | 'refunded', patch: Record<string, unknown> = {}) {
      const p = payments.get(id);
      if (!p) throw new Error('paiement inconnu ' + id);
      Object.assign(p, { status }, status === 'failed' ? { failure_code: 'insufficient_balance', failure_reason: 'Solde insuffisant' } : {}, patch);
      return p;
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
