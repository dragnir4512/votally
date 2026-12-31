import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { config, isProd, isTest } from './config.js';
import { mercyPayProvider } from './providers/mercypay.js';
import { HttpError } from './http.js';

// ============ SMS ============
export interface SmsProvider { send(to: string, message: string): Promise<void>; }

/** SMSPro : API REST. Un HTTP 2xx signifie accepté par la passerelle, pas livré au téléphone. */
class SmsProProvider implements SmsProvider {
  async send(to: string, message: string): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(`${config.SMSPRO_API_BASE_URL.replace(/\/$/, '')}/api/v1/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.SMSPRO_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ to, message, from: config.SMSPRO_SENDER_ID }),
        signal: controller.signal,
      });
      if (!response.ok) {
        console.error('[SMSPRO] delivery request rejected', response.status);
        throw new HttpError(503, response.status === 402 ? 'Solde SMS insuffisant chez le fournisseur' : 'Impossible d’envoyer le SMS pour le moment', response.status === 402 ? 'sms_balance_insufficient' : 'sms_delivery_failed');
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      console.error('[SMSPRO] network request failed', error instanceof Error ? error.name : 'unknown');
      throw new HttpError(503, 'Service SMS temporairement indisponible', 'sms_provider_unavailable');
    } finally { clearTimeout(timeout); }
  }
}

/** Développement : simulation sans divulguer le code dans les journaux de test. */
class ConsoleSms implements SmsProvider {
  async send(to: string, message: string) {
    if (isProd) throw new Error('Aucun fournisseur SMS réel n’est configuré : envoi désactivé en production.');
    if (!isTest) console.log(`[SMS → ${to}] ${message}`);
  }
}
export const sms: SmsProvider = config.SMS_PROVIDER === 'smspro' ? new SmsProProvider() : new ConsoleSms();


const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Habillage VOTALLY des e-mails : même texte que la version brute, liens cliquables, aucune image ni police externe. */
export function emailHtml(message: { subject: string; text: string }): string {
  const body = message.text.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px">${esc(p).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}" style="color:#A3141A;word-break:break-all">${u}</a>`).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(message.subject)}</title></head>`
    + '<body style="margin:0;padding:24px 12px;background:#F3F4F2;color:#15151A;font:16px/1.6 \'Public Sans\',\'Segoe UI\',Roboto,Arial,sans-serif"><table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto">'
    + '<tr><td style="padding:0 0 16px;font:900 20px Arial,sans-serif"><span style="display:inline-block;width:32px;line-height:32px;margin-right:10px;border-radius:6px;background:#D71920;color:#fff;text-align:center">V</span>VOTALLY</td></tr>'
    + `<tr><td style="background:#fff;border:1px solid #D9DBD8;border-top:6px solid #F6D5D6;border-radius:4px;padding:28px 24px 12px"><h1 style="margin:0 0 16px;font:800 26px/1.15 Archivo,'Arial Narrow',Arial,sans-serif">${esc(message.subject)}</h1>${body}</td></tr>`
    + '<tr><td style="padding:16px 0;font-size:13px;color:#5C5F66">VOTALLY, votes et billetterie pour vos événements.</td></tr></table></body></html>';
}

export interface EmailMessage { to: string; subject: string; text: string; }
export const email = {
  async send(message: EmailMessage): Promise<void> {
    // Aucun appel réseau vers Resend pendant les tests.
    if (isTest) return;

    if (!config.RESEND_API_KEY || !config.EMAIL_FROM) {
      if (isProd) throw new HttpError(503, 'Envoi des emails indisponible pour le moment', 'email_unavailable');
      if (!isTest) console.log(`[EMAIL → ${message.to}] ${message.subject}\n${message.text}`);
      return;
    }
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text, html: emailHtml(message) }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error('[EMAIL] Resend error', response.status, detail.slice(0, 500));
      throw new HttpError(503, 'Impossible d’envoyer l’email pour le moment', 'email_delivery_failed');
    }
  },
};

// ============ PAIEMENT ============
export * from './providers/types.js';
import type { PaymentProvider, ProviderStatus } from './providers/types.js';

// --- Agrégateur factice pour développement et tests ---
const mockPayments = new Map<string, { status: ProviderStatus; amountXaf: number }>();

type PayoutOutcome = 'succeeded' | 'processing' | 'failed';
const mockPayouts = new Map<string, { status: PayoutOutcome; providerReference: string; reason?: string }>();

export const mockProvider: PaymentProvider & {
  sign(raw: string): string; setStatus(ref: string, status: ProviderStatus): void;
  /** Résultat des prochains retraits simulés (tests et développement). */
  nextPayoutOutcome: PayoutOutcome; setPayoutStatus(reference: string, status: PayoutOutcome): void;
} = {
  nextPayoutOutcome: 'succeeded',
  estimatePayoutFee: (amount) => Math.max(100, Math.ceil(amount / 100)),         // 1 %, minimum 100 FCFA
  async disburse({ reference }) {
    const known = mockPayouts.get(reference);                                      // idempotence : même référence = même résultat
    if (known) return known;
    const r = { status: mockProvider.nextPayoutOutcome, providerReference: 'MOCKPO-' + randomUUID(),
      reason: mockProvider.nextPayoutOutcome === 'failed' ? 'Compte destinataire refusé (simulation)' : undefined };
    mockPayouts.set(reference, r);
    return r;
  },
  async verifyPayout(reference) { return mockPayouts.get(reference) ?? { status: 'unknown' as const }; },
  setPayoutStatus(reference, status) { const p = mockPayouts.get(reference); if (p) p.status = status; },
  name: 'mock',
  webhookSignatureHeader: 'x-signature',
  estimateFee: (subtotal) => Math.ceil((subtotal * config.FEE_RATE_BPS) / 10_000),
  async initiate({ amountXaf }) {
    const providerReference = 'MOCK-' + randomUUID();
    mockPayments.set(providerReference, { status: 'pending', amountXaf });
    return { providerReference };
  },
  async verify(ref) {
    const p = mockPayments.get(ref);
    return p ? { status: p.status, amountXaf: p.amountXaf, currency: 'XAF' } : { status: 'failed' as const };
  },
  sign: (raw) => createHmac('sha256', config.MOCK_WEBHOOK_SECRET).update(raw).digest('hex'),
  setStatus(ref, status) { const p = mockPayments.get(ref); if (p) p.status = status; },
  verifyWebhookSignature(rawBody, signature) {
    if (!signature) return false;
    const expected = createHmac('sha256', config.MOCK_WEBHOOK_SECRET).update(rawBody).digest('hex');
    const a = Buffer.from(expected), b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  },
  parseWebhook: (body) => ({ eventId: String(body.eventId), providerReference: String(body.providerReference) }),

};

const providers: Record<string, PaymentProvider> = {
  mock: mockProvider,
  mercypay: mercyPayProvider,
};

/**
 * Anciens agrégateurs : leurs transactions restent en base, intactes (historique financier),
 * mais plus aucun appel ne part vers eux et leurs webhooks ne modifient plus rien (phase 5).
 */
export const LEGACY_PAYMENT_PROVIDERS = new Set(['notchpay']);

/** En production le simulateur n'existe pas : ni paiement, ni webhook `/webhooks/payments/mock`, ni vérification. */
export const getPaymentProvider = (name: string): PaymentProvider | undefined =>
  (name === 'mock' && isProd ? undefined : Object.hasOwn(providers, name) ? providers[name] : undefined);

/** Fournisseur utilisé pour les paiements des votes. */
export const defaultPaymentProvider = () => providers[config.PAYMENT_PROVIDER]!;

/**
 * Fournisseur des retraits des créateurs.
 *  - Production : Mercy Pay (clé live, seule autorisée en production) dès que PAYMENT_PROVIDER=mercypay
 *    ou PAYOUT_PROVIDER=mercypay ; sinon aucun retrait n'est possible (le simulateur n'est jamais utilisé).
 *  - Hors production : simulateur, sauf PAYOUT_PROVIDER=mercypay (tests sur double de l'API, essais sandbox).
 */
export function payoutProviderName(): 'mercypay' | 'mock' | null {
  if (config.PAYOUT_PROVIDER) return config.PAYOUT_PROVIDER === 'mock' && isProd ? null : config.PAYOUT_PROVIDER;
  if (isProd) return config.PAYMENT_PROVIDER === 'mercypay' ? 'mercypay' : null;
  return 'mock';
}

/** Mode des retraits, affiché honnêtement aux organisateurs. */
export function payoutMode(): 'live' | 'sandbox' | 'simulation' | 'unavailable' {
  const name = payoutProviderName();
  if (!name) return 'unavailable';
  if (name === 'mock') return 'simulation';
  return config.MERCYPAY_API_KEY?.startsWith('mp_live_') ? 'live' : 'sandbox';
}

export const defaultPayoutProvider = (): PaymentProvider => {
  const name = payoutProviderName();
  if (!name) {
    throw new HttpError(503, 'Les retraits sont temporairement indisponibles : aucun fournisseur de décaissement réel n’est configuré.', 'payout_provider_unavailable');
  }
  return providers[name]!;
};
