'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { AlertTriangle, BarChart3, CreditCard, Gift, Info, ScanLine, ShoppingBag, Tags, Ticket, Users, Vote } from 'lucide-react';
import { EmptyState, Panel, StatTile } from '../ui/Kit';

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
  if (!s) return <p className="muted" role="status">Chargement des statistiques…</p>;
  const votesTotal = s.votesByDay.reduce((a, d) => a + d.paid + d.free, 0);
  const ticketsTotal = s.ticketsByDay.reduce((a, d) => a + d.sold, 0);
  const activeVoteDays = [...s.votesByDay].reverse().filter((d) => d.paid + d.free > 0);
  const activeTicketDays = [...s.ticketsByDay].reverse().filter((d) => d.sold > 0);
  const vmax = Math.max(1, ...s.votesByDay.map((d) => d.paid + d.free));
  const tmax = Math.max(1, ...s.ticketsByDay.map((d) => d.sold));
  const cmax = Math.max(1, ...s.categories.map((c) => c.validVotes));
  return (
    <section className="stats-tab">
      <div className="vk-seg" role="tablist" aria-label="Période">
        {[7, 30, 90].map((d) => <button key={d} type="button" role="tab" aria-selected={days === d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d} jours</button>)}
      </div>
      {showVotes && (
        <Panel icon={Vote} tone="brand" title="Votes" description={`Sur les ${s.days} derniers jours, sauf mention « total ».`}>
          <div className="vk-stats">
            <StatTile icon={Vote} tone="brand" emphasis label="Votes valides" value={n(votesTotal)} hint={`sur ${s.days} jours`} />
            <StatTile icon={Users} tone="info" label="Votants distincts" value={n(s.totals.uniqueVoters)} hint="depuis le début" />
            <StatTile icon={CreditCard} tone="success" label="Commandes payantes" value={n(s.totals.paidOrders)} hint="confirmées" />
            <StatTile icon={Gift} tone="neutral" label="Votes gratuits" value={n(s.totals.freeOrders)} hint="confirmés" />
            <StatTile icon={AlertTriangle} tone={s.totals.failedOrders > 0 ? 'warning' : 'neutral'} label="Paiements non aboutis" value={n(s.totals.failedOrders)} hint="échoués ou expirés" />
          </div>
          {votesTotal === 0
            ? <EmptyState compact icon={BarChart3} title="Aucun vote sur la période">Le graphique jour par jour apparaîtra dès les premiers votes.</EmptyState>
            : <figure className="daybars" aria-label="Votes par jour">
                <div className="daybars-legend"><span><i className="is-paid" /> Payants</span><span><i className="is-free" /> Gratuits</span></div>
                <div className="daybars-plot" style={{ ['--cols' as string]: s.votesByDay.length }}>
                  {s.votesByDay.map((d) => <div key={d.day} className="daybars-col" title={`${dayLabel(d.day)} : ${n(d.paid)} payants, ${n(d.free)} gratuits`}>
                    <i className="is-free" style={{ height: `${(d.free / vmax) * 100}%` }} /><i className="is-paid" style={{ height: `${(d.paid / vmax) * 100}%` }} />
                  </div>)}
                </div>
                <figcaption><span>{dayLabel(s.votesByDay[0]?.day ?? '')}</span><span>Maximum : {n(vmax)} votes par jour</span><span>{dayLabel(s.votesByDay.at(-1)?.day ?? '')}</span></figcaption>
              </figure>}
          {activeVoteDays.length > 0 && <details className="stats-table"><summary>Voir les chiffres jour par jour</summary>
            <div className="tablewrap"><table className="table"><thead><tr><th>Jour</th><th className="num">Votes payants</th><th className="num">Votes gratuits</th></tr></thead>
              <tbody>{activeVoteDays.map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td className="num">{n(d.paid)}</td><td className="num">{n(d.free)}</td></tr>)}</tbody></table></div></details>}
        </Panel>)}
      {showVotes && showCategories && s.categories.length > 0 && (
        <Panel icon={Tags} tone="info" title="Votes par catégorie">
          <ul className="hbars">{s.categories.map((c) => <li key={c.id}>
            <span className="hbars-label">{c.name}<small>{n(c.participants)} participant{c.participants > 1 ? 's' : ''}</small></span>
            <span className="hbars-track" aria-hidden="true"><i style={{ width: `${(c.validVotes / cmax) * 100}%` }} /></span>
            <b>{n(c.validVotes)}</b></li>)}</ul>
        </Panel>)}
      {showTickets && (
        <Panel icon={Ticket} tone="success" title="Billetterie" description={`Ventes sur les ${s.days} derniers jours.`}>
          <div className="vk-stats">
            <StatTile icon={Ticket} tone="success" emphasis label="Billets vendus" value={n(ticketsTotal)} hint={`sur ${s.days} jours`} />
            <StatTile icon={ShoppingBag} tone="info" label="Commandes de billets" value={n(s.totals.ticketOrders)} hint="confirmées" />
            <StatTile icon={ScanLine} tone="neutral" label="Entrées contrôlées" value={n(s.totals.checkedIn)} hint="billets scannés" />
          </div>
          {s.ticketTypes.length === 0
            ? <EmptyState compact icon={Ticket} title="Aucune offre de billets">Crée une offre dans la rubrique Billetterie pour suivre les ventes ici.</EmptyState>
            : <ul className="hbars is-capacity">{s.ticketTypes.map((t) => {
                const ref = t.capacity ?? Math.max(1, ...s.ticketTypes.map((x) => x.sold));
                return <li key={t.id} className={t.isActive ? '' : 'off'}>
                  <span className="hbars-label">{t.name}<small>{t.capacity == null ? 'Capacité illimitée' : `${n(t.capacity)} places`} · {n(t.checkedIn)} entrée{t.checkedIn > 1 ? 's' : ''}</small></span>
                  <span className="hbars-track" aria-hidden="true"><i style={{ width: `${Math.min(100, (t.sold / ref) * 100)}%` }} /></span>
                  <b>{n(t.sold)}{t.capacity != null && <small> / {n(t.capacity)}</small>}</b></li>;
              })}</ul>}
          {ticketsTotal > 0 && <figure className="daybars is-tickets" aria-label="Billets vendus par jour">
            <div className="daybars-plot" style={{ ['--cols' as string]: s.ticketsByDay.length }}>
              {s.ticketsByDay.map((d) => <div key={d.day} className="daybars-col" title={`${dayLabel(d.day)} : ${n(d.sold)} billets`}><i className="is-paid" style={{ height: `${(d.sold / tmax) * 100}%` }} /></div>)}
            </div>
            <figcaption><span>{dayLabel(s.ticketsByDay[0]?.day ?? '')}</span><span>Maximum : {n(tmax)} billets par jour</span><span>{dayLabel(s.ticketsByDay.at(-1)?.day ?? '')}</span></figcaption>
          </figure>}
          {activeTicketDays.length > 0 && <details className="stats-table"><summary>Voir les ventes jour par jour</summary>
            <div className="tablewrap"><table className="table"><thead><tr><th>Jour</th><th className="num">Billets vendus</th></tr></thead>
              <tbody>{activeTicketDays.map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td className="num">{n(d.sold)}</td></tr>)}</tbody></table></div></details>}
        </Panel>)}
      <p className="vk-note"><Info size={15} aria-hidden="true" /><span>Les montants (recettes, commissions) sont dans la rubrique « Paiements ».</span></p>
    </section>
  );
}
