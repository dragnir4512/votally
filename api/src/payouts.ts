import { q, withTx } from './db.js';
import { defaultPayoutProvider, getPaymentProvider, PaymentProviderError, payoutProviderName, type PaymentProvider, type PayoutResult } from './providers.js';

/**
 * Retraits des créateurs vers Mobile Money.
 *
 * - L'identifiant du retrait VOTALLY est la clé d'idempotence chez l'agrégateur : un nouvel envoi
 *   (après une coupure réseau) ne crée jamais un second retrait.
 * - L'écriture comptable n'est passée qu'au succès confirmé (complete_payout) ; tant que le retrait est
 *   demandé ou en cours, son montant est réservé et n'entre plus dans le solde retirable.
 * - Un refus définitif (ex. solde Mercy Pay insuffisant) passe le retrait en échec sans écriture :
 *   l'organisateur retrouve son solde.
 * - Une issue incertaine (réseau, délai, 5xx) ne conclut rien : le retrait reste « demandé » et la tâche
 *   settlePayouts() vérifie chez l'agrégateur avant tout renvoi.
 */
export async function dispatchPayout(payoutId: string): Promise<string> {
  const row = (await q(
    `SELECT p.id, p.status, p.amount_xaf, p.net_xaf, p.method, p.provider, p.provider_reference, COALESCE(p.payout_phone, k.payout_phone) AS payout_phone,
            COALESCE(p.payout_account_name, k.payout_account_name) AS payout_account_name
       FROM payouts p JOIN creator_kyc k ON k.id = p.kyc_id WHERE p.id = $1`, [payoutId])).rows[0];
  if (!row || row.status !== 'requested' || row.provider_reference) return row?.status ?? 'unknown';
  const provider = defaultPayoutProvider();
  if (row.provider && row.provider !== provider.name) return row.status;    // créé chez un autre agrégateur : jamais renvoyé ailleurs

  await q(`UPDATE payouts SET dispatch_attempts = dispatch_attempts + 1, last_dispatch_at = now(), provider = $2 WHERE id = $1`, [row.id, provider.name]);
  let r: PayoutResult;
  try {
    r = await provider.disburse({ reference: row.id, amountXaf: row.amount_xaf, netXaf: row.net_xaf, method: row.method,
      phone: row.payout_phone, name: row.payout_account_name });
  } catch (e) {
    if (e instanceof PaymentProviderError && !e.ambiguous) {
      // Erreur de notre côté (données invalides) : rien n'est parti chez l'agrégateur.
      return applyPayoutResult(row.id, provider.name, { status: 'failed', reason: e.message });
    }
    console.error('[retrait] issue incertaine, vérification avant tout renvoi', row.id, (e as Error).message);
    return 'requested';
  }
  return applyPayoutResult(row.id, provider.name, r);
}

/** Enregistre l'issue lue chez l'agrégateur. Idempotent : rejouer le même résultat ne change rien. */
export async function applyPayoutResult(id: string, providerName: string, r: PayoutResult): Promise<string> {
  // Traçabilité : statut brut, précision, code d'échec, montants réellement appliqués, date de vérification.
  await q(
    `UPDATE payouts SET provider = $2,
            provider_reference = COALESCE(provider_reference, $3),
            provider_status = COALESCE($4, provider_status),
            provider_status_detail = $5,
            provider_failure_code = COALESCE($6, provider_failure_code),
            provider_fee_xaf = COALESCE(provider_fee_xaf, $7), provider_net_xaf = COALESCE(provider_net_xaf, $8),
            provider_checked_at = now()
      WHERE id = $1`,
    [id, providerName, r.providerReference ?? null, r.providerStatus ?? null, r.statusDetail ?? null, r.failureCode ?? null,
      r.providerFeeXaf ?? null, r.providerNetXaf ?? null]);

  if (r.status === 'succeeded') {
    await withTx(null, (c) => c.query('SELECT complete_payout($1, $2, $3)', [id, providerName, r.providerReference ?? id]));
    return 'succeeded';
  }
  if (r.status === 'failed') {
    const done = await q(`UPDATE payouts SET status = 'failed', failure_reason = $2, completed_at = now() WHERE id = $1 AND status IN ('requested','processing')`,
      [id, (r.reason ?? 'Refusé par l\'agrégateur').slice(0, 300)]);
    if (!done.rowCount) {
      const cur = (await q('SELECT status FROM payouts WHERE id = $1', [id])).rows[0]?.status;
      // Échec annoncé pour un retrait déjà comptabilisé comme réussi : jamais d'écriture automatique, revue humaine.
      if (cur === 'succeeded') console.error('[retrait] ALERTE : échec signalé après succès, revue manuelle requise', id);
      return cur ?? 'unknown';
    }
    return 'failed';
  }
  await q(`UPDATE payouts SET status = 'processing' WHERE id = $1 AND status = 'requested'`, [id]);
  return (await q('SELECT status FROM payouts WHERE id = $1', [id])).rows[0]?.status ?? 'processing';
}

/** Relit un retrait chez son agrégateur (serveur à serveur) et applique l'issue. */
export async function reconcilePayout(id: string, provider?: PaymentProvider): Promise<string> {
  const p = (await q(`SELECT id, status, amount_xaf, provider, provider_reference, requested_at FROM payouts WHERE id = $1`, [id])).rows[0];
  if (!p) return 'unknown';
  if (!['requested', 'processing'].includes(p.status)) return p.status;
  const prov = provider ?? (p.provider ? getPaymentProvider(p.provider) : undefined) ?? defaultPayoutProvider();
  const v = await prov.verifyPayout(p.id, { providerReference: p.provider_reference, requestedAt: p.requested_at, amountXaf: p.amount_xaf });
  if (v.status === 'unknown') {
    // Jamais parti chez l'agrégateur : on l'envoie (même clé d'idempotence, jamais de doublon).
    return p.status === 'requested' ? dispatchPayout(p.id) : p.status;
  }
  return applyPayoutResult(p.id, prov.name, v);
}

/** Tâche de fond : règle les retraits restés en cours ou incertains. Idempotent. */
export async function settlePayouts(olderThanSeconds = 30): Promise<{ checked: number; settled: number }> {
  const name = payoutProviderName();
  if (!name) return { checked: 0, settled: 0 };                  // aucun agrégateur de décaissement configuré
  const provider = defaultPayoutProvider();
  const rows = (await q(
    `SELECT id, status FROM payouts
      WHERE status IN ('requested','processing') AND (provider IS NULL OR provider = $2)
        AND COALESCE(provider_checked_at, last_dispatch_at, requested_at) < now() - make_interval(secs => $1::int)
      ORDER BY requested_at LIMIT 50`,
    [olderThanSeconds, provider.name])).rows;
  let settled = 0;
  for (const p of rows) {
    try {
      const before = p.status;
      const after = await reconcilePayout(p.id, provider);
      if (after !== before) settled++;
      else await q('UPDATE payouts SET provider_checked_at = now() WHERE id = $1', [p.id]);
    } catch (e) { console.error('[retrait] règlement impossible', p.id, (e as Error).message); }
  }
  return { checked: rows.length, settled };
}
