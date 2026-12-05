'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { dateTime, xaf } from '../../lib/creator';

/** Montants séparés par nature : jamais d'addition votes + billets dans le détail. */
export interface RevenueBlock { grossXaf: number; commissionXaf: number; netXaf: number; ordersCount: number; votesSold?: number; ticketsSold?: number }
export interface Revenue { votes: RevenueBlock; tickets: RevenueBlock }
export interface Rates { voteBps: number; ticketBps: number }
export interface TxRow {
  transactionType: 'vote' | 'ticket'; orderReference: string; contestId: string; contestName: string; status: string; amountXaf: number; feeXaf: number;
  subtotalXaf: number; commissionRateBps: number; commissionXaf: number; creatorNetXaf: number; initiatedAt: string; completedAt: string | null;
}
const pct = (bps: number) => `${(bps / 100).toLocaleString('fr-FR')} %`;
export const TX_STATUS: Record<string, string> = { pending: 'En attente', succeeded: 'Réussi', failed: 'Échoué', expired: 'Expiré', refunded: 'Remboursé', cancelled: 'Annulé' };

export function RevenueTables({ revenue, rates, showVotes = true, showTickets = true }: { revenue: Revenue; rates: Rates; showVotes?: boolean; showTickets?: boolean }) {
  const block = (title: string, b: RevenueBlock, rate: number, unit: string, units: number | undefined) => (
    <div className="panel finance-block">
      <h3>{title}</h3>
      <dl className="totals">
        <div><dt>Ventes ({units ?? 0} {unit}, {b.ordersCount} commande{b.ordersCount > 1 ? 's' : ''})</dt><dd>{xaf(b.grossXaf)}</dd></div>
        <div><dt>Commission VOTALLY ({pct(rate)})</dt><dd>− {xaf(b.commissionXaf)}</dd></div>
        <div className="grand"><dt>Revenu net</dt><dd>{xaf(b.netXaf)}</dd></div>
      </dl>
    </div>
  );
  return (
    <div className="finance-blocks">
      {showVotes && block('Revenus des votes', revenue.votes, rates.voteBps, 'votes', revenue.votes.votesSold)}
      {showTickets && block('Revenus de la billetterie', revenue.tickets, rates.ticketBps, 'billets', revenue.tickets.ticketsSold)}
    </div>
  );
}

/** Historique des paiements, filtrable par nature (votes VT- / billets TK-) et paginé côté serveur. */
export function PaymentHistory({ path, showEvent = false, types = ['vote', 'ticket'] }: { path: string; showEvent?: boolean; types?: ('vote' | 'ticket')[] }) {
  const [type, setType] = useState<'vote' | 'ticket'>(types[0] ?? 'vote');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: TxRow[]; hasMore: boolean } | null>(null);
  const load = useCallback(() => api<{ items: TxRow[]; hasMore: boolean }>(`${path}?type=${type}&page=${page}`).then(setData).catch(() => setData({ items: [], hasMore: false })), [path, type, page]);
  useEffect(() => { load(); }, [load]);
  return (
    <section className="panel">
      <div className="head-row"><h3>Historique des paiements</h3>
        {types.length > 1 && <div className="tabs" role="tablist" aria-label="Nature des paiements">
          {types.map((t) => <button key={t} type="button" role="tab" aria-selected={type === t} className={type === t ? 'on' : ''} onClick={() => { setType(t); setPage(1); }}>{t === 'vote' ? 'Votes' : 'Billets'}</button>)}
        </div>}
      </div>
      {!data ? <p className="muted">Chargement…</p> : (
        <div className="tablewrap"><table className="table">
          <thead><tr><th>Date</th><th>Référence</th>{showEvent && <th>Événement</th>}<th>Statut</th><th className="num">Montant payé</th><th className="num">Commission</th><th className="num">Net</th></tr></thead>
          <tbody>
            {data.items.length === 0 && <tr><td colSpan={showEvent ? 7 : 6} className="muted">Aucun paiement {type === 'vote' ? 'de votes' : 'de billets'}.</td></tr>}
            {data.items.map((r) => (
              <tr key={`${r.orderReference}-${r.initiatedAt}`}><td>{dateTime(r.initiatedAt)}</td><td><code>{r.orderReference}</code></td>{showEvent && <td>{r.contestName}</td>}
                <td>{TX_STATUS[r.status] ?? r.status}</td><td className="num">{xaf(r.amountXaf)}</td>
                <td className="num">{r.status === 'succeeded' ? `− ${xaf(r.commissionXaf)}` : '—'}</td><td className="num">{r.status === 'succeeded' ? xaf(r.creatorNetXaf) : '—'}</td></tr>))}
          </tbody></table></div>)}
      <div className="actions">
        <button type="button" className="btn btn-ghost sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Précédent</button>
        <span className="muted small">Page {page}</span>
        <button type="button" className="btn btn-ghost sm" disabled={!data?.hasMore} onClick={() => setPage((p) => p + 1)}>Suivant</button>
      </div>
      <p className="muted small">Le montant payé inclut les frais de transaction réglés par le client ; la commission et le net portent sur le prix hors frais.</p>
    </section>
  );
}
