'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';
import { formatXaf } from '../lib/format';
import { ticketFontsHref, type TicketEventInfo, type TicketLook } from '../lib/ticket-look';
import TicketArt from './ticket/TicketArt';

type Ticket = {
  id: string; ticketCode: string; qrPayload: string; ticketType: string; status: string;
  displayStatus: string; displayStatusLabel: string; checkedInAt: string | null;
  accessConditions: string | null; accessStartsAt: string | null; accessEndsAt: string | null;
};
type Order = {
  reference: string; status: string; buyerName: string; totalXaf: number; createdAt: string;
  confirmedAt: string | null; contestName: string; slug: string; eventLocation: string | null; needsRefund: boolean;
  /** Événement annulé par l'organisateur (041). */
  eventCancelledAt?: string | null;
};
type Receipt = { order: Order; tickets: Ticket[]; look: TicketLook | null; event: TicketEventInfo | null };

const when = (v: string) => new Date(v).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'long', timeStyle: 'short' });

/** Apparence de secours si l'API n'en renvoie pas (ancienne version) : billet VOTALLY neutre. */
const NEUTRAL: TicketLook = {
  thematiqueId: 'votally', universe: 'evenement', layout: 'classique', mode: 'light',
  colors: { primary: '#17171B', accent: '#D71920', background: '#FFFFFF', surface: '#F7F7F5', text: '#17171B', onPrimary: '#FFFFFF' },
  headingFont: 'system', bodyFont: 'system', serif: false, upper: false, italic: false,
  logoKey: null, backgroundImageKey: null, artImageKey: null, customText: null,
};

/** Billets numériques d'une commande, aux couleurs de l'événement, avec l'état du paiement. */
export default function DigitalTickets({ reference }: { reference: string }) {
  const [data, setData] = useState<Receipt | null>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState('');
  const ticks = useRef(0);
  const path = `/public/ticket-orders/${encodeURIComponent(reference)}`;

  const load = useCallback(async () => {
    try {
      const r = await api<Receipt>(path);
      setData({ ...r, tickets: r.tickets ?? [] }); setError('');
    } catch (e) { setError(e instanceof ApiError ? (e.status === 404 ? 'Aucune commande ne correspond à cette référence.' : e.message) : 'Impossible de charger les billets.'); }
  }, [path]);

  const verify = useCallback(async (manual: boolean) => {
    if (manual) { setChecking(true); setCheckMsg(''); }
    try {
      await api(`${path}/verify`, { method: 'POST' });
      await load();
      if (manual) setCheckMsg('Vérification effectuée auprès du prestataire de paiement.');
    } catch (e) {
      if (manual) setCheckMsg(e instanceof ApiError ? e.message : 'Vérification impossible pour le moment. Réessaie dans un instant.');
    } finally { if (manual) setChecking(false); }
  }, [load, path]);

  useEffect(() => { load(); }, [load]);
  const status = data?.order.status;
  // Paiement en attente : actualisation régulière, et vérification auprès du prestataire toutes les 20 s.
  useEffect(() => {
    if (status !== 'pending') return;
    const t = window.setInterval(() => { if (ticks.current++ % 5 === 4) verify(false); else load(); }, 4000);
    return () => window.clearInterval(t);
  }, [status, load, verify]);

  const order = data?.order;
  const tickets = data?.tickets ?? [];
  const look = data?.look ?? NEUTRAL;
  const event: TicketEventInfo | null = data?.event ?? (order ? { date: null, startTime: null, doorsTime: null, venue: order.eventLocation, city: null, practicalInfo: null, instructions: null } : null);
  const fontHref = data?.look ? ticketFontsHref(data.look) : null;
  const pdfHref = order ? `/api/public/ticket-orders/${encodeURIComponent(order.reference)}/pdf` : '#';

  return (
    <main className="digital-tickets tkp">
      {fontHref && <link rel="stylesheet" href={fontHref} />}
      <header className="digital-tickets-head">
        <span className="ticket-sheet-kicker">VOTALLY · BILLETS</span>
        <h1>{order?.contestName ?? 'Mes billets'}</h1>
        {order && <p>Commande <strong>{order.reference}</strong> · {formatXaf(order.totalXaf, 'fr')}</p>}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!order && !error && <p className="muted">Chargement…</p>}

      {order?.status === 'pending' && (
        <section className="tkp-state is-pending" role="status">
          <span className="tkp-spinner" aria-hidden="true" />
          <div>
            <h2>Paiement en attente de confirmation</h2>
            <p>Valide le paiement sur ton téléphone ou sur la page de paiement. Tes billets apparaîtront ici dès la confirmation ; aucun billet n’est émis avant.</p>
            <button type="button" className="btn btn-primary" disabled={checking} onClick={() => verify(true)}>{checking ? 'Vérification…' : 'Vérifier le paiement'}</button>
            {checkMsg && <p className="muted small">{checkMsg}</p>}
          </div>
        </section>
      )}
      {order && ['expired', 'cancelled', 'refunded'].includes(order.status) && (
        <section className="tkp-state is-failed" role="alert">
          <div>
            <h2>{order.status === 'refunded' ? 'Commande remboursée' : order.status === 'cancelled' ? 'Paiement annulé ou refusé' : 'Paiement non abouti'}</h2>
            <p>{order.status === 'refunded' && order.eventCancelledAt
              ? 'L’événement a été annulé. Le montant de cette commande t’a été remboursé.'
              : order.needsRefund
              ? 'Le paiement est arrivé après la libération des places : aucun billet n’a été émis et le montant est inscrit au remboursement.'
              : `Aucun billet n’a été émis pour cette commande. Tu peux recommencer l’achat depuis la page de l’événement. Si ton compte a été débité, garde la référence ${order.reference} et contacte l’organisateur.`}</p>
            {order.slug && <a className="btn btn-primary" href={`/${encodeURIComponent(order.slug)}`}>Retour à l’événement</a>}
          </div>
        </section>
      )}

      {order?.status === 'confirmed' && order.eventCancelledAt && (
        <section className="tkp-state is-failed" role="alert">
          <div>
            <h2>Événement annulé</h2>
            <p>{Number(order.totalXaf) === 0 ? 'L’organisateur a annulé cet événement. Tes billets gratuits ne sont plus valables.' : `L’organisateur a annulé cet événement. Ta commande ${order.reference} va être remboursée sur le numéro Mobile Money utilisé pour le paiement. Garde cette référence.`}</p>
          </div>
        </section>
      )}

      {order?.status === 'confirmed' && !order.eventCancelledAt && (
        <>
          <div className="tkp-actions">
            <a className="btn btn-primary" href={pdfHref}>Télécharger {tickets.length > 1 ? `les ${tickets.length} billets` : 'le billet'} (PDF)</a>
            <button type="button" className="btn btn-outline" onClick={() => window.print()}>Imprimer</button>
          </div>
          <div className="tkp-list">
            {tickets.map((t, i) => (
              <div key={t.id} className="tkp-item">
                <TicketArt look={look} event={event} data={{
                  contestName: order.contestName, ticketType: t.ticketType, buyerName: order.buyerName, ticketCode: t.ticketCode,
                  orderReference: order.reference, ticketId: t.id, purchasedAt: order.confirmedAt ?? order.createdAt,
                  qrPayload: t.qrPayload, accessConditions: t.accessConditions, index: i, total: tickets.length,
                  voidLabel: t.displayStatus === 'paid' ? null : t.displayStatusLabel,
                }} />
                <p className={`tkp-status ${t.displayStatus === 'paid' ? 'is-ok' : ''}`}>
                  {t.displayStatus === 'paid' && Number(order.totalXaf) === 0 ? 'Valable' : t.displayStatusLabel}{t.checkedInAt ? ` · entrée le ${when(t.checkedInAt)}` : ''}
                </p>
              </div>
            ))}
          </div>
          <p className="muted small tkp-foot">Chaque QR code n’est accepté qu’une seule fois à l’entrée. Ne le partage pas avant ton arrivée.</p>
        </>
      )}
      {order?.slug && order.status !== 'expired' && order.status !== 'cancelled' && <p className="tkp-foot"><a href={`/${encodeURIComponent(order.slug)}`}>Retour à l’événement</a></p>}
    </main>
  );
}
