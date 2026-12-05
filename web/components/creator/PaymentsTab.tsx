'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { dateTime, xaf } from '../../lib/creator';
import { PaymentHistory, RevenueTables, type Rates, type Revenue } from './FinancePanels';

interface EventFinance {
  revenue: Revenue; commissions: { votesXaf: number; ticketsXaf: number; totalXaf: number; rates: Rates };
  event: { status: string; frozen: boolean; frozenReason: string | null; balanceXaf: number; refundsDue: number; payoutEligibleAt: string | null; ticketingEnabled: boolean; voteType: string };
}

/** Rubrique « Paiements » d'un événement : propriétaire uniquement (l'API refuse les autres rôles). */
export default function PaymentsTab({ contestId, showVotes, showTickets }: { contestId: string; showVotes: boolean; showTickets: boolean }) {
  const [f, setF] = useState<EventFinance | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => { api<EventFinance>(`/finance/events/${contestId}`).then(setF).catch(() => setError(true)); }, [contestId]);
  if (error) return <p className="error">Impossible de charger les paiements de cet événement.</p>;
  if (!f) return <p className="muted">Chargement…</p>;
  const eligible = f.event.payoutEligibleAt ? new Date(f.event.payoutEligibleAt) : null;
  return (
    <section>
      <RevenueTables revenue={f.revenue} rates={f.commissions.rates} showVotes={showVotes} showTickets={showTickets} />
      <div className="panel">
        <h3>Solde de l’événement</h3>
        <dl className="totals">
          <div className="grand"><dt>Solde (revenus nets − remboursements)</dt><dd>{xaf(f.event.balanceXaf)}</dd></div>
          <div><dt>Commissions VOTALLY prélevées</dt><dd>{xaf(f.commissions.totalXaf)}</dd></div>
        </dl>
        {f.event.frozen && <p className="error small">Fonds gelés par VOTALLY : {f.event.frozenReason}</p>}
        {f.event.refundsDue > 0 && <p className="notice small">{f.event.refundsDue} paiement(s) à rembourser par VOTALLY : ils ne sont pas comptés dans le solde.</p>}
        <p className="muted small">
          {eligible ? (eligible.getTime() <= Date.now() ? 'Ce solde est retirable (événement clos et délai de sécurité écoulé).' : `Ce solde deviendra retirable le ${dateTime(eligible.toISOString())}.`)
            : 'Ce solde devient retirable après la clôture de l’événement et le délai de sécurité.'}
        </p>
        <Link href="/espace/finances" className="btn btn-outline sm">Voir mes finances et retraits</Link>
      </div>
      <PaymentHistory path={`/finance/events/${contestId}/history`} types={[...(showVotes ? ['vote' as const] : []), ...(showTickets ? ['ticket' as const] : [])]} />
    </section>
  );
}
