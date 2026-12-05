'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/client';

interface Stats {
  days: number; votesByDay: { day: string; paid: number; free: number }[]; ticketsByDay: { day: string; sold: number }[];
  ticketTypes: { id: string; name: string; capacity: number | null; isActive: boolean; sold: number; checkedIn: number }[];
  categories: { id: string; name: string; validVotes: number; participants: number }[];
  totals: { paidOrders: number; freeOrders: number; failedOrders: number; uniqueVoters: number; ticketOrders: number; checkedIn: number };
}
const n = (v: number) => v.toLocaleString('fr-FR');
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

/** Statistiques : volumes uniquement (aucun montant), votes et billets dans des tableaux séparés. */
export default function StatsTab({ contestId, showVotes, showTickets, showCategories }: { contestId: string; showVotes: boolean; showTickets: boolean; showCategories: boolean }) {
  const [days, setDays] = useState(30);
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => { setS(null); api<{ stats: Stats }>(`/contests/${contestId}/stats?days=${days}`).then((r) => setS(r.stats)).catch(() => undefined); }, [contestId, days]);
  if (!s) return <p className="muted">Chargement…</p>;
  const votesTotal = s.votesByDay.reduce((a, d) => a + d.paid + d.free, 0);
  const ticketsTotal = s.ticketsByDay.reduce((a, d) => a + d.sold, 0);
  const activeVoteDays = [...s.votesByDay].reverse().filter((d) => d.paid + d.free > 0);
  const activeTicketDays = [...s.ticketsByDay].reverse().filter((d) => d.sold > 0);
  return (
    <section>
      <div className="tabs" role="tablist" aria-label="Période">
        {[7, 30, 90].map((d) => <button key={d} type="button" role="tab" aria-selected={days === d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d} jours</button>)}
      </div>
      {showVotes && (
        <div className="panel">
          <h3>Votes</h3>
          <div className="stats">
            <div className="stat"><b>{n(votesTotal)}</b><span>votes valides sur {s.days} jours</span></div>
            <div className="stat"><b>{n(s.totals.uniqueVoters)}</b><span>votants distincts (total)</span></div>
            <div className="stat"><b>{n(s.totals.paidOrders)}</b><span>commandes payantes confirmées</span></div>
            <div className="stat"><b>{n(s.totals.freeOrders)}</b><span>votes gratuits confirmés</span></div>
            <div className="stat"><b>{n(s.totals.failedOrders)}</b><span>paiements échoués ou expirés</span></div>
          </div>
          <div className="tablewrap"><table className="table"><thead><tr><th>Jour</th><th className="num">Votes payants</th><th className="num">Votes gratuits</th></tr></thead>
            <tbody>{activeVoteDays.length === 0 && <tr><td colSpan={3} className="muted">Aucun vote sur la période.</td></tr>}
              {activeVoteDays.map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td className="num">{n(d.paid)}</td><td className="num">{n(d.free)}</td></tr>)}</tbody></table></div>
        </div>)}
      {showVotes && showCategories && s.categories.length > 0 && (
        <div className="panel">
          <h3>Votes par catégorie</h3>
          <div className="tablewrap"><table className="table"><thead><tr><th>Catégorie</th><th className="num">Participants</th><th className="num">Votes valides</th></tr></thead>
            <tbody>{s.categories.map((c) => <tr key={c.id}><td>{c.name}</td><td className="num">{n(c.participants)}</td><td className="num">{n(c.validVotes)}</td></tr>)}</tbody></table></div>
        </div>)}
      {showTickets && (
        <div className="panel">
          <h3>Billetterie</h3>
          <div className="stats">
            <div className="stat"><b>{n(ticketsTotal)}</b><span>billets vendus sur {s.days} jours</span></div>
            <div className="stat"><b>{n(s.totals.ticketOrders)}</b><span>commandes de billets confirmées</span></div>
            <div className="stat"><b>{n(s.totals.checkedIn)}</b><span>entrées contrôlées</span></div>
          </div>
          <div className="tablewrap"><table className="table"><thead><tr><th>Offre</th><th className="num">Vendus</th><th className="num">Capacité</th><th className="num">Entrées</th></tr></thead>
            <tbody>{s.ticketTypes.length === 0 && <tr><td colSpan={4} className="muted">Aucune offre de billets.</td></tr>}
              {s.ticketTypes.map((t) => <tr key={t.id} className={t.isActive ? '' : 'off'}><td>{t.name}</td><td className="num">{n(t.sold)}</td><td className="num">{t.capacity == null ? 'Illimitée' : n(t.capacity)}</td><td className="num">{n(t.checkedIn)}</td></tr>)}</tbody></table></div>
          <div className="tablewrap"><table className="table"><thead><tr><th>Jour</th><th className="num">Billets vendus</th></tr></thead>
            <tbody>{activeTicketDays.length === 0 && <tr><td colSpan={2} className="muted">Aucune vente sur la période.</td></tr>}
              {activeTicketDays.map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td className="num">{n(d.sold)}</td></tr>)}</tbody></table></div>
        </div>)}
      <p className="muted small">Les montants (recettes, commissions) sont dans la rubrique « Paiements ».</p>
    </section>
  );
}
