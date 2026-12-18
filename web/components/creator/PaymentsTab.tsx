'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { xaf } from '../../lib/creator';
import { AlertTriangle, CheckCircle2, Lock, Wallet } from 'lucide-react';
import { Panel } from '../ui/Kit';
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
  return (
    <section>
      <RevenueTables revenue={f.revenue} rates={f.commissions.rates} showVotes={showVotes} showTickets={showTickets} />
      <Panel icon={Wallet} tone={f.event.frozen ? 'danger' : 'success'} title="Solde de l’événement" description="Revenus nets de l’événement, moins les remboursements."
        actions={<Link href="/espace/finances" className="btn btn-outline sm">Mes finances et retraits</Link>}>
        <div className="vk-event-balance">
          <div className={`vk-event-balance-main${f.event.frozen ? ' is-frozen' : ''}`}><small>{f.event.frozen ? 'Solde gelé' : 'Solde de l’événement'}</small><strong>{xaf(f.event.balanceXaf)}</strong></div>
          <div className="vk-event-balance-side"><small>Commissions VOTALLY prélevées</small><strong>{xaf(f.commissions.totalXaf)}</strong></div>
        </div>
        {f.event.frozen && <p className="vk-callout is-danger"><Lock size={16} aria-hidden="true" />Fonds gelés par VOTALLY : {f.event.frozenReason}. Ce solde ne peut pas être retiré tant que les fonds sont gelés.</p>}
        {f.event.refundsDue > 0 && <p className="vk-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />{f.event.refundsDue} paiement(s) à rembourser par VOTALLY : ils ne sont pas comptés dans le solde.</p>}
        {!f.event.frozen && <p className="vk-callout is-success"><CheckCircle2 size={16} aria-hidden="true" />Ce solde est retirable à tout moment, même pendant l’événement, dès que ton solde total atteint le minimum de retrait et que ton identité est vérifiée.</p>}
      </Panel>
      <PaymentHistory path={`/finance/events/${contestId}/history`} types={[...(showVotes ? ['vote' as const] : []), ...(showTickets ? ['ticket' as const] : [])]} />
    </section>
  );
}
