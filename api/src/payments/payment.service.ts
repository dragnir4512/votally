import { config } from '../config.js';
import { HttpError } from '../http.js';
import { CARD_MIN_XAF, CARD_ORDER_EXPIRY_MINUTES, MOBILE_MONEY_MAX_XAF } from '../providers/types.js';
import type { PaymentMethod, PaymentProvider, PaymentPurpose } from '../providers.js';

export type ProviderPaymentInput = Parameters<PaymentProvider['initiate']>[0];

/**
 * Page de retour après une page de paiement hébergée (carte) : le site principal, c'est-à-dire la
 * première origine de CORS_ORIGINS. Le retour ne confirme rien : il relance la vérification serveur.
 */
export function paymentReturnUrl(reference: string) {
  const site = config.CORS_ORIGINS.split(',')[0]!.trim().replace(/\/$/, '');
  return `${site}/paiement/retour?order=${encodeURIComponent(reference)}`;
}

/**
 * Limites de montant de l'agrégateur : minimum par carte, maximum en mobile money. L'e-mail reste facultatif : Mercy Pay ne l'exige pas
 * (payer_email sert seulement à pré-remplir la page de paiement et à envoyer le reçu).
 */
export function assertPaymentAmount(method: PaymentMethod, totalXaf: number) {
  if (method !== 'card') {
    if (totalXaf > MOBILE_MONEY_MAX_XAF) {
      throw new HttpError(422, `Un paiement Mobile Money ne peut pas dépasser ${MOBILE_MONEY_MAX_XAF.toLocaleString('fr-FR')} FCFA, frais compris. Réduis la quantité ou paie en plusieurs fois.`, 'mobile_money_maximum_amount');
    }
    return;
  }
  if (totalXaf < CARD_MIN_XAF) {
    throw new HttpError(422, `Le paiement par carte demande un total d'au moins ${CARD_MIN_XAF.toLocaleString('fr-FR')} FCFA`, 'card_minimum_amount');
  }
}

/** Durée minimale d'une commande selon le moyen de paiement (la page carte reste ouverte 30 min). */
export const minOrderMinutes = (method: PaymentMethod) => (method === 'card' ? CARD_ORDER_EXPIRY_MINUTES : 0);

/**
 * Orchestration commune des paiements VOTALLY.
 * Les modules métier restent responsables de leurs commandes et de leur persistance.
 */
export async function initiateProviderPayment(
  provider: PaymentProvider,
  input: ProviderPaymentInput,
) {
  if (!Number.isSafeInteger(input.amountXaf) || input.amountXaf <= 0) {
    throw new Error('Montant de paiement invalide.');
  }
  if (!input.phone && !input.email) {
    throw new Error('Un numéro de téléphone ou un e-mail est requis par le prestataire.');
  }
  return provider.initiate(input);
}

/**
 * Vérification serveur à serveur d'un paiement, avec les contrôles financiers communs à tous les
 * agrégateurs : montant exact, devise XAF, référence VOTALLY (quand l'agrégateur la renvoie).
 * Un paiement réussi qui ne passe pas un contrôle n'est JAMAIS confirmé : l'erreur est journalisée
 * et l'événement reste à traiter pour une revue.
 */
export async function verifyProviderPayment(
  provider: PaymentProvider,
  providerReference: string,
  expectedAmountXaf: number,
  expectedReference?: string,
) {
  const result = await provider.verify(providerReference);
  if (result.merchantReference && expectedReference && result.merchantReference !== expectedReference) {
    throw new Error(`Référence incohérente : ${result.merchantReference} reçue, ${expectedReference} attendue.`);
  }
  if (result.status === 'succeeded') {
    if (!Number.isSafeInteger(result.amountXaf) || result.amountXaf !== expectedAmountXaf) {
      throw new Error(
        `Montant absent ou incohérent : ${result.amountXaf ?? 'non fourni'} reçu, ${expectedAmountXaf} attendu.`,
      );
    }
    if (result.currency !== 'XAF') {
      throw new Error(`Devise absente ou incohérente : ${result.currency ?? 'non fournie'} reçue, XAF attendue.`);
    }
  }
  return result;
}

/**
 * Type de transaction déduit de NOTRE référence de commande. Les deux flux partagent l'agrégateur
 * mais jamais leurs tables, leurs comptes de revenu ni leurs règles de commission :
 *   vote   : VT-…  vote_orders / payments,                 REVENUE:COMMISSION (8 %)
 *   ticket : TK-…  ticket_orders / ticket_payments,        REVENUE:COMMISSION:TICKETING (5 %)
 */
export function transactionTypeOf(reference: string): PaymentPurpose | null {
  if (/^VT-[A-Z0-9]+$/.test(reference)) return 'vote';
  if (/^TK-[A-F0-9]{32}$/.test(reference)) return 'ticket';
  return null;
}

/** Commission billetterie : fixe (5 %), aussi imposée par la contrainte SQL de ticket_orders (023). */
export const TICKET_COMMISSION_BPS = 500;

/** Règles comptables distinctes par type de transaction (le taux des votes vient des réglages, 800 par défaut). */
export const ACCOUNTING_RULES: Record<PaymentPurpose, { rateSource: string; revenueAccount: string; ledgerKind: string; label: string }> = {
  vote: { rateSource: 'platform_settings.commission_rate_bps', revenueAccount: 'REVENUE:COMMISSION', ledgerKind: 'payment', label: 'Commission sur les votes' },
  ticket: { rateSource: 'TICKET_COMMISSION_BPS (500)', revenueAccount: 'REVENUE:COMMISSION:TICKETING', ledgerKind: 'ticket_payment', label: 'Commission sur la billetterie' },
};

/** Commission arrondie au franc le plus proche, même formule que la contrainte SQL. */
export function ticketCommission(subtotalXaf: number) {
  return Math.floor((subtotalXaf * TICKET_COMMISSION_BPS + 5000) / 10000);
}
