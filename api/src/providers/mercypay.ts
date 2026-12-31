import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import {
  CARD_MIN_XAF,
  PaymentProviderError,
  type PaymentProvider,
  type ProviderStatus,
  type ProviderVerification,
  type ParsedWebhook,
  type PayoutResult,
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
      throw new PaymentProviderError(`Mercy Pay : HTTP ${response.status} ${code} — ${message}`, false,
        { status: response.status, code, requestId, message, param: str(err.param) });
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

// ---------------------------------------------------------------------------------------------
// Carte bancaire — page de paiement hébergée (docs.mercy-pay.com/payments/checkout-sessions,
// /api/checkout-sessions/create et /get). Aucune donnée de carte ne passe par VOTALLY.
//  - POST /api/v1/checkout_sessions : amount, currency, payment_method_types ["card"],
//    preferred_payment_method "card", payer_name / payer_email / payer_phone (pré-remplissage),
//    success_url / cancel_url, metadata. Réponse : session « cs_… » avec checkout_url, expire en 30 min.
//  - GET /api/v1/checkout_sessions/{id} : statut (created, pending_payment, completed, expired,
//    cancelled) et `payment` (dernière tentative, objet Payment « pay_… » ou null).
//  - La référence agrégateur enregistrée chez VOTALLY est l'identifiant de SESSION (cs_…) : il est connu
//    dès la création, alors que le paiement n'existe qu'une fois la carte saisie. Les webhooks payment.*
//    portent `checkout_session` et sont rattachés par cet identifiant.
//  - Un refus de carte n'est pas définitif tant que la session est ouverte (le payeur peut réessayer).
// ---------------------------------------------------------------------------------------------

const SESSION_STATUSES = new Set(['created', 'pending_payment', 'completed', 'expired', 'cancelled']);

function sessionOf(data: JsonObject): JsonObject {
  const session = isObject(data.data) ? data.data : undefined;
  if (!session || session.object !== 'checkout_session') throw new PaymentProviderError('Mercy Pay : session de paiement absente de la réponse.', false);
  return session;
}

/** Lit une session de paiement Mercy Pay (carte) et la traduit dans le vocabulaire VOTALLY. */
export function readMercyCheckoutSession(session: JsonObject, expectedId?: string): ProviderVerification {
  const id = str(session.id);
  if (!id || !/^cs_[A-Za-z0-9]+$/.test(id)) throw new PaymentProviderError('Mercy Pay : identifiant de session invalide.', false);
  if (expectedId && id !== expectedId) throw new PaymentProviderError('Mercy Pay : identifiant de session incohérent.', false);
  if (typeof session.livemode !== 'boolean' || session.livemode !== mercyPayLivemode()) {
    throw new PaymentProviderError('Mercy Pay : environnement de la session (sandbox/production) incohérent avec la clé.', false);
  }
  const status = str(session.status)?.toLowerCase();
  if (!status || !SESSION_STATUSES.has(status)) throw new PaymentProviderError(`Mercy Pay : statut de session inconnu (${status ?? 'absent'}).`, false);
  const metadata = isObject(session.metadata) ? session.metadata : {};
  const sessionReference = str(metadata.votally_reference);

  const payment = isObject(session.payment) ? session.payment : undefined;
  if (payment) {
    const linked = str(payment.checkout_session);
    if (linked && linked !== id) throw new PaymentProviderError('Mercy Pay : paiement rattaché à une autre session.', false);
    const v = readMercyPayment(payment);
    if (v.merchantReference && sessionReference && v.merchantReference !== sessionReference) {
      throw new PaymentProviderError('Mercy Pay : référence VOTALLY incohérente entre la session et le paiement.', false);
    }
    const merchantReference = sessionReference ?? v.merchantReference;
    if (v.status === 'succeeded') return { ...v, merchantReference };
    // Carte refusée : le payeur peut réessayer tant que la session est ouverte.
    if (status !== 'expired' && status !== 'cancelled' && status !== 'completed') {
      return { status: 'pending', merchantReference, currency: v.currency };
    }
    if (status === 'completed') return { ...v, merchantReference };
    return { status: 'expired', merchantReference, currency: v.currency, failureReason: v.failureReason ?? 'Session de paiement expirée', failureCode: v.failureCode };
  }
  if (status === 'completed') throw new PaymentProviderError('Mercy Pay : session payée sans paiement associé.', false);
  if (status === 'expired' || status === 'cancelled') {
    return { status: 'expired', merchantReference: sessionReference, failureReason: 'Session de paiement expirée sans paiement' };
  }
  return { status: 'pending', merchantReference: sessionReference };
}

/** Domaine des pages hébergées : seul celui de l'API Mercy Pay configurée est accepté. */
function hostedUrl(raw: string | undefined): string {
  if (!raw) throw new PaymentProviderError('Mercy Pay : page de paiement absente de la session.', false);
  let url: URL;
  try { url = new URL(raw); } catch { throw new PaymentProviderError('Mercy Pay : adresse de la page de paiement invalide.', false); }
  const allowed = new URL(config.MERCYPAY_API_BASE_URL).hostname;
  if (url.protocol !== 'https:' || url.hostname !== allowed) {
    throw new PaymentProviderError('Mercy Pay : domaine de redirection inattendu, refusé.', false);
  }
  return url.toString();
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

// ---------------------------------------------------------------------------------------------
// Retraits (payouts) — documentation officielle : docs.mercy-pay.com/api/payouts/create,
// /api/payouts/get, /api/payouts/list et les webhooks payout.paid / payout.failed / payout.canceled.
//  - POST /api/v1/payouts : « Clé live seulement ». Idempotency-Key obligatoire (rejouable 24 h).
//    `amount` est débité EN TOTALITÉ du solde Mercy Pay de VOTALLY ; Mercy Pay retient sa commission
//    (`fee_amount`, « 2 % » selon la doc, ~2,3 % constaté en sandbox) et envoie `net_amount` au bénéficiaire.
//    La sandbox accepte les retraits (la doc dit « clé live seulement »).
//  - 422 validation_failed (param amount) : « Solde disponible insuffisant pour ce montant. »
//  - GET /api/v1/payouts/{id} : état du retrait ; GET /api/v1/payouts : liste filtrable par date.
// ---------------------------------------------------------------------------------------------


/** Clé d'idempotence stable par retrait VOTALLY : renvoyer la demande ne crée jamais un second retrait. */
export const mercyPayPayoutIdempotencyKey = (payoutId: string) => `votally-payout-${payoutId}`;

/** Statuts de l'objet Payout (enum du contrat officiel) traduits pour VOTALLY. */
const PAYOUT_STATUS_MAP: Record<string, PayoutResult['status']> = {
  requested: 'processing',
  approved: 'processing',
  processing: 'processing',
  paid: 'succeeded',
  failed: 'failed',
  rejected: 'failed',
  canceled: 'failed',
};

const intOrUndefined = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : undefined);

function payoutOf(data: JsonObject): JsonObject {
  const payout = isObject(data.data) ? data.data : undefined;
  if (!payout || payout.object !== 'payout') throw new PaymentProviderError('Mercy Pay : objet retrait absent de la réponse.', false);
  return payout;
}

/**
 * Lit un objet Payout Mercy Pay avec tous les contrôles : identifiant, environnement, devise, montant,
 * rattachement au retrait VOTALLY (métadonnées) et cohérence commission + net = montant.
 */
export function readMercyPayout(payout: JsonObject, expected: { payoutId: string; amountXaf?: number; providerReference?: string | null }): PayoutResult {
  const id = str(payout.id);
  if (!id || !/^po_[A-Za-z0-9]+$/.test(id)) throw new PaymentProviderError('Mercy Pay : identifiant de retrait invalide.', false);
  if (expected.providerReference && id !== expected.providerReference) throw new PaymentProviderError('Mercy Pay : identifiant de retrait incohérent.', false);
  if (typeof payout.livemode !== 'boolean' || payout.livemode !== mercyPayLivemode()) {
    throw new PaymentProviderError('Mercy Pay : environnement du retrait (sandbox/production) incohérent avec la clé.', false);
  }
  const metadata = isObject(payout.metadata) ? payout.metadata : {};
  if (str(metadata.votally_payout_id) !== expected.payoutId) throw new PaymentProviderError('Mercy Pay : retrait non rattaché à ce retrait VOTALLY.', false);
  if (str(payout.currency)?.toUpperCase() !== 'XAF') throw new PaymentProviderError('Mercy Pay : devise du retrait inattendue.', false);
  const amount = intOrUndefined(payout.amount);
  if (amount === undefined || (expected.amountXaf !== undefined && amount !== expected.amountXaf)) {
    throw new PaymentProviderError('Mercy Pay : montant du retrait incohérent.', false);
  }
  const fee = intOrUndefined(payout.fee_amount);
  const net = intOrUndefined(payout.net_amount);
  const amountsKnown = fee !== undefined && net !== undefined;
  if (amountsKnown && (fee < 0 || net < 1 || fee + net !== amount)) throw new PaymentProviderError('Mercy Pay : commission et montant net du retrait incohérents.', false);

  const rawStatus = str(payout.status)?.toLowerCase();
  const status = rawStatus ? PAYOUT_STATUS_MAP[rawStatus] : undefined;
  if (!status) throw new PaymentProviderError(`Mercy Pay : statut de retrait inconnu (${rawStatus ?? 'absent'}).`, false);
  const failureCode = str(payout.failure_code);
  return {
    status,
    providerReference: id,
    providerStatus: rawStatus,
    statusDetail: str(payout.status_detail) ?? null,
    failureCode,
    reason: status === 'failed'
      ? (str(payout.failure_reason) ?? (rawStatus === 'canceled' ? 'Retrait annulé chez Mercy Pay' : rawStatus === 'rejected' ? 'Retrait refusé par Mercy Pay' : failureCode ?? 'Retrait échoué'))
      : undefined,
    ...(amountsKnown ? { providerFeeXaf: fee, providerNetXaf: net } : {}),
  };
}

/** Erreurs de création définitives : aucun retrait n'a été créé chez Mercy Pay, rien n'est débité. */
const DEFINITIVE_PAYOUT_ERRORS = new Set([400, 401, 403, 404, 422]);

function definitiveFailure(error: PaymentProviderError): PayoutResult {
  const { status, code, message } = error.detail;
  let reason: string;
  if (status === 422 && /trop de demandes/i.test(message ?? '')) {
    // Plafond de Mercy Pay sur le compte marchand de VOTALLY (constaté en sandbox : 10 retraits créés sur une période
    // glissante), renvoyé avec le même code et le même `param` qu'un solde insuffisant : seul le texte les distingue.
    reason = 'Mercy Pay limite le nombre de retraits envoyés sur une courte période. Votre solde n’a pas été débité ; réessayez dans quelques heures.';
  } else if (status === 422 && /solde/i.test(message ?? '')) {
    reason = 'Solde Mercy Pay de VOTALLY insuffisant pour ce retrait. Votre solde n’a pas été débité ; réessayez plus tard.';
  } else if (status === 403 && code === 'live_mode_requires_kyc') {
    reason = 'Le compte Mercy Pay de VOTALLY n’est pas encore autorisé à envoyer des retraits réels.';
  } else if (status === 422) {
    reason = `Retrait refusé par Mercy Pay : ${message ?? 'données invalides'}`;
  } else {
    reason = `Retrait refusé par Mercy Pay (${code ?? `HTTP ${status}`}).`;
  }
  return { status: 'failed', reason: reason.slice(0, 300), failureCode: code, providerStatus: undefined };
}

/** Clé d'idempotence du virement entre soldes préparant un retrait. */
export const mercyPayWalletTransferIdempotencyKey = (payoutId: string, from: string) => `votally-transfer-${payoutId}-${from}`;

/**
 * Mercy Pay tient un solde marchand PAR OPÉRATEUR : les paiements Orange alimentent le solde Orange, et un retrait
 * vers MTN part du solde MTN. Avant un retrait, on complète si besoin le solde de l'opérateur du bénéficiaire depuis
 * les autres soldes mobile money camerounais (POST /wallet_transfers : immédiat, sans frais, entre soldes de VOTALLY).
 * Au mieux : en cas d'échec, le retrait est tout de même demandé et Mercy Pay tranche.
 */
async function coverPayoutWallet(payoutId: string, provider: string, amountXaf: number): Promise<void> {
  try {
    const budget = { retries: 1, timeoutMs: Math.min(config.MERCYPAY_TIMEOUT_MS, 4000) };
    const list = await call('GET', '/wallets?limit=100', undefined, undefined, budget);
    const wallets = (Array.isArray(list.data) ? list.data : []).filter((w): w is JsonObject => isObject(w)
      && w.channel === 'mobile_money' && w.country === COUNTRY && w.currency === 'XAF' && w.livemode === mercyPayLivemode()
      && typeof w.id === 'string' && typeof w.available_balance === 'number');
    const available = (w: JsonObject) => Math.max(0, Number(w.available_balance));
    let missing = amountXaf - wallets.filter((w) => w.provider === provider).reduce((n, w) => n + available(w), 0);
    if (missing <= 0) return;
    const others = wallets.filter((w) => w.provider !== provider).sort((a, b) => available(b) - available(a));
    if (others.reduce((n, w) => n + available(w), 0) < missing) return;      // insuffisant au total : rien n'est déplacé
    for (const w of others) {
      const amount = Math.min(missing, available(w));
      if (amount <= 0) break;
      await call('POST', '/wallet_transfers', { from_wallet: String(w.id), to_provider: provider, amount },
        mercyPayWalletTransferIdempotencyKey(payoutId, String(w.id)), budget);
      console.info('[mercypay] solde complété avant retrait', payoutId, String(w.provider), '→', provider, amount);
      missing -= amount;
      if (missing <= 0) break;
    }
  } catch (error) {
    console.warn('[mercypay] solde de l’opérateur non complété', payoutId, error instanceof Error ? error.message : error);
  }
}

/** Recherche d'un retrait par sa référence VOTALLY (métadonnées), après une création à l'issue incertaine. */
async function findMercyPayoutByMetadata(payoutId: string, since: Date): Promise<JsonObject | undefined> {
  const from = Math.floor(since.getTime() / 1000) - 600;           // marge de 10 minutes sur l'horloge
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ 'created[gte]': String(from), limit: '100', ...(cursor ? { starting_after: cursor } : {}) });
    const list = await call('GET', `/payouts?${qs}`, undefined, undefined, { retries: 1, timeoutMs: Math.min(config.MERCYPAY_TIMEOUT_MS, 8000) });
    const items = Array.isArray(list.data) ? list.data : [];
    const hit = items.find((p) => isObject(p) && isObject(p.metadata) && p.metadata.votally_payout_id === payoutId);
    if (hit) return hit as JsonObject;
    cursor = str(list.next_cursor);
    if (!list.has_more || !cursor) return undefined;
  }
  // Trop de retraits à parcourir : on ne conclut pas à l'absence (un renvoi pourrait doubler le retrait).
  throw new PaymentProviderError('Mercy Pay : recherche du retrait non concluante.', true);
}

/** Événements qui concernent l'issue d'un encaissement ; les autres sont journalisés et ignorés. */
const PAYMENT_EVENTS = new Set(['payment.succeeded', 'payment.failed']);
/** Événements de retrait (documentation officielle des webhooks). */
const PAYOUT_EVENTS = new Set(['payout.paid', 'payout.failed', 'payout.canceled']);
/** Session de paiement (carte) payée : relue chez Mercy Pay comme un paiement. */
const SESSION_COMPLETED_EVENT = 'checkout_session.completed';

export const mercyPayProvider: PaymentProvider = {
  name: 'mercypay',
  webhookSignatureHeader: 'mercypay-signature',

  estimateFee(subtotalXaf: number): number {
    return Math.ceil((subtotalXaf * config.FEE_RATE_BPS) / 10_000);
  },

  async initiate({ reference, amountXaf, method, phone, email, name, purpose, eventId, returnUrl }) {
    if (!Number.isSafeInteger(amountXaf) || amountXaf < 1) throw new PaymentProviderError('Montant invalide pour Mercy Pay.', false);
    const label = purpose === 'ticket' ? 'Billet' : 'Vote';
    const metadata = {
      votally_reference: reference,
      votally_type: purpose ?? 'vote',
      ...(eventId ? { votally_event_id: eventId } : {}),
    };

    if (method === 'card') {
      if (amountXaf < CARD_MIN_XAF) throw new PaymentProviderError(`Mercy Pay : la carte demande au moins ${CARD_MIN_XAF} FCFA.`, false);
      if (!returnUrl) throw new PaymentProviderError('Mercy Pay : page de retour requise pour la carte.', false);
      const digits = (phone ?? '').replace(/\D/g, '');
      const data = await call('POST', '/checkout_sessions', {
        amount: amountXaf,
        currency: 'XAF',
        payment_method_types: ['card'],
        preferred_payment_method: 'card',
        description: `VOTALLY ${label} ${reference}`.slice(0, 500),
        ...(name ? { payer_name: name.slice(0, 255) } : {}),
        ...(email ? { payer_email: email.slice(0, 255) } : {}),
        ...(digits ? { payer_phone: `+${digits}`.slice(0, 20) } : {}),
        success_url: returnUrl,
        cancel_url: `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}annule=1`,
        metadata,
      }, mercyPayIdempotencyKey(reference));
      const session = sessionOf(data);
      const verification = readMercyCheckoutSession(session);
      if (verification.merchantReference !== reference) throw new PaymentProviderError('Mercy Pay : référence VOTALLY absente de la session créée.', false);
      if (session.amount !== amountXaf || str(session.currency)?.toUpperCase() !== 'XAF') {
        throw new PaymentProviderError('Mercy Pay : montant ou devise de la session créée incohérent.', false);
      }
      return { providerReference: String(session.id), authorizationUrl: hostedUrl(str(session.checkout_url)) };
    }

    const provider = OPERATORS[method as keyof typeof OPERATORS];
    if (!provider) throw new PaymentProviderError('Moyen de paiement non pris en charge par l’intégration Mercy Pay.', false);
    const digits = (phone ?? '').replace(/\D/g, '');
    if (!/^237\d{9}$/.test(digits)) throw new PaymentProviderError('Numéro Mobile Money camerounais requis (237XXXXXXXXX).', false);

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
      metadata,
    }, mercyPayIdempotencyKey(reference));

    const payment = paymentOf(data);
    const verification = readMercyPayment(payment);
    if (verification.merchantReference !== reference) throw new PaymentProviderError('Mercy Pay : référence VOTALLY absente du paiement créé.', false);
    if (verification.currency !== 'XAF' || verification.amountXaf !== amountXaf) {
      throw new PaymentProviderError('Mercy Pay : montant ou devise du paiement créé incohérent.', false);
    }

    // Une action client hors téléphone (page hébergée) n'est suivie que si Mercy Pay la demande explicitement.
    const next = isObject(payment.next_action) ? payment.next_action : undefined;
    const authorizationUrl = next?.type === 'redirect' && str(next.redirect_url) ? hostedUrl(str(next.redirect_url)) : undefined;
    return { providerReference: String(payment.id), authorizationUrl };
  },

  async verify(providerReference: string) {
    // Appelé pendant un webhook : Mercy Pay n'attend que 10 s une réponse 2xx, d'où un budget court
    // (2 × 4 s au plus). Au-delà, Mercy Pay renvoie l'événement, traité sans doublon.
    const budget = { retries: 1, timeoutMs: Math.min(config.MERCYPAY_TIMEOUT_MS, 4000) };
    if (/^cs_[A-Za-z0-9]+$/.test(providerReference)) {
      const data = await call('GET', `/checkout_sessions/${encodeURIComponent(providerReference)}`, undefined, undefined, budget);
      return readMercyCheckoutSession(sessionOf(data), providerReference);
    }
    if (!/^pay_[A-Za-z0-9]+$/.test(providerReference)) throw new PaymentProviderError('Mercy Pay : référence de paiement invalide.', false);
    const data = await call('GET', `/payments/${encodeURIComponent(providerReference)}`, undefined, undefined, budget);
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
    if (PAYOUT_EVENTS.has(type)) {
      const payoutId = str(body.data.id);
      if (body.data.object !== 'payout' || !payoutId || !/^po_[A-Za-z0-9]+$/.test(payoutId)) throw new PaymentProviderError('Webhook Mercy Pay sans retrait.', false);
      const metadata = isObject(body.data.metadata) ? body.data.metadata : {};
      // L'issue n'est jamais lue dans le webhook : elle est relue chez Mercy Pay (GET /payouts/{id}).
      return { eventId, type, providerReference: null, payoutReference: payoutId, merchantPayoutId: str(metadata.votally_payout_id) };
    }
    if (type === SESSION_COMPLETED_EVENT) {
      const sessionId = str(body.data.id);
      if (body.data.object !== 'checkout_session' || !sessionId || !/^cs_[A-Za-z0-9]+$/.test(sessionId)) {
        throw new PaymentProviderError('Webhook Mercy Pay sans session de paiement.', false);
      }
      const metadata = isObject(body.data.metadata) ? body.data.metadata : {};
      return { eventId, type, providerReference: sessionId, merchantReference: str(metadata.votally_reference) };
    }
    if (!PAYMENT_EVENTS.has(type)) return { eventId, type, providerReference: null };
    const paymentId = str(body.data.id);
    if (body.data.object !== 'payment' || !paymentId) throw new PaymentProviderError('Webhook Mercy Pay sans paiement.', false);
    const metadata = isObject(body.data.metadata) ? body.data.metadata : {};
    // Paiement par carte via une page hébergée : VOTALLY connaît la session (cs_…), pas le paiement.
    const sessionId = str(body.data.checkout_session);
    const providerReference = sessionId && /^cs_[A-Za-z0-9]+$/.test(sessionId) ? sessionId : paymentId;
    // La référence VOTALLY sert uniquement à rattacher un paiement dont la création a eu une issue incertaine ;
    // la décision reste prise après vérification serveur à serveur.
    return { eventId, type, providerReference, merchantReference: str(metadata.votally_reference) };
  },

  estimatePayoutFee(amountXaf: number): number {
    // Estimation (MERCYPAY_PAYOUT_FEE_BPS) arrondie au supérieur : jamais plus promis que reçu.
    return Math.ceil((amountXaf * config.MERCYPAY_PAYOUT_FEE_BPS) / 10_000);
  },

  async disburse({ reference, amountXaf, method, phone, name }) {
    if (!Number.isSafeInteger(amountXaf) || amountXaf < 1) throw new PaymentProviderError('Montant de retrait invalide pour Mercy Pay.', false);
    const provider = OPERATORS[method as keyof typeof OPERATORS];
    if (!provider) throw new PaymentProviderError('Opérateur de retrait non pris en charge.', false);
    const digits = (phone ?? '').replace(/\D/g, '');
    if (!/^237\d{9}$/.test(digits)) throw new PaymentProviderError('Numéro Mobile Money camerounais requis (237XXXXXXXXX).', false);

    await coverPayoutWallet(reference, provider, amountXaf);
    let data: JsonObject;
    try {
      data = await call('POST', '/payouts', {
        amount: amountXaf,                       // débité en totalité du solde Mercy Pay de VOTALLY
        currency: 'XAF',
        destination: { type: 'mobile_money', country: COUNTRY, provider, phone: digits },
        metadata: { votally_payout_id: reference, votally_type: 'payout', ...(name ? { votally_account_name: name.slice(0, 120) } : {}) },
      }, mercyPayPayoutIdempotencyKey(reference));
    } catch (error) {
      if (error instanceof PaymentProviderError && !error.ambiguous && DEFINITIVE_PAYOUT_ERRORS.has(error.detail.status ?? 0)) {
        console.warn('[mercypay] retrait refusé à la création', reference, error.detail.status, error.detail.code ?? '-', `param=${error.detail.param ?? '-'}`, error.detail.message ?? '-');
        return definitiveFailure(error);
      }
      // Réseau, délai, 5xx, 409, 429 : on ne sait pas si le retrait existe. Rien n'est conclu.
      throw error instanceof PaymentProviderError ? new PaymentProviderError(error.message, true, error.detail) : error;
    }
    return readMercyPayout(payoutOf(data), { payoutId: reference, amountXaf });
  },

  async verifyPayout(reference, known = {}) {
    if (known.providerReference) {
      if (!/^po_[A-Za-z0-9]+$/.test(known.providerReference)) throw new PaymentProviderError('Mercy Pay : référence de retrait invalide.', false);
      const data = await call('GET', `/payouts/${encodeURIComponent(known.providerReference)}`, undefined, undefined,
        { retries: 1, timeoutMs: Math.min(config.MERCYPAY_TIMEOUT_MS, 4000) });
      return readMercyPayout(payoutOf(data), { payoutId: reference, providerReference: known.providerReference, amountXaf: known.amountXaf });
    }
    // Création à l'issue incertaine : on cherche le retrait par sa référence VOTALLY avant tout renvoi.
    const found = await findMercyPayoutByMetadata(reference, known.requestedAt ?? new Date(Date.now() - 48 * 3600_000));
    return found ? readMercyPayout(found, { payoutId: reference, amountXaf: known.amountXaf }) : { status: 'unknown' as const };
  },
};

