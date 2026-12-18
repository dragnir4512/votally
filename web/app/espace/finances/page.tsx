'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../../lib/client';
import { dateTime, PAYOUT_STATUS, STATUS_LABEL, xaf, type PayoutRow, type Status } from '../../../lib/creator';
import { PaymentHistory, RevenueTables, type Rates, type Revenue } from '../../../components/creator/FinancePanels';
import { ArrowUpRight, Banknote, CalendarDays, Info, Percent, ShieldCheck, Ticket, Vote } from 'lucide-react';
import { EmptyState, Panel, SplitBar, STATUS_TONE, StatTile, StatusPill } from '../../../components/ui/Kit';

interface Summary {
  revenue: Revenue;
  commissions: { votesXaf: number; ticketsXaf: number; totalXaf: number; rates: Rates };
  balances: { totalXaf: number; availableXaf: number; withdrawableXaf: number; inFlightXaf: number; frozenXaf: number; awaitingClosureXaf: number; minPayoutXaf: number; delayHours: number; kycStatus: string };
  payouts: { mode: 'live' | 'sandbox' | 'simulation' | 'unavailable'; message: string };
  events: { id: string; name: string; status: Status; frozen: boolean; voteNetXaf: number; ticketNetXaf: number; voteCommissionXaf: number; ticketCommissionXaf: number; balanceXaf: number }[];
}

/** Gestion financière de l'organisateur : revenus séparés, commissions, soldes, historique et retraits (si disponibles). */
export default function MesFinances() {
  const [s, setS] = useState<Summary | null>(null);
  const [payouts, setPayouts] = useState<PayoutRow[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api<Summary>('/finance/summary').then(setS).catch(() => setError(true));
    api<{ payouts: PayoutRow[] }>('/payouts').then((r) => setPayouts(r.payouts)).catch(() => setPayouts([]));
  }, []);
  if (error) return <div className="panel"><p className="error">Impossible de charger vos finances. Rechargez la page.</p></div>;
  if (!s) return <div className="organizer-loading"><span className="organizer-spinner" />Chargement de vos finances…</div>;
  const b = s.balances;
  return (
    <div className="organizer-dashboard finance-page">
      <section className="organizer-welcome">
        <div>
          <p className="organizer-eyebrow"><span /> ESPACE ORGANISATEUR</p>
          <h1>Mes finances</h1>
          <p>Ce que tu as gagné, ce que tu peux retirer et où en sont tes retraits, pour tous les événements dont tu es propriétaire.</p>
        </div>
      </section>

      <section className="vk-balance" aria-label="Soldes">
        <div className="vk-balance-hero">
          <span className="vk-kicker">Solde retirable</span>
          <strong>{xaf(b.withdrawableXaf)}</strong>
          <p>{b.withdrawableXaf >= b.minPayoutXaf ? 'Tu peux demander un retrait vers ton numéro Mobile Money vérifié.' : `Retrait possible dès ${xaf(b.minPayoutXaf)} de solde retirable.`}</p>
          {s.payouts.mode !== 'unavailable' && (b.kycStatus === 'approved'
            ? <Link className="btn btn-primary sm" href="/espace/compte"><ArrowUpRight size={16} aria-hidden="true" /> Demander un retrait</Link>
            : <Link className="btn btn-light sm" href="/espace/compte"><ShieldCheck size={16} aria-hidden="true" /> Vérifier mon identité pour retirer</Link>)}
        </div>
        <div className="vk-balance-detail">
          <div className="vk-balance-total"><span>Solde total</span><strong>{xaf(b.totalXaf)}</strong><small>Revenus nets de tous tes événements, moins les retraits déjà versés.</small>
            <p className="vk-balance-avail"><span>Solde disponible</span><b>{xaf(b.availableXaf)}</b><small>Hors retraits en cours et montants gelés{b.awaitingClosureXaf > 0 ? ` ; dont ${xaf(b.awaitingClosureXaf)} attendent la clôture d’un événement` : ''}.</small></p></div>
          <SplitBar label="Composition du solde total" parts={[
            { label: 'Retirable', value: b.withdrawableXaf, tone: 'success', hint: 'Disponible pour un retrait maintenant', display: xaf(b.withdrawableXaf) },
            { label: 'Disponible, en attente', value: Math.max(0, b.availableXaf - b.withdrawableXaf), tone: 'warning', hint: b.awaitingClosureXaf > 0 ? 'Débloqué à la clôture de l’événement' : 'Sous le minimum de retrait ou en vérification', display: xaf(Math.max(0, b.availableXaf - b.withdrawableXaf)) },
            { label: 'Retraits en cours', value: b.inFlightXaf, tone: 'info', hint: 'Envoyés à l’opérateur, en attente de confirmation', display: xaf(b.inFlightXaf) },
            { label: 'Gelé', value: b.frozenXaf, tone: 'danger', hint: 'Bloqué par VOTALLY le temps d’une vérification', display: xaf(b.frozenXaf) },
          ]} />
        </div>
      </section>

      <section className="vk-stats" aria-label="Commissions">
        <StatTile icon={Vote} tone="brand" label="Net des votes" value={xaf(s.revenue.votes.netXaf)} hint={`${s.revenue.votes.votesSold ?? 0} votes vendus`} />
        <StatTile icon={Ticket} tone="info" label="Net de la billetterie" value={xaf(s.revenue.tickets.netXaf)} hint={`${s.revenue.tickets.ticketsSold ?? 0} billets vendus`} />
        <StatTile icon={Percent} tone="neutral" label="Commissions VOTALLY" value={xaf(s.commissions.totalXaf)} hint={`Votes ${xaf(s.commissions.votesXaf)} · billets ${xaf(s.commissions.ticketsXaf)}`} />
      </section>

      <RevenueTables revenue={s.revenue} rates={s.commissions.rates} />

      <Panel icon={CalendarDays} title="Par événement" description="Ce que chaque événement t’a rapporté et ce qu’il reste sur son solde.">
        {s.events.length === 0 ? <EmptyState icon={CalendarDays} title="Aucun événement pour l’instant" action={<Link className="btn btn-primary sm" href="/espace/nouveau">Créer un événement</Link>}>Tes revenus apparaîtront ici dès ta première vente.</EmptyState> : (
          <div className="tablewrap"><table className="table">
            <thead><tr><th>Événement</th><th>Statut</th><th className="num">Net votes</th><th className="num">Net billets</th><th className="num">Commissions</th><th className="num">Solde</th></tr></thead>
            <tbody>
              {s.events.map((e) => <tr key={e.id}><td><Link href={`/espace/${e.id}`}><b>{e.name}</b></Link>{e.frozen && <div><StatusPill tone="danger">Fonds gelés</StatusPill></div>}</td><td><StatusPill tone={STATUS_TONE[e.status] ?? 'neutral'}>{STATUS_LABEL[e.status]}</StatusPill></td>
                <td className="num">{xaf(e.voteNetXaf)}</td><td className="num">{xaf(e.ticketNetXaf)}</td><td className="num muted">{xaf(e.voteCommissionXaf + e.ticketCommissionXaf)}</td><td className="num"><b>{xaf(e.balanceXaf)}</b></td></tr>)}</tbody>
          </table></div>)}
      </Panel>

      <PaymentHistory path="/finance/history" showEvent />

      <Panel icon={Banknote} title="Retraits" description={`Minimum ${xaf(b.minPayoutXaf)}. Chaque retrait est confirmé par un code envoyé sur ton téléphone ou ton email.`}
        actions={s.payouts.mode !== 'unavailable' && <Link className="btn btn-outline sm" href="/espace/compte">{b.kycStatus === 'approved' ? 'Demander un retrait' : 'Vérifier mon identité'}</Link>}>
        {s.payouts.mode !== 'live' && <p className={`vk-callout ${s.payouts.mode === 'unavailable' ? 'is-warning' : 'is-info'}`}><Info size={16} aria-hidden="true" />{s.payouts.message}</p>}
        {payouts && payouts.length === 0 ? <EmptyState icon={Banknote} title="Aucun retrait pour l’instant" compact>Tes demandes de retrait et leur suivi apparaîtront ici.</EmptyState> : (
          <div className="tablewrap"><table className="table"><thead><tr><th>Date</th><th className="num">Montant</th><th className="num">Reçu</th><th>Destination</th><th>Statut</th></tr></thead>
            <tbody>{payouts?.map((p) => <tr key={p.id}><td>{dateTime(p.requestedAt)}</td><td className="num"><b>{xaf(p.amountXaf)}</b></td><td className="num">{xaf(p.providerNetXaf ?? p.netXaf)}</td><td><code>{p.destinationPhoneMasked}</code></td><td><StatusPill tone={STATUS_TONE[p.status] ?? 'neutral'}>{PAYOUT_STATUS[p.status] ?? p.status}</StatusPill>{p.failureReason && <div className="small muted">{p.failureReason}</div>}</td></tr>)}</tbody></table></div>)}
      </Panel>
    </div>
  );
}
