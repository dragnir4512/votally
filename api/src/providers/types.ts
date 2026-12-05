/** Contrat commun des agrégateurs de paiement (isolé ici pour éviter les imports circulaires). */
export type PaymentMethod = 'mtn_momo' | 'orange_money' | 'card';
/** Type de transaction métier (phase 4) : « VT-… » pour les votes, « TK-… » pour les billets. */
export type PaymentPurpose = 'vote' | 'ticket';
export type ProviderStatus = 'pending' | 'succeeded' | 'failed' | 'expired';

/** Résultat d'une vérification serveur à serveur. */
export interface ProviderVerification {
  status: ProviderStatus;
  /** Montant demandé au payeur, en FCFA entiers (hors frais propres à l'agrégateur). */
  amountXaf?: number;
  /** Devise réellement encaissée, si l'agrégateur la renvoie. */
  currency?: string;
  /** Notre référence (VT-… / TK-…) telle que l'agrégateur l'a gardée, si disponible. */
  merchantReference?: string;
  failureReason?: string;
  failureCode?: string;
}

export interface ParsedWebhook {
  eventId: string;
  type?: string;
  /** null : événement reçu et journalisé, mais sans effet sur un encaissement. */
  providerReference: string | null;
  merchantReference?: string;
}

/**
 * Erreur d'agrégateur. `ambiguous` = on ne sait pas si l'opération a eu lieu (délai dépassé, réseau, 5xx) :
 * il ne faut alors PAS conclure à un échec, mais laisser le rapprochement trancher.
 */
export class PaymentProviderError extends Error {
  constructor(message: string, readonly ambiguous: boolean, readonly detail: { status?: number; code?: string; requestId?: string } = {}) {
    super(message);
    this.name = 'PaymentProviderError';
  }
}

/** Contrat à implémenter pour chaque agrégateur. */
export interface PaymentProvider {
  readonly name: string;
  /** En-tête HTTP (minuscules) qui porte la signature des webhooks. */
  readonly webhookSignatureHeader: string;
  /** Frais de transaction affichés au votant AVANT paiement (FCFA entiers). */
  estimateFee(subtotalXaf: number): number;
  initiate(i: {
    reference: string;
    amountXaf: number;
    method: PaymentMethod;
    phone?: string;
    email?: string;
    name?: string;
    /** Nature de la transaction : les votes et les billets ont des références, comptes et commissions distincts. */
    purpose?: PaymentPurpose;
    /** Événement (concours) concerné, transmis à l'agrégateur pour la traçabilité. */
    eventId?: string;
  }): Promise<{ providerReference: string; authorizationUrl?: string }>;
  /** Vérification serveur à serveur : on ne se fie JAMAIS au seul contenu du webhook ni à une redirection. */
  verify(providerReference: string): Promise<ProviderVerification>;
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean;
  parseWebhook(body: any): ParsedWebhook;

  // ---- Retraits des créateurs (décaissement vers Mobile Money) ----
  estimatePayoutFee(amountXaf: number): number;
  /** `reference` (identifiant du retrait chez nous) sert de clé d'idempotence côté agrégateur. */
  disburse(i: { reference: string; amountXaf: number; method: 'mtn_momo' | 'orange_money'; phone: string; name: string }):
    Promise<{ providerReference: string; status: 'succeeded' | 'processing' | 'failed'; reason?: string }>;
  verifyPayout(reference: string): Promise<{ status: 'succeeded' | 'processing' | 'failed' | 'unknown'; providerReference?: string; reason?: string }>;
}
