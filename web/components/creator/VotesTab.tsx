'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { dateTime, xaf } from '../../lib/creator';

interface Row { candidateId: string; number: number; name: string; validVotes: number; paidVotes: number; freeVotes: number; rank: number; isActive: boolean }
interface Order { reference: string; kind: 'free' | 'paid'; status: string; votesCount: number; totalXaf?: number | null; voterPhoneMasked: string | null; createdAt: string }
const STATUS: Record<string, string> = { pending: 'En attente', confirmed: 'Confirmé', failed: 'Échoué', expired: 'Expiré', cancelled: 'Annulé', refunded: 'Remboursé' };

/** « Résultats » (classement) et « Votes » (commandes) sont deux rubriques distinctes de l'espace de gestion. */
export default function VotesTab({ contestId, canSeeOrders, isOwner, show = 'all' }: { contestId: string; canSeeOrders: boolean; isOwner: boolean; show?: 'all' | 'ranking' | 'orders' }) {
  const [rows, setRows] = useState<Row[] | null>(null); const [orders, setOrders] = useState<Order[]>([]);
  const load = useCallback(async () => {
    if (show !== 'orders') { const r = await api<{ results: Row[] }>(`/contests/${contestId}/results`).catch(() => null); if (r) setRows(r.results); }
    if (canSeeOrders && show !== 'ranking') { const o = await api<{ orders: Order[] }>(`/contests/${contestId}/orders?limit=50`).catch(() => null); if (o) setOrders(o.orders); }
  }, [contestId, canSeeOrders, show]);
  useEffect(() => { load(); const id = setInterval(load, 20_000); return () => clearInterval(id); }, [load]);
  const total = rows?.reduce((s, r) => s + r.validVotes, 0) ?? 0;

  return (
    <section>
      {show !== 'orders' && <>
      <div className="head-row"><h3>Classement</h3>
        {canSeeOrders && <a className="btn btn-ghost sm" href={`/api/contests/${contestId}/results.csv`}>Exporter en CSV</a>}</div>
      {!rows ? <p className="muted">Chargement…</p> : (
        <div className="tablewrap"><table className="table">
          <thead><tr><th>Rang</th><th>N°</th><th>Candidat</th><th className="num">Votes</th><th className="num">Payants</th><th className="num">Gratuits</th><th className="num">%</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.candidateId} className={r.isActive ? '' : 'off'}><td>{r.rank}</td><td>{r.number}</td><td>{r.name}</td>
              <td className="num"><strong>{r.validVotes}</strong></td><td className="num">{r.paidVotes}</td><td className="num">{r.freeVotes}</td>
              <td className="num">{total ? Math.round((r.validVotes / total) * 1000) / 10 : 0}</td></tr>))}</tbody></table></div>
      )}
      </>}
      {show === 'orders' && !canSeeOrders && <p className="muted">Le détail des commandes est réservé au propriétaire et aux gestionnaires.</p>}
      {canSeeOrders && show !== 'ranking' && (
        <>
          <div className="head-row"><h3>Dernières commandes</h3><button type="button" className="btn btn-ghost sm" onClick={load}>Actualiser</button></div>
          <div className="tablewrap"><table className="table">
            <thead><tr><th>Date</th><th>Référence</th><th>Type</th><th>Votes</th>{isOwner && <th>Montant</th>}<th>Statut</th><th>Téléphone</th></tr></thead>
            <tbody>{orders.length === 0 && <tr><td colSpan={isOwner ? 7 : 6} className="muted">Aucune commande.</td></tr>}
              {orders.map((o) => (<tr key={o.reference}><td>{dateTime(o.createdAt)}</td><td><code>{o.reference}</code></td><td>{o.kind === 'paid' ? 'Payant' : 'Gratuit'}</td>
                <td>{o.votesCount}</td>{isOwner && <td>{o.kind === 'paid' ? xaf(o.totalXaf ?? 0) : '—'}</td>}<td>{STATUS[o.status] ?? o.status}</td><td>{o.voterPhoneMasked ?? '—'}</td></tr>))}</tbody></table></div>
        </>
      )}
    </section>
  );
}
