'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { Info, Receipt, Ticket, Vote } from 'lucide-react';
import { dateTime, xaf } from '../../lib/creator';
import { EmptyState, Panel, STATUS_TONE, StatusPill } from '../ui/Kit';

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
  const block = (kind: 'votes' | 'tickets', b: RevenueBlock, units: number | undefined) => {
    const Icon = kind === 'votes' ? Vote : Ticket;
    const netShare = b.grossXaf > 0 ? Math.round((b.netXaf / b.grossXaf) * 100) : 0;
    return (
      <article className={`vk-revenue vk-revenue-${kind}`}>
        <header>
          <span className="vk-revenue-icon" aria-hidden="true"><Icon size={18} /></span>
          <div><span className="vk-kicker">{kind === 'votes' ? 'Votes' : 'Billetterie'}</span><h3>{kind === 'votes' ? 'Revenus des votes' : 'Revenus de la billetterie'}</h3></div>
        </header>
        <div className="vk-revenue-net"><small>Revenu net</small><strong>{xaf(b.netXaf)}</strong></div>
        <div className="vk-revenue-bar" role="img" aria-label={`Part nette : ${netShare} %`}>
          {b.grossXaf > 0 ? <><span className="is-net" style={{ flexGrow: b.netXaf }} /><span className="is-fee" style={{ flexGrow: b.commissionXaf }} /></> : <span className="is-empty" />}
        </div>
        <dl className="vk-revenue-lines">
          <div><dt><i className="is-gross" />Ventes</dt><dd>{xaf(b.grossXaf)}</dd></div>
          <div><dt><i className="is-fee" />Commission VOTALLY</dt><dd>− {xaf(b.commissionXaf)}</dd></div>
          <div className="is-net"><dt><i className="is-net" />Revenu net</dt><dd>{xaf(b.netXaf)}</dd></div>
        </dl>
        <p className="vk-revenue-count">{units ?? 0} {kind === 'votes' ? 'vote' : 'billet'}{(units ?? 0) > 1 ? 's' : ''} vendu{(units ?? 0) > 1 ? 's' : ''} · {b.ordersCount} commande{b.ordersCount > 1 ? 's' : ''} confirmée{b.ordersCount > 1 ? 's' : ''}</p>
      </article>
    );
  };
  void rates;
  return (
    <div className="vk-revenues">
      {showVotes && block('votes', revenue.votes, revenue.votes.votesSold)}
      {showTickets && block('tickets', revenue.tickets, revenue.tickets.ticketsSold)}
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
    <Panel icon={Receipt} title="Historique des paiements" description="Chaque paiement reçu, avec la commission et ce qui te revient."
      actions={types.length > 1 && <div className="vk-seg" role="tablist" aria-label="Nature des paiements">
        {types.map((t) => <button key={t} type="button" role="tab" aria-selected={type === t} onClick={() => { setType(t); setPage(1); }}>{t === 'vote' ? <><Vote size={15} aria-hidden="true" />Votes</> : <><Ticket size={15} aria-hidden="true" />Billets</>}</button>)}
      </div>}>
      {!data ? <p className="muted">Chargement…</p> : data.items.length === 0 && page === 1
        ? <EmptyState icon={type === 'vote' ? Vote : Ticket} title={type === 'vote' ? 'Aucun paiement de votes pour l’instant' : 'Aucun paiement de billets pour l’instant'}>Les paiements apparaissent ici dès qu’ils sont confirmés par l’opérateur (MTN, Orange ou carte).</EmptyState> : (
        <div className="tablewrap"><table className="table">
          <thead><tr><th>Date</th><th>Référence</th>{showEvent && <th>Événement</th>}<th>Statut</th><th className="num">Montant payé</th><th className="num">Commission</th><th className="num">Net</th></tr></thead>
          <tbody>
            {data.items.map((r) => (
              <tr key={`${r.orderReference}-${r.initiatedAt}`}><td>{dateTime(r.initiatedAt)}</td><td><code>{r.orderReference}</code></td>{showEvent && <td>{r.contestName}</td>}
                <td><StatusPill tone={STATUS_TONE[r.status] ?? 'neutral'}>{TX_STATUS[r.status] ?? r.status}</StatusPill></td><td className="num">{xaf(r.amountXaf)}</td>
                <td className="num">{r.status === 'succeeded' ? `− ${xaf(r.commissionXaf)}` : '—'}</td><td className="num">{r.status === 'succeeded' ? <b>{xaf(r.creatorNetXaf)}</b> : '—'}</td></tr>))}
          </tbody></table></div>)}
      {(page > 1 || data?.hasMore) && <div className="vk-pager">
        <button type="button" className="btn btn-ghost sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Précédent</button>
        <span className="muted small">Page {page}</span>
        <button type="button" className="btn btn-ghost sm" disabled={!data?.hasMore} onClick={() => setPage((p) => p + 1)}>Suivant</button>
      </div>}
      <p className="vk-note"><Info size={14} aria-hidden="true" />Le montant payé inclut les frais de transaction réglés par le client ; la commission et le net portent sur le prix hors frais.</p>
    </Panel>
  );
}
