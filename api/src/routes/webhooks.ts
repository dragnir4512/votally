
import { Router } from 'express';
import { ah, HttpError } from '../http.js';
import { q, withTx } from '../db.js';
import { getPaymentProvider, LEGACY_PAYMENT_PROVIDERS, type PaymentProvider } from '../providers.js';
import { transactionTypeOf, verifyProviderPayment } from '../payments/payment.service.js';
import { reconcilePayout } from '../payouts.js';

export const webhooksRouter = Router();

/**
 * Vérifie un paiement directement auprès de son agrégateur
 * et confirme les votes si le paiement est réellement réussi.
 *
 * Cette fonction est partagée entre les webhooks et la vérification manuelle.
 */
export async function reconcileProviderPayment(
  provider: PaymentProvider,
  providerReference: string,
  hint: { merchantReference?: string } = {},
) {
  await attachUnreferencedPayment(provider, providerReference, hint.merchantReference);

  const votePayment = (await q(
    `SELECT p.id, p.amount_xaf, p.status, o.reference FROM payments p JOIN vote_orders o ON o.id = p.order_id
      WHERE p.provider = $1 AND p.provider_reference = $2`,
    [provider.name, providerReference],
  )).rows[0];

  // Flux historique des votes : il reste inchangé dans ses règles SQL et son ledger.
  if (votePayment) {
    const verification = await verifyProviderPayment(provider, providerReference, Number(votePayment.amount_xaf), votePayment.reference);
    logReconciliation(provider, 'vote', votePayment.reference, verification.status);
    if (verification.status === 'succeeded') {
      const result = await withTx(null, (cx) =>
        cx.query('SELECT confirm_payment_and_votes($1, $2) AS r', [votePayment.id, providerReference]),
      );
      return { received: true, outcome: result.rows[0].r.status, paymentStatus: 'succeeded' as const };
    }
    if (verification.status === 'failed' || verification.status === 'expired') {
      await q('SELECT fail_payment($1, $2, $3)', [
        votePayment.id, failureText(verification), verification.status === 'expired',
      ]);
    }
    return { received: true, outcome: verification.status, paymentStatus: verification.status };
  }

  // Même fournisseur et même webhook pour la billetterie ; comptabilité et commandes isolées.
  const ticketPayment = (await q(
    `SELECT p.id, p.amount_xaf, p.status, o.reference FROM ticket_payments p JOIN ticket_orders o ON o.id = p.order_id
      WHERE p.provider = $1 AND p.provider_reference = $2`,
    [provider.name, providerReference],
  )).rows[0];
  if (!ticketPayment) throw new Error('Paiement inconnu pour cette référence.');

  const verification = await verifyProviderPayment(provider, providerReference, Number(ticketPayment.amount_xaf), ticketPayment.reference);
  logReconciliation(provider, 'ticket', ticketPayment.reference, verification.status);
  if (verification.status === 'succeeded') {
    const result = await withTx(null, (cx) =>
      cx.query('SELECT confirm_ticket_payment($1, $2) AS r', [ticketPayment.id, providerReference]),
    );
    return { received: true, outcome: result.rows[0].r.status, paymentStatus: 'succeeded' as const };
  }
  if (verification.status === 'failed' || verification.status === 'expired') {
    await q(
      `UPDATE ticket_payments SET status = $2, failure_reason = $3, completed_at = now()
        WHERE id = $1 AND status IN ('initiated','pending')`,
      [ticketPayment.id, verification.status, failureText(verification)],
    );
  }
  return { received: true, outcome: verification.status, paymentStatus: verification.status };
}

function failureText(v: { status: string; failureReason?: string }) {
  return `Agrégateur : ${v.failureReason ?? v.status}`.slice(0, 300);
}

function logReconciliation(provider: PaymentProvider, type: 'vote' | 'ticket', reference: string, status: string) {
  console.info('[paiement] rapprochement', provider.name, type, reference, status);
}

/**
 * Rattachement d'un paiement dont la création a eu une issue incertaine (délai dépassé, coupure) :
 * notre ligne existe sans référence agrégateur. On la rattache par NOTRE référence de commande, puis
 * la vérification serveur à serveur décide. Jamais de rattachement d'une ligne déjà référencée.
 */
async function attachUnreferencedPayment(provider: PaymentProvider, providerReference: string, merchantReference?: string) {
  if (!merchantReference) return;
  const type = transactionTypeOf(merchantReference);
  if (!type) return;
  const table = type === 'vote' ? 'payments' : 'ticket_payments';
  const orders = type === 'vote' ? 'vote_orders' : 'ticket_orders';
  const attached = await q(
    `UPDATE ${table} p SET provider_reference = $2
       FROM ${orders} o
      WHERE o.id = p.order_id AND o.reference = $3 AND p.provider = $1
        AND p.provider_reference IS NULL AND p.status IN ('initiated','expired')
        AND NOT EXISTS (SELECT 1 FROM ${table} x WHERE x.provider = $1 AND x.provider_reference = $2)
      RETURNING p.id`,
    [provider.name, providerReference, merchantReference],
  );
  if (attached.rowCount) console.warn('[paiement] paiement à issue incertaine rattaché', provider.name, merchantReference);
}

/**
 * Traite un événement d'agrégateur.
 * Anti-rejeu -> vérification serveur à serveur -> confirmation atomique.
 */

export async function handleProviderEvent(
  provider: PaymentProvider,
  eventId: string,
  providerReference: string,
  payload: unknown,
  merchantReference?: string,
) {
  // Enregistrer l'événement sans créer de doublon.
  await q(
    `INSERT INTO webhook_events (provider, event_id, signature_valid, payload)
     VALUES ($1, $2, true, $3)
     ON CONFLICT (provider, event_id) DO NOTHING`,
    [provider.name, eventId, payload],
  );

  // Réserver atomiquement le traitement de cet événement.
  // Un verrou abandonné peut être récupéré après 2 minutes.
  const claim = await q(
    `UPDATE webhook_events
     SET processing_started_at = now(),
         processing_error = NULL
     WHERE provider = $1
       AND event_id = $2
       AND processed_at IS NULL
       AND (
         processing_started_at IS NULL
         OR processing_started_at < now() - interval '2 minutes'
       )
     RETURNING id`,
    [provider.name, eventId],
  );

  const eventRowId = claim.rows[0]?.id;

  // Un autre traitement possède déjà le verrou,
  // ou l'événement a déjà été traité.
  if (!eventRowId) {
    const existing = (
      await q(
        `SELECT processed_at
         FROM webhook_events
         WHERE provider = $1 AND event_id = $2`,
        [provider.name, eventId],
      )
    ).rows[0];

    if (!existing) {
      throw new Error('Événement webhook introuvable.');
    }

    return { received: true, duplicate: true as const };
  }

  try {
    const result = await reconcileProviderPayment(provider, providerReference, { merchantReference });

    await q(
      `UPDATE webhook_events
       SET processed_at = now(),
           processing_started_at = NULL,
           processing_error = NULL
       WHERE id = $1`,
      [eventRowId],
    );

    return result;
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : String(error);

    await q(
      `UPDATE webhook_events
       SET processing_started_at = NULL,
           processing_error = $2
       WHERE id = $1`,
      [eventRowId, message.slice(0, 500)],
    );

    throw error;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Événement de retrait. Le contenu du webhook ne décide jamais : il désigne le retrait, dont l'état est
 * relu chez l'agrégateur (GET /payouts/{id}) avant toute écriture. Rejouer l'événement ne change rien.
 */
export async function handlePayoutEvent(provider: PaymentProvider, eventId: string, payoutReference: string, payload: unknown, merchantPayoutId?: string) {
  await q(`INSERT INTO webhook_events (provider, event_id, signature_valid, payload) VALUES ($1, $2, true, $3)
           ON CONFLICT (provider, event_id) DO NOTHING`, [provider.name, eventId, payload]);
  const claim = await q(
    `UPDATE webhook_events SET processing_started_at = now(), processing_error = NULL
      WHERE provider = $1 AND event_id = $2 AND processed_at IS NULL
        AND (processing_started_at IS NULL OR processing_started_at < now() - interval '2 minutes')
      RETURNING id`, [provider.name, eventId]);
  const rowId = claim.rows[0]?.id;
  if (!rowId) return { received: true, duplicate: true as const };

  try {
    // Rattachement : par la référence de l'agrégateur, sinon par notre identifiant (création à l'issue incertaine).
    let payout = (await q(`SELECT id FROM payouts WHERE provider = $1 AND provider_reference = $2`, [provider.name, payoutReference])).rows[0];
    if (!payout && merchantPayoutId && UUID_RE.test(merchantPayoutId)) {
      payout = (await q(`SELECT id FROM payouts WHERE id = $1 AND provider = $2 AND provider_reference IS NULL`, [merchantPayoutId, provider.name])).rows[0];
    }
    let result: Record<string, unknown>;
    if (!payout) {
      // Retrait inconnu de VOTALLY (ex. créé depuis le tableau de bord Mercy Pay) : journalisé, sans effet.
      console.warn('[webhook] retrait inconnu de VOTALLY, ignoré', provider.name, payoutReference);
      result = { received: true, ignored: true, reason: 'unknown_payout' };
    } else {
      // Rattache la référence si elle manquait, puis relit l'état chez l'agrégateur.
      await q(`UPDATE payouts SET provider_reference = $2 WHERE id = $1 AND provider_reference IS NULL`, [payout.id, payoutReference]);
      result = { received: true, payoutStatus: await reconcilePayout(payout.id, provider) };
    }
    await q(`UPDATE webhook_events SET processed_at = now(), processing_started_at = NULL, processing_error = NULL WHERE id = $1`, [rowId]);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await q(`UPDATE webhook_events SET processing_started_at = NULL, processing_error = $2 WHERE id = $1`, [rowId, message.slice(0, 500)]);
    throw error;
  }
}

/** Webhook d'agrégateur. Corps brut pour vérifier la signature. */
webhooksRouter.post(
  '/payments/:provider',
  ah(async (req, res) => {
    const name = req.params.provider as string;
    // Ancien agrégateur (Notch Pay) : rien n'est modifié, l'historique reste tel quel.
    if (LEGACY_PAYMENT_PROVIDERS.has(name)) {
      console.warn('[webhook] notification d’un ancien agrégateur ignorée', name);
      throw new HttpError(410, 'Cet agrégateur n’est plus utilisé par VOTALLY', 'provider_retired');
    }
    const provider = getPaymentProvider(name);
    if (!provider) throw new HttpError(404, 'Agrégateur inconnu', 'not_found');

    const raw: Buffer = req.body;
    if (!Buffer.isBuffer(raw) || !provider.verifyWebhookSignature(raw, req.header(provider.webhookSignatureHeader) ?? undefined)) {
      console.warn('[webhook] signature refusée', provider.name, req.ip);
      throw new HttpError(401, 'Signature invalide', 'bad_signature');
    }

    let payload: any;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new HttpError(400, 'JSON invalide', 'bad_json');
    }

    let event;
    try {
      event = provider.parseWebhook(payload);
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : 'Webhook invalide', 'bad_webhook');
    }

    // Retrait (payout.paid / payout.failed / payout.canceled) : anti-rejeu, puis relecture chez l'agrégateur.
    if (event.payoutReference) {
      return res.json(await handlePayoutEvent(provider, event.eventId, event.payoutReference, payload, event.merchantPayoutId));
    }

    // Événement authentique sans effet (type non suivi) : journalisé, puis ignoré.
    if (!event.providerReference) {
      await q(
        `INSERT INTO webhook_events (provider, event_id, signature_valid, payload, processed_at)
         VALUES ($1, $2, true, $3, now()) ON CONFLICT (provider, event_id) DO NOTHING`,
        [provider.name, event.eventId, payload],
      );
      return res.json({ received: true, ignored: true, type: event.type ?? null });
    }

    res.json(await handleProviderEvent(provider, event.eventId, event.providerReference, payload, event.merchantReference));
  }),
);
