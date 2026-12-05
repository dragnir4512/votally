import { q } from '../db.js';
import { getPaymentProvider } from '../providers.js';
import { reconcileProviderPayment } from '../routes/webhooks.js';

/**
 * Rapprochement des transactions (phase 5) : un webhook peut se perdre ou arriver avant que notre
 * base soit prête. Toutes les quelques minutes, on interroge l'agrégateur pour chaque paiement encore
 * « en attente » et récent, puis la même fonction que les webhooks applique le résultat (confirmation
 * atomique, échec, expiration). Rien n'est décidé sans vérification serveur à serveur.
 *
 * Les anciens agrégateurs (Notch Pay) et le simulateur sont exclus : leurs lignes ne sont jamais touchées.
 */
export async function reconcilePendingPayments(o: { olderThanSeconds?: number; maxAgeHours?: number; limit?: number; provider?: string } = {}) {
  const provider = getPaymentProvider(o.provider ?? 'mercypay');
  if (!provider) return { checked: 0, results: [] };
  const rows = (await q(
    `SELECT 'vote' AS type, provider_reference FROM payments
      WHERE provider = $1 AND status = 'pending' AND provider_reference IS NOT NULL
        AND initiated_at < now() - make_interval(secs => $2) AND initiated_at > now() - make_interval(hours => $3)
     UNION ALL
     SELECT 'ticket', provider_reference FROM ticket_payments
      WHERE provider = $1 AND status = 'pending' AND provider_reference IS NOT NULL
        AND initiated_at < now() - make_interval(secs => $2) AND initiated_at > now() - make_interval(hours => $3)
     LIMIT $4`,
    [provider.name, o.olderThanSeconds ?? 120, o.maxAgeHours ?? 48, o.limit ?? 100],
  )).rows as Array<{ type: string; provider_reference: string }>;

  const results: Array<{ type: string; providerReference: string; outcome?: string; error?: string }> = [];
  for (const row of rows) {
    try {
      const r = await reconcileProviderPayment(provider, row.provider_reference);
      results.push({ type: row.type, providerReference: row.provider_reference, outcome: String(r.outcome) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[rapprochement]', provider.name, row.type, row.provider_reference, message);
      results.push({ type: row.type, providerReference: row.provider_reference, error: message });
    }
  }
  if (rows.length) console.info('[rapprochement]', provider.name, `${rows.length} paiement(s) vérifié(s)`);
  return { checked: rows.length, results };
}
