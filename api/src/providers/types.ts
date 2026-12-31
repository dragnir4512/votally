/** Contrat commun des agrégateurs de paiement (isolé ici pour éviter les imports circulaires). */
export type PaymentMethod = 'mtn_momo' | 'orange_money' | 'card';
/** Type de transaction métier (phase 4) : « VT-… » pour les votes, « TK-… » pour les billets. */
export type PaymentPurpose = 'vote' | 'ticket';
export type ProviderStatus = 'pending' | 'succeeded' | 'failed' | 'expired';

/** Montant minimum d'un paiement par carte chez Mercy Pay (docs.mercy-pay.com, « Montants et devises »). */
export const CARD_MIN_XAF = 5000;
/** Plafond d'un paiement mobile money au Cameroun chez Mercy Pay (même page), frais du payeur compris. */
export const MOBILE_MONEY_MAX_XAF = 400_000;
/**
 * Durée de vie d'une page de paiement par carte Mercy Pay (30 min, non réglable). Les commandes payées
 * par carte restent ouvertes un peu plus longtemps pour ne pas expirer avant la page.
 */
export const CARD_ORDER_EXPIRY_MINUTES = 31;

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
  /** Événement de retrait (payout.*) : identifiant du retrait chez l'agrégateur (po_…). */
  payoutReference?: string;
  /** Identifiant VOTALLY du retrait, tel que gardé dans les métadonnées de l'agrégateur. */
  merchantPayoutId?: string;
}

/** Issue d'un retrait telle que lue chez l'agrégateur (création ou vérification). */
export interface PayoutResult {
  status: 'succeeded' | 'processing' | 'failed';
  providerReference?: string;
  reason?: string;
  /** Statut brut de l'agrégateur (ex. Mercy Pay : requested, approved, processing, paid, failed, rejected, canceled). */
  providerStatus?: string;
  statusDetail?: string | null;
  failureCode?: string;
  /** Commission et montant net réellement appliqués par l'agrégateur, s'il les communique. */
  providerFeeXaf?: number;
  providerNetXaf?: number;
}

/**
 * Erreur d'agrégateur. `ambiguous` = on ne sait pas si l'opération a eu lieu (délai dépassé, réseau, 5xx) :
 * il ne faut alors PAS conclure à un échec, mais laisser le rapprochement trancher.
 */
export class PaymentProviderError extends Error {
  constructor(message: string, readonly ambiguous: boolean, readonly detail: { status?: number; code?: string; requestId?: string; message?: string; param?: string } = {}) {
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
    /** Page de retour sur VOTALLY après une page de paiement hébergée (carte bancaire). */
    returnUrl?: string;
  }): Promise<{ providerReference: string; authorizationUrl?: string }>;
  /** Vérification serveur à serveur : on ne se fie JAMAIS au seul contenu du webhook ni à une redirection. */
  verify(providerReference: string): Promise<ProviderVerification>;
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean;
  parseWebhook(body: any): ParsedWebhook;

  // ---- Retraits des créateurs (décaissement vers Mobile Money) ----
  estimatePayoutFee(amountXaf: number): number;
  /**
   * `reference` (identifiant du retrait chez nous) sert de clé d'idempotence côté agrégateur.
   * `amountXaf` : montant brut débité du solde de l'organisateur ; `netXaf` : montant annoncé au bénéficiaire.
   * Lève une PaymentProviderError `ambiguous` si l'on ne sait pas si le retrait a été créé.
   */
  disburse(i: { reference: string; amountXaf: number; netXaf: number; method: 'mtn_momo' | 'orange_money'; phone: string; name: string }):
    Promise<PayoutResult>;
  /** `unknown` : l'agrégateur ne connaît pas ce retrait (jamais créé), il peut être envoyé (même clé). */
  verifyPayout(reference: string, known?: { providerReference?: string | null; requestedAt?: Date; amountXaf?: number }):
    Promise<PayoutResult | { status: 'unknown' }>;
}
