import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import {
  PaymentProviderError,
  type PaymentProvider,
  type ProviderStatus,
  type ProviderVerification,
  type ParsedWebhook,
} from './types.js';

/**
 * Mercy Pay — agrégateur de paiement de VOTALLY (phase 5).
 *
 * Tout ce qui suit vient de la documentation officielle (https://docs.mercy-pay.com) et du
 * contrat OpenAPI publié avec la bibliothèque officielle (github.com/mercy-pay/mercy-pay-python,
 * tests/openapi.json, version 1.0.0). Voir docs/MERCYPAY.md pour le détail et les sources.
 *
 *  - Base : https://mercy-pay.com, routes sous /api/v1. La clé choisit l'environnement :
 *    mp_sandbox_… (aucun argent réel) ou mp_live_….
 *  - Authentification : Authorization: Bearer <clé API>, côté serveur uniquement.
 *  - Encaissement mobile money direct : POST /api/v1/payments (Idempotency-Key obligatoire),
 *    une demande part sur le téléphone du client ; le paiement reste `pending` jusqu'au webhook.
 *  - Vérification : GET /api/v1/payments/{id}.
 *  - Webhooks : en-tête MercyPay-Signature `t=<horodatage>,v1=<hex>` ; v1 = HMAC-SHA256 de
 *    "<t>.<corps brut>" avec le secret de l'endpoint ; t récent (5 minutes).
 *  - Montants : entiers en unités mineures ; le XAF n'a pas de sous-unité (5 000 XAF → 5000).
 */

const API_PREFIX = '/api/v1';
const SIGNATURE_TOLERANCE_SECONDS = 300;
/** Nouvelles tentatives sur erreur réseau, 429 ou 5xx, avec la MÊME clé d'idempotence (comme le SDK officiel). */
const MAX_RETRIES = 2;
const COUNTRY = 'CMR';
const OPERATORS = { mtn_momo: 'MTN_MOMO_CMR', orange_money: 'ORANGE_CMR' } as const;

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Statuts de l'objet Payment (enum du contrat officiel). */
const STATUS_MAP: Record<string, ProviderStatus> = {
  pending: 'pending',
  processing: 'pending',
  succeeded: 'succeeded',
  failed: 'failed',
  canceled: 'failed',
  expired: 'expired',
};

function apiKey(): string {
  if (!config.MERCYPAY_API_KEY) throw new PaymentProviderError('Mercy Pay : MERCYPAY_API_KEY absente.', false);
  return config.MERCYPAY_API_KEY;
}

/** true si la clé configurée est une clé de production (mp_live_…). */
export const mercyPayLivemode = () => apiKey().startsWith('mp_live_');

/** Clé d'idempotence stable par commande : rejouer la création ne crée jamais un second paiement. */
export const mercyPayIdempotencyKey = (reference: string) => `votally-${reference}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Appel HTTP vers Mercy Pay avec délai d'expiration, nouvelles tentatives bornées et journalisation
 * sans donnée sensible (jamais la clé, jamais le corps complet : méthode, route, statut, Request-Id).
 */
async function call(method: 'GET' | 'POST', path: string, body?: JsonObject, idempotencyKey?: string,
  o: { retries?: number; timeoutMs?: number } = {}): Promise<JsonObject> {
  const url = `${config.MERCYPAY_API_BASE_URL.replace(/\/$/, '')}${API_PREFIX}${path}`;
  const retries = o.retries ?? MAX_RETRIES;
  let lastError: PaymentProviderError | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(config.MERCYPAY_RETRY_BASE_MS * 2 ** (attempt - 1));
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey()}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(o.timeoutMs ?? config.MERCYPAY_TIMEOUT_MS),
      });
    } catch (error) {
      const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      lastError = new PaymentProviderError(`Mercy Pay : ${timeout ? 'délai de réponse dépassé' : 'connexion impossible'} (${method} ${path}).`, true);
      console.warn('[mercypay]', method, path, 'tentative', attempt + 1, timeout ? 'timeout' : 'réseau');
      continue;
    }

    const requestId = response.headers.get('request-id') ?? undefined;
    const raw = await response.text();
    let data: unknown;
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = undefined; }
    console.info('[mercypay]', method, path, response.status, requestId ?? '-');

    if (response.status === 429 || response.status >= 500) {
      lastError = new PaymentProviderError(`Mercy Pay : HTTP ${response.status} (${method} ${path}).`, true, { status: response.status, requestId });
      continue;
    }
    // Même clé encore en cours de traitement chez Mercy Pay : « patientez quelques secondes et renvoyez ».
    const errorCode = isObject(data) && isObject(data.error) ? str(data.error.code) : undefined;
    if (response.status === 409 && errorCode === 'idempotency_key_in_use') {
      lastError = new PaymentProviderError(`Mercy Pay : requête identique encore en cours (${method} ${path}).`, true, { status: 409, code: errorCode, requestId });
      continue;
    }
    if (!isObject(data)) {
      throw new PaymentProviderError(`Mercy Pay : réponse non JSON (HTTP ${response.status}).`, !response.ok, { status: response.status, requestId });
    }
    if (!response.ok) {
      const err = isObject(data.error) ? data.error : {};
      const code = str(err.code) ?? str(err.type) ?? 'unknown';
      const message = (str(err.message) ?? 'Erreur retournée par Mercy Pay').slice(0, 240);
      throw new PaymentProviderError(`Mercy Pay : HTTP ${response.status} ${code} — ${message}`, false, { status: response.status, code, requestId });
    }
    return data;
  }
  throw lastError ?? new PaymentProviderError('Mercy Pay : échec de la requête.', true);
}

function paymentOf(data: JsonObject): JsonObject {
  const payment = isObject(data.data) ? data.data : undefined;
  if (!payment || payment.object !== 'payment') throw new PaymentProviderError('Mercy Pay : objet paiement absent de la réponse.', false);
  return payment;
}

/** Lit un objet Payment Mercy Pay et le traduit dans le vocabulaire VOTALLY, avec tous les contrôles. */
export function readMercyPayment(payment: JsonObject, expectedId?: string): ProviderVerification {
  const id = str(payment.id);
  if (!id || !id.startsWith('pay_')) throw new PaymentProviderError('Mercy Pay : identifiant de paiement invalide.', false);
  if (expectedId && id !== expectedId) throw new PaymentProviderError('Mercy Pay : identifiant de paiement incohérent.', false);

  // Une clé sandbox ne doit jamais valider un paiement réel, et inversement.
  if (typeof payment.livemode !== 'boolean' || payment.livemode !== mercyPayLivemode()) {
    throw new PaymentProviderError('Mercy Pay : environnement du paiement (sandbox/production) incohérent avec la clé.', false);
  }

  const rawStatus = str(payment.status)?.toLowerCase();
  if (rawStatus === 'refunded' || rawStatus === 'disputed') {
    // Jamais confirmé automatiquement : un paiement remboursé ou contesté demande une revue humaine.
    throw new PaymentProviderError(`Mercy Pay : paiement ${rawStatus}, revue manuelle requise.`, false);
  }
  const status = rawStatus ? STATUS_MAP[rawStatus] : undefined;
  if (!status) throw new PaymentProviderError(`Mercy Pay : statut inconnu (${rawStatus ?? 'absent'}).`, false);

  // Si les frais Mercy Pay sont à la charge du client (fee_paid_by = customer), ils s'ajoutent à
  // `amount` et `net_amount` est le prix demandé ; sinon `amount` est le prix demandé.
  const charged = payment.fee_paid_by === 'customer' ? payment.net_amount : payment.amount;
  const amountXaf = typeof charged === 'number' && Number.isSafeInteger(charged) && charged >= 1 ? charged : undefined;
  const metadata = isObject(payment.metadata) ? payment.metadata : {};

  return {
    status,
    amountXaf,
    currency: str(payment.currency)?.toUpperCase(),
    merchantReference: str(metadata.votally_reference),
    failureReason: status === 'failed' ? (str(payment.failure_reason) ?? str(payment.failure_code) ?? 'Paiement refusé') : undefined,
    failureCode: str(payment.failure_code),
  };
}

/** Vérifie l'en-tête MercyPay-Signature (même algorithme que construct_event de la bibliothèque officielle). */
export function verifyMercyPaySignature(rawBody: Buffer, header: string | undefined, secret: string | undefined, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  let timestamp: number | undefined;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, ...rest] = part.trim().split('=');
    const value = rest.join('=');
    if (key === 't' && /^\d+$/.test(value)) timestamp = Number(value);
    else if (key === 'v1' && value) signatures.push(value);
  }
  if (timestamp === undefined || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;   // rejeu tardif
  const expected = Buffer.from(
    createHmac('sha256', secret).update(Buffer.concat([Buffer.from(`${timestamp}.`, 'ascii'), rawBody])).digest('hex'),
    'utf8',
  );
  return signatures.some((s) => {
    const candidate = Buffer.from(s, 'utf8');
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  });
}

/** Événements qui concernent l'issue d'un encaissement ; les autres sont journalisés et ignorés. */
const PAYMENT_EVENTS = new Set(['payment.succeeded', 'payment.failed']);

export const mercyPayProvider: PaymentProvider = {
  name: 'mercypay',
  webhookSignatureHeader: 'mercypay-signature',

  estimateFee(subtotalXaf: number): number {
    return Math.ceil((subtotalXaf * config.FEE_RATE_BPS) / 10_000);
  },

  async initiate({ reference, amountXaf, method, phone, email, name, purpose, eventId }) {
    if (!Number.isSafeInteger(amountXaf) || amountXaf < 1) throw new PaymentProviderError('Montant invalide pour Mercy Pay.', false);
    const provider = OPERATORS[method as keyof typeof OPERATORS];
    if (!provider) throw new PaymentProviderError('Moyen de paiement non pris en charge par l’intégration Mercy Pay.', false);
    const digits = (phone ?? '').replace(/\D/g, '');
    if (!/^237\d{9}$/.test(digits)) throw new PaymentProviderError('Numéro Mobile Money camerounais requis (237XXXXXXXXX).', false);

    const label = purpose === 'ticket' ? 'Billet' : 'Vote';
    const data = await call('POST', '/payments', {
      amount: amountXaf,
      currency: 'XAF',
      payment_method: 'mobile_money',
      country: COUNTRY,
      provider,
      phone: digits,
      ...(name ? { payer_name: name.slice(0, 255) } : {}),
      ...(email ? { payer_email: email.slice(0, 255) } : {}),
      // Les 22 premiers caractères (sans accents) sont montrés par l'opérateur au client.
      description: `VOTALLY ${label} ${reference}`.slice(0, 500),
      metadata: {
        votally_reference: reference,
        votally_type: purpose ?? 'vote',
        ...(eventId ? { votally_event_id: eventId } : {}),
      },
    }, mercyPayIdempotencyKey(reference));

    const payment = paymentOf(data);
    const verification = readMercyPayment(payment);
    if (verification.merchantReference !== reference) throw new PaymentProviderError('Mercy Pay : référence VOTALLY absente du paiement créé.', false);
    if (verification.currency !== 'XAF' || verification.amountXaf !== amountXaf) {
      throw new PaymentProviderError('Mercy Pay : montant ou devise du paiement créé incohérent.', false);
    }

    // Une action client hors téléphone (page hébergée) n'est suivie que si Mercy Pay la demande explicitement.
    const next = isObject(payment.next_action) ? payment.next_action : undefined;
    let authorizationUrl: string | undefined;
    if (next?.type === 'redirect' && str(next.redirect_url)) {
      const url = new URL(str(next.redirect_url)!);
      const allowed = new URL(config.MERCYPAY_API_BASE_URL).hostname;
      if (url.protocol !== 'https:' || url.hostname !== allowed) {
        throw new PaymentProviderError('Mercy Pay : domaine de redirection inattendu, refusé.', false);
      }
      authorizationUrl = url.toString();
    }
    return { providerReference: String(payment.id), authorizationUrl };
  },

  async verify(providerReference: string) {
    if (!/^pay_[A-Za-z0-9]+$/.test(providerReference)) throw new PaymentProviderError('Mercy Pay : référence de paiement invalide.', false);
    // Appelé pendant un webhook : Mercy Pay n'attend que 10 s une réponse 2xx, d'où un budget court
    // (2 × 4 s au plus). Au-delà, Mercy Pay renvoie l'événement, traité sans doublon.
    const data = await call('GET', `/payments/${encodeURIComponent(providerReference)}`, undefined, undefined,
      { retries: 1, timeoutMs: Math.min(config.MERCYPAY_TIMEOUT_MS, 4000) });
    return readMercyPayment(paymentOf(data), providerReference);
  },

  verifyWebhookSignature(rawBody, signature) {
    return verifyMercyPaySignature(rawBody, signature, config.MERCYPAY_WEBHOOK_SECRET);
  },

  parseWebhook(body: any): ParsedWebhook {
    const eventId = str(body?.id);
    const type = str(body?.type);
    if (!eventId || !eventId.startsWith('evt_') || !type || !isObject(body?.data)) {
      throw new PaymentProviderError('Format de webhook Mercy Pay invalide.', false);
    }
    if (!PAYMENT_EVENTS.has(type)) return { eventId, type, providerReference: null };
    const paymentId = str(body.data.id);
    if (body.data.object !== 'payment' || !paymentId) throw new PaymentProviderError('Webhook Mercy Pay sans paiement.', false);
    const metadata = isObject(body.data.metadata) ? body.data.metadata : {};
    // La référence VOTALLY sert uniquement à rattacher un paiement dont la création a eu une issue incertaine ;
    // la décision reste prise après vérification serveur à serveur.
    return { eventId, type, providerReference: paymentId, merchantReference: str(metadata.votally_reference) };
  },

  estimatePayoutFee(amountXaf: number): number {
    return Math.max(100, Math.ceil(amountXaf / 100));
  },

  async disburse() {
    // L'API des retraits existe (POST /api/v1/payouts) mais n'est pas encore branchée : voir docs/MERCYPAY.md.
    throw new PaymentProviderError('Les retraits Mercy Pay ne sont pas encore activés dans VOTALLY.', false);
  },

  async verifyPayout() {
    return { status: 'unknown' as const };
  },
};

