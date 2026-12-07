 'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '../../../lib/client';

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
};
type PaymentState = { kind: 'vote' | 'ticket'; order: Order; tickets: Ticket[] };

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
    const r = await api<{ order: Order }>(`${base}${ref}`);
    return { kind, order: r.order, tickets: [] };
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
          if (['confirmed', 'failed', 'cancelled', 'refunded', 'expired'].includes(next.order.status) || next.order.needsRefund) {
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
  const failed = ['failed', 'cancelled', 'refunded', 'needs_refund'].includes(order?.status ?? '')
    || (payment?.kind === 'vote' && order?.status === 'expired')
    || (payment?.kind === 'ticket' && order?.status === 'expired' && order.needsRefund === true);
  const isTicket = payment?.kind === 'ticket';

  const title = confirmed
    ? 'Paiement confirmé'
    : failed
      ? (order?.status === 'needs_refund' || order?.needsRefund ? 'Remboursement à traiter' : 'Paiement non abouti')
      : leftCheckout ? 'Paiement interrompu' : 'Vérification du paiement';

  const message = confirmed
    ? (isTicket
      ? 'Ton paiement est confirmé. Tes billets sont disponibles au téléchargement.'
      : 'Ton paiement a été confirmé. Tes votes ont été enregistrés.')
    : order?.status === 'needs_refund' || order?.needsRefund
      ? 'Le paiement est arrivé après la libération du stock. Aucun billet n’a été émis ; le montant est inscrit au remboursement.'
      : failed
        ? 'Le paiement n’a pas abouti. Aucun billet ou vote supplémentaire n’a été émis.'
        : leftCheckout
          ? 'Tu as quitté la page de paiement. Tant que le paiement n’est pas confirmé, aucun vote ni billet n’est émis. Tu peux retourner à l’événement pour recommencer.'
          : 'Nous vérifions ton paiement auprès du prestataire. Cette opération peut prendre quelques instants.';

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20, background: '#f7f7f8', fontFamily: 'Arial, sans-serif' }}>
      <section style={{ background: '#fff', width: '100%', maxWidth: 500, padding: 32, borderRadius: 18, textAlign: 'center', boxShadow: '0 8px 35px rgba(0,0,0,0.07)' }}>
        <div style={{ fontSize: 38, marginBottom: 16 }}>{confirmed ? '✓' : failed ? '!' : '↻'}</div>
        <p style={{ fontWeight: 700, letterSpacing: 2, fontSize: 12 }}>VOTALLY</p>
        <h1 style={{ fontSize: 24, marginBottom: 12 }}>{title}</h1>
        <p style={{ color: '#666', lineHeight: 1.6 }}>{message}</p>

        {order && (
          <div style={{ background: '#f7f7f8', padding: 14, borderRadius: 10, marginTop: 22, fontSize: 13, textAlign: 'left' }}>
            <p><strong>Événement :</strong> {order.contestName}</p>
            <p><strong>Référence :</strong> {order.reference}</p>
            <p><strong>Statut :</strong> {order.status}</p>
            {order.totalXaf !== undefined && <p><strong>Total :</strong> {order.totalXaf.toLocaleString('fr-FR')} FCFA</p>}
          </div>
        )}

        {confirmed && isTicket && (
          <div style={{ marginTop: 22 }}>
            <a href={`/api/public/ticket-orders/${encodeURIComponent(reference ?? '')}/pdf`} className="btn btn-primary block">
              Télécharger mes billets (PDF)
            </a>
            <a href={`/paiement/billets/${encodeURIComponent(reference ?? '')}`} className="btn btn-outline block" style={{ marginTop: 10 }}>
              Afficher mes billets (QR codes)
            </a>
            {payment?.tickets.length ? (
              <ul style={{ textAlign: 'left', marginTop: 18 }}>
                {payment.tickets.map((ticket) => (
                  <li key={ticket.ticketCode}>{ticket.ticketType} — <strong>{ticket.ticketCode}</strong></li>
                ))}
              </ul>
            ) : null}
          </div>
        )}

        {!order && !error && <p style={{ color: '#888', marginTop: 20 }}>Connexion au serveur...</p>}
        {error && <p style={{ color: '#b45309', marginTop: 16 }}>Connexion au serveur VOTALLY impossible pour le moment. La page réessaie automatiquement.</p>}
        {!error && providerSlow && !confirmed && !failed && (
          <p style={{ color: '#8a5a00', marginTop: 16, lineHeight: 1.5 }}>
            Le prestataire de paiement répond lentement. Ce n’est pas un échec : la vérification continue automatiquement,
            et tes {isTicket ? 'billets seront émis' : 'votes seront comptés'} dès la confirmation, même si tu fermes cette page.
          </p>
        )}

        {!confirmed && !failed && (
          <button onClick={verifyWithProvider} disabled={checking || !reference} style={{ marginTop: 22, padding: '12px 20px', borderRadius: 8, border: '1px solid #ddd', background: checking ? '#eee' : '#fff', cursor: checking ? 'not-allowed' : 'pointer', opacity: checking ? 0.7 : 1 }}>
            {checking ? 'Vérification en cours...' : 'Vérifier maintenant'}
          </button>
        )}

        {order?.slug && (
          <p style={{ marginTop: 24 }}>
            <a href={`/${encodeURIComponent(order.slug)}`} style={{ color: '#222', fontWeight: 600, textDecoration: 'none' }}>
              Retourner à l’événement
            </a>
          </p>
        )}

        {!reference && <p style={{ color: '#b91c1c' }}>Référence de commande absente. Impossible de vérifier le paiement.</p>}
      </section>
    </main>
  );
}
