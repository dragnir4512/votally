'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/client';
import { formatXaf } from '../lib/format';
import TicketQr from './TicketQr';

type Ticket = {
  id: string; ticketCode: string; qrPayload: string; ticketType: string; status: string;
  displayStatus: string; displayStatusLabel: string; checkedInAt: string | null;
  accessConditions: string | null; accessStartsAt: string | null; accessEndsAt: string | null;
};
type Order = {
  reference: string; status: string; buyerName: string; totalXaf: number; createdAt: string;
  confirmedAt: string | null; contestName: string; slug: string; eventLocation: string | null; needsRefund: boolean;
};

const when = (v: string) => new Date(v).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'long', timeStyle: 'short' });
const ORDER_LABEL: Record<string, string> = {
  pending: 'En attente de paiement', confirmed: 'Payé', expired: 'Expiré', cancelled: 'Annulé', refunded: 'Remboursé',
};

/** Billets numériques d'une commande : un QR code par billet, avec les informations d'accès (4.4). */
export default function DigitalTickets({ reference }: { reference: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await api<{ order: Order; tickets: Ticket[] }>(`/public/ticket-orders/${encodeURIComponent(reference)}`);
      setOrder(r.order); setTickets(r.tickets ?? []); setError('');
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Impossible de charger les billets.'); }
  }, [reference]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (order?.status !== 'pending') return;
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, [order?.status, load]);

  return (
    <main className="digital-tickets">
      <header className="digital-tickets-head">
        <span className="ticket-sheet-kicker">VOTALLY · BILLETS</span>
        <h1>{order?.contestName ?? 'Mes billets'}</h1>
        {order && <p>Commande <strong>{order.reference}</strong> · {ORDER_LABEL[order.status] ?? order.status} · {formatXaf(order.totalXaf, 'fr')}</p>}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!order && !error && <p className="muted">Chargement…</p>}
      {order?.status === 'pending' && <p className="notice">Paiement en cours de vérification. Les billets apparaîtront ici dès sa confirmation.</p>}
      {order && order.status !== 'confirmed' && order.status !== 'pending' && (
        <p className="notice">{order.needsRefund ? 'Le paiement est arrivé après la libération des places : aucun billet n’a été émis et le montant est inscrit au remboursement.' : 'Aucun billet n’a été émis pour cette commande.'}</p>
      )}
      {order?.status === 'confirmed' && (
        <>
          <a className="btn btn-primary" href={`/api/public/ticket-orders/${encodeURIComponent(order.reference)}/pdf`}>Télécharger tous les billets (PDF)</a>
          <div className="digital-ticket-list">
            {tickets.map((t, i) => (
              <article key={t.id} className={`digital-ticket is-${t.displayStatus}`}>
                <div className="digital-ticket-qr">
                  {t.displayStatus === 'paid'
                    ? <TicketQr value={t.qrPayload} label={`QR code du billet ${t.ticketCode}`} />
                    : <div className="digital-ticket-void">{t.displayStatusLabel}</div>}
                </div>
                <div className="digital-ticket-body">
                  <span className="digital-ticket-index">Billet {i + 1} / {tickets.length}</span>
                  <h2>{t.ticketType}</h2>
                  <dl>
                    <div><dt>Titulaire</dt><dd>{order.buyerName}</dd></div>
                    <div><dt>Numéro</dt><dd><strong>{t.ticketCode}</strong></dd></div>
                    <div><dt>Identifiant</dt><dd className="mono">{t.id}</dd></div>
                    <div><dt>Acheté le</dt><dd>{when(order.confirmedAt ?? order.createdAt)}</dd></div>
                    {order.eventLocation && <div><dt>Lieu</dt><dd>{order.eventLocation}</dd></div>}
                    {(t.accessStartsAt || t.accessEndsAt) && <div><dt>Validité</dt><dd>{t.accessStartsAt ? `du ${when(t.accessStartsAt)} ` : ''}{t.accessEndsAt ? `jusqu’au ${when(t.accessEndsAt)}` : ''}</dd></div>}
                    {t.accessConditions && <div><dt>Conditions</dt><dd>{t.accessConditions}</dd></div>}
                    <div><dt>Statut</dt><dd><span className={`ticket-status ${t.displayStatus === 'paid' ? 'active' : ''}`}>{t.displayStatusLabel}</span>{t.checkedInAt ? ` · entrée le ${when(t.checkedInAt)}` : ''}</dd></div>
                  </dl>
                </div>
              </article>
            ))}
          </div>
          <p className="muted small">Chaque QR code n’est accepté qu’une seule fois à l’entrée. Ne le partage pas avant ton arrivée.</p>
        </>
      )}
      {order?.slug && <p><a href={`/${encodeURIComponent(order.slug)}`}>Retour à l’événement</a></p>}
    </main>
  );
}
