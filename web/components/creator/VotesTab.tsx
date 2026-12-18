'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/client';
import { rankGroups } from '../../lib/ranking';
import { dateTime, xaf } from '../../lib/creator';
import { Download, Info, Medal, ReceiptText, RefreshCw, Trophy } from 'lucide-react';
import { EmptyState, Panel, StatusPill, STATUS_TONE } from '../ui/Kit';

const n = (v: number) => v.toLocaleString('fr-FR');

interface Row { candidateId: string; number: number; name: string; validVotes: number; paidVotes: number; freeVotes: number; rank: number; isActive: boolean; categoryId?: string | null; categoryName?: string | null; categorySortOrder?: number | null; categoryRank?: number | string | null }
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
  const allTotal = rows?.reduce((s, r) => s + r.validVotes, 0) ?? 0;
  // Un classement par catégorie dès qu'il y en a au moins deux (awards, Miss / Mister…), jamais un classement unique.
  const { byCategory, groups } = useMemo(() => rankGroups(rows ?? []), [rows]);
  const [tab, setTab] = useState<string | null>(null);
  const group = groups.find((g) => g.key === tab) ?? groups[0]!;
  const shown = group.rows;
  const total = group.total;

  const max = shown.reduce((m, r) => Math.max(m, r.validVotes), 0);
  const podium = shown.filter((r) => r.validVotes > 0 && r.isActive).slice(0, 3);
  const pct = (v: number) => (total ? Math.round((v / total) * 1000) / 10 : 0);

  return (
    <section className="votes-tab">
      {show !== 'orders' && (
        <Panel icon={Trophy} tone="brand" title={byCategory ? 'Classement par catégorie' : 'Classement'}
          description={rows ? (byCategory
            ? `${groups.length} catégories, chacune avec son propre classement. ${n(allTotal)} vote${allTotal > 1 ? 's' : ''} valide${allTotal > 1 ? 's' : ''} au total. Mis à jour toutes les 20 secondes.`
            : `${n(allTotal)} vote${allTotal > 1 ? 's' : ''} valide${allTotal > 1 ? 's' : ''} au total. Mis à jour toutes les 20 secondes.`) : undefined}
          actions={canSeeOrders ? <a className="btn btn-ghost sm" href={`/api/contests/${contestId}/results.csv`}><Download size={15} aria-hidden="true" /> Exporter en CSV</a> : undefined}>
          {!rows ? <p className="muted" role="status">Chargement…</p>
            : rows.length === 0 ? <EmptyState compact icon={Trophy} title="Pas encore de participant">Le classement apparaîtra dès qu’il y aura des participants.</EmptyState>
            : <>
              {byCategory && <div className="results-tabs rank-cat-tabs" role="tablist" aria-label="Choisir la catégorie">
                {groups.map((g) => <button key={g.key} type="button" role="tab" aria-selected={g.key === group.key} className={g.key === group.key ? 'on' : ''} onClick={() => setTab(g.key)}>
                  {g.name} <small>{n(g.total)} vote{g.total > 1 ? 's' : ''}</small></button>)}
              </div>}
              {byCategory && <p className="rank-cat-title"><b>{group.name}</b> · {shown.length} participant{shown.length > 1 ? 's' : ''} · {n(total)} vote{total > 1 ? 's' : ''}</p>}
              {podium.length > 0 && <ol className="podium" aria-label="Podium">
                {podium.map((r, i) => <li key={r.candidateId} className={`podium-${i + 1}`}>
                  <span className="podium-medal"><Medal size={18} aria-hidden="true" />{r.rank}</span>
                  <strong>{r.name}</strong><small>N° {r.number}</small>
                  <b>{n(r.validVotes)} <span>votes · {pct(r.validVotes)} %</span></b>
                </li>)}
              </ol>}
              {total === 0 && <p className="vk-note"><Info size={15} aria-hidden="true" /><span>{byCategory ? 'Aucun vote dans cette catégorie pour l’instant.' : 'Aucun vote pour l’instant : tous les participants sont à égalité.'}</span></p>}
              <ol className="rank-list">
                {shown.map((r) => <li key={r.candidateId} className={r.isActive ? '' : 'off'}>
                  <span className="rank-pos">{r.rank}</span>
                  <div className="rank-main">
                    <div className="rank-line"><strong>{r.name}</strong><small>N° {r.number}{r.isActive ? '' : ' · désactivé'}</small></div>
                    <div className="rank-bar" aria-hidden="true"><i style={{ width: `${max ? (r.validVotes / max) * 100 : 0}%` }} /></div>
                    <small className="rank-split">{n(r.paidVotes)} payant{r.paidVotes > 1 ? 's' : ''} · {n(r.freeVotes)} gratuit{r.freeVotes > 1 ? 's' : ''}</small>
                  </div>
                  <div className="rank-score"><b>{n(r.validVotes)}</b><small>{pct(r.validVotes)} %</small></div>
                </li>)}
              </ol>
            </>}
        </Panel>
      )}
      {show === 'orders' && !canSeeOrders && <p className="vk-note"><Info size={15} aria-hidden="true" /><span>Le détail des commandes est réservé au propriétaire et aux gestionnaires.</span></p>}
      {canSeeOrders && show !== 'ranking' && (
        <Panel icon={ReceiptText} tone="info" title="Dernières commandes" description="Les 50 dernières commandes de votes, payantes et gratuites."
          actions={<button type="button" className="btn btn-ghost sm" onClick={load}><RefreshCw size={15} aria-hidden="true" /> Actualiser</button>}>
          {orders.length === 0
            ? <EmptyState compact icon={ReceiptText} title="Aucune commande">Les votes apparaîtront ici dès que le public commencera à voter.</EmptyState>
            : <div className="tablewrap"><table className="table">
              <thead><tr><th>Date</th><th>Référence</th><th>Type</th><th className="num">Votes</th>{isOwner && <th className="num">Montant</th>}<th>Statut</th><th>Téléphone</th></tr></thead>
              <tbody>{orders.map((o) => (<tr key={o.reference}><td>{dateTime(o.createdAt)}</td><td><code>{o.reference}</code></td>
                <td><span className={`kind-chip ${o.kind}`}>{o.kind === 'paid' ? 'Payant' : 'Gratuit'}</span></td>
                <td className="num">{o.votesCount}</td>{isOwner && <td className="num">{o.kind === 'paid' ? xaf(o.totalXaf ?? 0) : '—'}</td>}
                <td><StatusPill tone={STATUS_TONE[o.status] ?? 'neutral'}>{STATUS[o.status] ?? o.status}</StatusPill></td><td>{o.voterPhoneMasked ?? '—'}</td></tr>))}</tbody></table></div>}
        </Panel>
      )}
    </section>
  );
}
