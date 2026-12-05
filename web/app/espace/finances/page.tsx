'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../../lib/client';
import { dateTime, PAYOUT_STATUS, STATUS_LABEL, xaf, type PayoutRow, type Status } from '../../../lib/creator';
import { PaymentHistory, RevenueTables, type Rates, type Revenue } from '../../../components/creator/FinancePanels';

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
          <p>Revenus des votes et de la billetterie, commissions VOTALLY et soldes de tous les événements dont vous êtes propriétaire.</p>
        </div>
      </section>

      <section className="organizer-stats" aria-label="Soldes">
        <article className="organizer-stat"><span className="organizer-stat-icon dark">Σ</span><div><small>Solde total</small><strong>{xaf(b.totalXaf)}</strong><span>Revenus nets − retraits versés</span></div></article>
        <article className="organizer-stat"><span className="organizer-stat-icon green">✓</span><div><small>Solde disponible</small><strong>{xaf(b.availableXaf)}</strong><span>Hors fonds gelés et retraits en cours</span></div></article>
        <article className="organizer-stat"><span className="organizer-stat-icon red">↗</span><div><small>Solde retirable</small><strong>{xaf(b.withdrawableXaf)}</strong><span>Événements clos depuis {b.delayHours} h</span></div></article>
        <article className="organizer-stat"><span className="organizer-stat-icon amber">₣</span><div><small>Commissions VOTALLY</small><strong>{xaf(s.commissions.totalXaf)}</strong><span>Votes {xaf(s.commissions.votesXaf)} · billets {xaf(s.commissions.ticketsXaf)}</span></div></article>
      </section>
      <p className="muted small">En attente de clôture : {xaf(b.awaitingClosureXaf)} · gelé : {xaf(b.frozenXaf)} · retraits en cours : {xaf(b.inFlightXaf)}.</p>

      <RevenueTables revenue={s.revenue} rates={s.commissions.rates} />

      <section className="panel">
        <h3>Par événement</h3>
        <div className="tablewrap"><table className="table">
          <thead><tr><th>Événement</th><th>Statut</th><th className="num">Net votes</th><th className="num">Net billets</th><th className="num">Commissions</th><th className="num">Solde</th></tr></thead>
          <tbody>{s.events.length === 0 && <tr><td colSpan={6} className="muted">Aucun événement dont vous êtes propriétaire.</td></tr>}
            {s.events.map((e) => <tr key={e.id}><td><Link href={`/espace/${e.id}`}>{e.name}</Link>{e.frozen && <div className="error small">Fonds gelés</div>}</td><td>{STATUS_LABEL[e.status]}</td>
              <td className="num">{xaf(e.voteNetXaf)}</td><td className="num">{xaf(e.ticketNetXaf)}</td><td className="num">{xaf(e.voteCommissionXaf + e.ticketCommissionXaf)}</td><td className="num"><b>{xaf(e.balanceXaf)}</b></td></tr>)}</tbody>
        </table></div>
      </section>

      <PaymentHistory path="/finance/history" showEvent />

      <section className="panel">
        <h3>Retraits</h3>
        <p className={s.payouts.mode === 'unavailable' ? 'notice small' : 'muted small'}>{s.payouts.message}</p>
        {s.payouts.mode !== 'unavailable' && (b.kycStatus === 'approved'
          ? <Link className="btn btn-outline sm" href="/espace/compte">Demander un retrait</Link>
          : <Link className="btn btn-outline sm" href="/espace/compte">Vérifier mon identité (requis avant un retrait)</Link>)}
        <p className="muted small">Minimum : {xaf(b.minPayoutXaf)}. Une confirmation par code est demandée à chaque retrait.</p>
        <div className="tablewrap"><table className="table"><thead><tr><th>Date</th><th className="num">Montant</th><th className="num">Reçu</th><th>Destination</th><th>Statut</th></tr></thead>
          <tbody>{payouts?.length === 0 && <tr><td colSpan={5} className="muted">Aucun retrait.</td></tr>}
            {payouts?.map((p) => <tr key={p.id}><td>{dateTime(p.requestedAt)}</td><td className="num">{xaf(p.amountXaf)}</td><td className="num">{xaf(p.providerNetXaf ?? p.netXaf)}</td><td>{p.destinationPhoneMasked}</td><td>{PAYOUT_STATUS[p.status] ?? p.status}{p.failureReason && <div className="small muted">{p.failureReason}</div>}</td></tr>)}</tbody></table></div>
      </section>
    </div>
  );
}
