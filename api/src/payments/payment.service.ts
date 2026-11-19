import type { PaymentProvider } from '../providers.js';

export type ProviderPaymentInput = Parameters<PaymentProvider['initiate']>[0];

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

export async function verifyProviderPayment(
  provider: PaymentProvider,
  providerReference: string,
  expectedAmountXaf: number,
) {
  const result = await provider.verify(providerReference);
  if (result.status === 'succeeded') {
    if (!Number.isSafeInteger(result.amountXaf) || result.amountXaf !== expectedAmountXaf) {
      throw new Error(
        `Montant absent ou incohérent : ${result.amountXaf ?? 'non fourni'} reçu, ${expectedAmountXaf} attendu.`,
      );
    }
  }
  return result;
}
