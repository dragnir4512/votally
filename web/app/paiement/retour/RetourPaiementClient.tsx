 'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '../../../lib/client';
import { Brand } from '../../../components/ui/States';
import VoteConfirmation, { type VoteConfirmationData } from '../../../components/VoteConfirmation';
import { makeT } from '../../../lib/i18n';
import './retour.css';

const STATUS_LABEL: Record<string, string> = {
  pending: 'En attente de confirmation', confirmed: 'Payé', expired: 'Expiré', failed: 'Échoué',
  cancelled: 'Annulé', refunded: 'Remboursé', needs_refund: 'Remboursement à traiter',
};

type Ticket = { ticketCode: string; qrPayload: string; status: string; ticketType: string };
type Order = {
  reference: string;
  status: string;
  contestName: string;
  slug: string;
  confirmedAt?: string | null;
  totalXaf?: number;
  buyerName?: string;
  needsRefund?: boolean;
  /** Billetterie : événement annulé par l'organisateur (041). */
  eventCancelledAt?: string | null;
  /** Couleur principale de l'événement (écran « Vote enregistré » à ses couleurs). */
  accentColor?: string | null;
};
type PaymentState = { kind: 'vote' | 'ticket'; order: Order; tickets: Ticket[]; confirmation?: VoteConfirmationData | null };

// Vote payé mais votes pas encore visibles dans le comptage : on relit encore un moment (au plus ~1 min).
const MAX_COUNTING_POLLS = 20;
const tt = makeT('fr');

export default function RetourPaiementClient() {
  const params = useSearchParams();
  const reference = params.get('order') ?? params.get('reference');
  // Retour depuis le bouton « annuler » de la page de paiement par carte Mercy Pay.
  const leftCheckout = params.get('annule') === '1';

  const [payment, setPayment] = useState<PaymentState | null>(null);
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [providerSlow, setProviderSlow] = useState(false);
  const busy = useRef(false);
  const lastProviderCheck = useRef(0);
  const countingPolls = useRef(0);

  // Le type de commande se lit dans la référence (VT- vote, TK- billet) : pas d'essai « à l'aveugle » d'une route
  // puis de l'autre, qui transformait une simple lenteur du prestataire en erreur affichée.
  const kind: 'vote' | 'ticket' = reference?.toUpperCase().startsWith('TK-') ? 'ticket' : 'vote';
  const base = kind === 'ticket' ? '/public/ticket-orders/' : '/public/orders/';

  /** Statut enregistré chez VOTALLY (lecture en base, rapide). */
  const readStatus = async (): Promise<PaymentState> => {
    const ref = encodeURIComponent(reference ?? '');
    if (kind === 'ticket') {
      const r = await api<{ order: Order; tickets: Ticket[] }>(`${base}${ref}`);
      return { kind, order: r.order, tickets: r.tickets ?? [] };
    }
    const r = await api<{ order: Order; confirmation?: VoteConfirmationData | null }>(`${base}${ref}`);
    return { kind, order: r.order, tickets: [], confirmation: r.confirmation ?? null };
  };
  /** Vérification auprès du prestataire : peut être lente ; un échec n'est pas une erreur du paiement. */
  const askProvider = async (): Promise<string | undefined> => {
    try {
      const r = await api<{ verification?: { outcome?: string } }>(`${base}${encodeURIComponent(reference ?? '')}/verify`, { method: 'POST' });
      setProviderSlow(false);
      return r.verification?.outcome;
    } catch {
      setProviderSlow(true);
      return undefined;
    }
  };
  /** Billet : un refus du prestataire n'apparaît pas toujours tout de suite dans le statut de la commande. */
  const withOutcome = (st: PaymentState, outcome?: string): PaymentState =>
    st.kind === 'ticket' && st.order.status === 'pending' && (outcome === 'failed' || outcome === 'expired')
      ? { ...st, order: { ...st.order, status: 'failed' } } : st;

  useEffect(() => {
    if (!reference) return;
    let active = true;
    let timer: ReturnType<typeof setInterval>;

    const checkPayment = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        let next = await readStatus();
        // Tant que la commande est en attente, on demande aussi au prestataire (au plus toutes les 15 s).
        // En parallèle, le serveur revérifie seul les paiements en attente chaque minute.
        if (next.order.status === 'pending' && Date.now() - lastProviderCheck.current >= 15_000) {
          lastProviderCheck.current = Date.now();
          const outcome = await askProvider();          // d'abord le prestataire, puis le statut mis à jour
          next = withOutcome(await readStatus(), outcome);
        }
        if (active) {
          setPayment(next);
          setError(false);
          // Un vote confirmé n'est « terminé » qu'une fois ses votes comptés (écran « Vote enregistré »).
          const voteCounting = next.kind === 'vote' && next.order.status === 'confirmed' && !next.confirmation?.counted
            && ++countingPolls.current < MAX_COUNTING_POLLS;
          if ((['confirmed', 'failed', 'cancelled', 'refunded', 'expired'].includes(next.order.status) && !voteCounting) || next.order.needsRefund) {
            clearInterval(timer);
          }
        }
      } catch {
        if (active) setError(true);
      } finally {
        busy.current = false;
      }
    };

    void checkPayment();
    timer = setInterval(() => { void checkPayment(); }, 3000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reference]);

  const verifyWithProvider = async () => {
    if (!reference || checking) return;
    setChecking(true);
    setError(false);
    try {
      lastProviderCheck.current = Date.now();
      const outcome = await askProvider();
      setPayment(withOutcome(await readStatus(), outcome));
    } catch (e) {
      console.error('[VOTALLY] Lecture du statut impossible :', e);
      setError(true);
    } finally {
      setChecking(false);
    }
  };

  const order = payment?.order;
  const confirmed = order?.status === 'confirmed';
  // Une commande expirée n'a pas été payée à temps : c'est un échec, pour un vote comme pour un billet.
  const failed = ['failed', 'cancelled', 'refunded', 'needs_refund', 'expired'].includes(order?.status ?? '') || order?.needsRefund === true;
  const isTicket = payment?.kind === 'ticket';
  const voteDone = confirmed && !isTicket && payment?.confirmation?.counted ? payment.confirmation : null;
  const voteCounting = confirmed && !isTicket && !voteDone;

  const title = confirmed
    ? 'Paiement confirmé'
    : failed
      ? (isTicket && order?.eventCancelledAt ? 'Événement annulé' : order?.status === 'needs_refund' || order?.needsRefund ? 'Remboursement à traiter' : 'Paiement non abouti')
      : leftCheckout ? 'Paiement interrompu' : 'Vérification du paiement';

  const message = confirmed
    ? (isTicket
      ? 'Ton paiement est confirmé. Tes billets sont disponibles au téléchargement.'
      : (voteCounting ? 'Ton paiement est confirmé. Nous comptabilisons tes votes, cela ne prend que quelques secondes.' : 'Ton paiement a été confirmé. Tes votes ont été enregistrés.'))
    : isTicket && order?.eventCancelledAt && (order.needsRefund || order.status === 'refunded')
      ? (order.status === 'refunded' ? 'L’événement a été annulé et ta commande a été remboursée.' : 'L’événement a été annulé. Ta commande va être remboursée sur le numéro Mobile Money utilisé pour le paiement.')
    : order?.status === 'needs_refund' || order?.needsRefund
      ? 'Le paiement est arrivé après la libération du stock. Aucun billet n’a été émis ; le montant est inscrit au remboursement.'
      : failed
        ? 'Le paiement n’a pas abouti. Aucun billet ou vote supplémentaire n’a été émis.'
        : leftCheckout
          ? 'Tu as quitté la page de paiement. Tant que le paiement n’est pas confirmé, aucun vote ni billet n’est émis. Tu peux retourner à l’événement pour recommencer.'
          : 'Nous vérifions ton paiement auprès du prestataire. Cette opération peut prendre quelques instants.';

  const state = confirmed ? 'ok' : failed ? 'ko' : leftCheckout ? 'left' : 'wait';
  const statusLabel = order ? (STATUS_LABEL[order.needsRefund ? 'needs_refund' : order.status] ?? order.status) : null;

  return (
    <div className="pr-page">
      <header className="pr-top"><Link href="/" aria-label="Accueil VOTALLY"><Brand /></Link></header>
      <main className="pr-main">
        {voteDone && order ? (
          <section className="pr-card is-ok">
            <VoteConfirmation data={voteDone} lang="fr" reference={order.reference}
              rankingHref={order.slug ? `/${encodeURIComponent(order.slug)}/classement` : null}
              accent={order.accentColor}
              shareUrl={order.slug && typeof window !== 'undefined'
                ? `${window.location.origin}/${encodeURIComponent(order.slug)}${voteDone.items.length === 1 && voteDone.items[0]!.number != null ? `/c/${voteDone.items[0]!.number}` : ''}` : undefined}
              shareText={tt.t('shareText', { name: voteDone.items.map((i) => i.name).join(', '), contest: order.contestName })} t={tt.t}
              extra={order.slug ? <a href={`/${encodeURIComponent(order.slug)}`} className="pr-link">Retourner à l’événement</a> : null} />
          </section>
        ) : (
        <section className={`pr-card is-${state}`} aria-live="polite">
          <div className="pr-icon" aria-hidden="true">
            {state === 'ok' ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" /></svg>
              : state === 'ko' || state === 'left' ? <svg viewBox="0 0 24 24"><path d="M12 7v6M12 16.5v.5" /></svg>
                : <span className="pr-spin" />}
          </div>
          <p className="pr-kicker">{isTicket ? 'Billetterie' : 'Vote'} · paiement</p>
          <h1>{title}</h1>
          <p className="pr-msg">{message}</p>

          {!error && providerSlow && state === 'wait' && (
            <p className="pr-note">Le prestataire de paiement répond lentement. Ce n’est pas un échec : la vérification continue automatiquement,
              et tes {isTicket ? 'billets seront émis' : 'votes seront comptés'} dès la confirmation, même si tu fermes cette page.</p>
          )}
          {error && <p className="pr-note is-error">Connexion au serveur VOTALLY impossible pour le moment. La page réessaie automatiquement.</p>}
          {!order && !error && reference && <p className="pr-muted">Recherche de ta commande…</p>}
          {!reference && <p className="pr-note is-error">Référence de commande absente : impossible de retrouver le paiement.</p>}

          {order && (
            <dl className="pr-details">
              <div><dt>Événement</dt><dd>{order.contestName}</dd></div>
              <div><dt>Référence</dt><dd className="pr-mono">{order.reference}</dd></div>
              {order.totalXaf !== undefined && <div><dt>Montant</dt><dd>{order.totalXaf.toLocaleString('fr-FR')} FCFA</dd></div>}
              <div><dt>Statut</dt><dd><span className={`pr-badge is-${state}`}>{statusLabel}</span></dd></div>
            </dl>
          )}

          <div className="pr-actions">
            {confirmed && isTicket && (
              <>
                <a href={`/paiement/billets/${encodeURIComponent(reference ?? '')}`} className="btn btn-primary block">Afficher mes billets</a>
                <a href={`/api/public/ticket-orders/${encodeURIComponent(reference ?? '')}/pdf`} className="btn btn-outline block">Télécharger le PDF</a>
              </>
            )}
            {!confirmed && !failed && reference && (
              <button type="button" className="btn btn-outline block" onClick={verifyWithProvider} disabled={checking}>
                {checking ? 'Vérification en cours…' : 'Vérifier maintenant'}
              </button>
            )}
            {order?.slug && <a href={`/${encodeURIComponent(order.slug)}`} className={confirmed && !isTicket ? 'btn btn-primary block' : 'pr-link'}>Retourner à l’événement</a>}
          </div>
          {state !== 'ok' && order && <p className="pr-foot">Un souci ? Garde la référence <strong>{order.reference}</strong> : elle permet de retrouver ton paiement. <Link href="/legal/conditions#remboursements">Remboursements et litiges</Link></p>}
        </section>
        )}
      </main>
    </div>
  );
}
