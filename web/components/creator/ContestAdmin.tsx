'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Activity, Armchair, BarChart3, CalendarDays, CheckCircle2, ChevronRight, Circle, Clock, CreditCard, Gift, LayoutDashboard, LayoutTemplate, ListChecks, PenSquare, Power, ScanLine,
  Settings, Share2, ShieldAlert, Ticket, Trophy, Users, Vote, Wallet, Zap, type LucideIcon } from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import { IconTile, Panel, StatTile, StatusPill, useConfirm } from '../ui/Kit';
import { paperOf } from '../../lib/events-ui';
import { groupsFromRows, isByCategory } from '../../lib/ranking';
import { eventDateText, eventInfoOf, eventModules, eventTypeName, isTicketingOnly, participantsLabel, publicUrls, publishChecklist, ROLE_LABEL, STATUS_LABEL, VOTE_TYPE_LABEL, xaf,
  type Dashboard, type MyCandidate, type MyContest, type Role } from '../../lib/creator';
import CandidatesTab from './CandidatesTab';
import SettingsTab from './SettingsTab';
import VotesTab from './VotesTab';
import TicketsTab from './TicketsTab';
import PacksPanel from './PacksPanel';
import PaymentsTab from './PaymentsTab';
import StatsTab from './StatsTab';
import SiteTab from './SiteTab';
import ParamsTab from './ParamsTab';

export type Tab = 'overview' | 'info' | 'participants' | 'votes' | 'results' | 'tickets' | 'site' | 'payments' | 'stats' | 'settings';
type TabDef = { key: Tab; label: string; hint: string; icon: LucideIcon };

/**
 * Rubriques de l'espace de gestion (phase 6). N'affiche que celles qui ont un sens pour le type d'événement
 * (modules du type) et les options activées ; « Paiements » est réservé au propriétaire (l'API le vérifie aussi).
 */
export function tabsFor(contest: MyContest, role: Role): TabDef[] {
  const mods = eventModules(contest);
  const voting = mods.has('voting');
  const ticketing = mods.has('ticketing') || !!contest.ticketingEnabled;
  const money = (voting && contest.voteType !== 'free') || ticketing;
  const all: (TabDef & { show: boolean })[] = [
    { key: 'overview', label: 'Vue d’ensemble', hint: 'Activité et état de l’événement', icon: LayoutDashboard, show: true },
    { key: 'info', label: 'Informations générales', hint: isTicketingOnly(contest) ? 'Date, lieu et présentation' : 'Identité, textes et règles', icon: PenSquare, show: true },
    { key: 'participants', label: participantsLabel(contest), hint: 'Profils et participation', icon: Users, show: mods.has('participants') || voting },
    { key: 'votes', label: 'Votes', hint: 'Commandes et packs', icon: Vote, show: voting },
    { key: 'results', label: 'Résultats', hint: 'Classement', icon: Trophy, show: voting },
    { key: 'tickets', label: 'Billetterie', hint: 'Offres, ventes et accès', icon: Ticket, show: ticketing },
    { key: 'payments', label: 'Paiements', hint: 'Revenus, commissions, solde', icon: Wallet, show: role === 'owner' && money },
    { key: 'stats', label: 'Statistiques', hint: 'Évolution et répartition', icon: BarChart3, show: voting || ticketing },
    // Facultatif : la page standard de l'événement est prête sans rien concevoir ; le mini-site est une option.
    { key: 'site', label: 'Apparence', hint: 'Thème, couleurs et sections de la page', icon: LayoutTemplate, show: true },
    { key: 'settings', label: 'Paramètres', hint: 'Type, équipe et accès', icon: Settings, show: true },
  ];
  if (isTicketingOnly(contest)) {
    // Billetterie seule : la billetterie passe juste après la vue d'ensemble.
    const tk = all.findIndex((t) => t.key === 'tickets');
    all.splice(1, 0, ...all.splice(tk, 1));
  }
  return all.filter((t) => t.show).map(({ show: _show, ...t }) => t);
}

type TicketSummary = { sold: number; checkedIn: number; remaining: number | null; ordersPending: number; buyers: number; grossXaf?: number; commissionXaf?: number; netXaf?: number };
type RankRow = { candidateId: string; number: number; name: string; validVotes: number; rank: number; isActive: boolean; categoryId?: string | null; categoryName?: string | null; categorySortOrder?: number | null; categoryRank?: number | null };
type DayPoint = { day: string; value: number };

const fmt = (v: number | undefined | null) => (v ?? 0).toLocaleString('fr-FR');
const dayShort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** 14 derniers jours, complétés par des zéros (l'API ne renvoie que les jours avec activité). */
function lastDays(points: Record<string, number>, n = 14): DayPoint[] {
  const out: DayPoint[] = [];
  // Jours comptés à l'heure de Douala, comme l'API.
  const [y, m, dd] = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Douala' }).split('-').map(Number) as [number, number, number];
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(Date.UTC(y, m - 1, dd - k)).toISOString().slice(0, 10);
    out.push({ day: d, value: points[d] ?? 0 });
  }
  return out;
}

/** Barres d'activité (une seule série) : info-bulle au survol, tableau lisible par les lecteurs d'écran. */
function ActivityBars({ points, unit }: { points: DayPoint[]; unit: string }) {
  const max = Math.max(1, ...points.map((p) => p.value));
  const total = points.reduce((a, p) => a + p.value, 0);
  return (
    <figure className="vk-activity">
      <div className="vk-activity-bars" aria-hidden="true">
        {points.map((p) => (
          <div key={p.day} className="vk-activity-col" data-tip={`${dayShort(p.day)} : ${fmt(p.value)} ${unit}`}>
            <span className="vk-activity-bar" style={{ height: `${p.value ? Math.max(4, (p.value / max) * 100) : 0}%` }} />
          </div>
        ))}
      </div>
      <figcaption className="vk-activity-axis"><span>{dayShort(points[0]!.day)}</span><span>{fmt(total)} {unit} sur 14 jours</span><span>{dayShort(points.at(-1)!.day)}</span></figcaption>
      <table className="sr-only"><caption>{unit} par jour</caption><tbody>{points.map((p) => <tr key={p.day}><th scope="row">{dayShort(p.day)}</th><td>{p.value}</td></tr>)}</tbody></table>
    </figure>
  );
}

export function Overview({ contest, candidates, role, reload, goTo }: { contest: MyContest; candidates: MyCandidate[]; role: Role; reload: () => Promise<void>; goTo: (t: Tab) => void }) {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelInfo, setCancelInfo] = useState<string | null>(null);
  const [ranking, setRanking] = useState<RankRow[] | null>(null);
  const [activity, setActivity] = useState<DayPoint[] | null>(null);
  const { confirm, dialog } = useConfirm();
  const isOwner = role === 'owner';
  const canEdit = role === 'owner' || role === 'manager';
  const urls = publicUrls(contest.slug);
  const checklist = publishChecklist(contest, candidates.filter((c) => c.isActive).length);
  const ticketingOnly = isTicketingOnly(contest);
  const mods = eventModules(contest);
  const voting = mods.has('voting') && !ticketingOnly;
  const ticketing = mods.has('ticketing') || !!contest.ticketingEnabled;
  const [tk, setTk] = useState<TicketSummary | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      const jobs: Promise<unknown>[] = [
        ticketingOnly
          ? api<{ summary: TicketSummary }>(`/contests/${contest.id}/ticketing/summary`).then((r) => { if (alive) setTk(r.summary); })
          : api<{ dashboard: Dashboard }>(`/contests/${contest.id}/dashboard`).then((r) => { if (alive) setDash(r.dashboard); }),
        api<{ stats: { votesByDay: { day: string; paid: number; free: number }[]; ticketsByDay: { day: string; sold: number }[] } }>(`/contests/${contest.id}/stats?days=14`)
          .then((r) => {
            if (!alive) return;
            const m: Record<string, number> = {};
            if (ticketingOnly) for (const d of r.stats.ticketsByDay) m[d.day.slice(0, 10)] = d.sold;
            else for (const d of r.stats.votesByDay) m[d.day.slice(0, 10)] = d.paid + d.free;
            setActivity(lastDays(m));
          }),
      ];
      if (!ticketingOnly && voting) jobs.push(api<{ results: RankRow[] }>(`/contests/${contest.id}/results`).then((r) => { if (alive) setRanking(r.results); }));
      return Promise.all(jobs.map((j) => j.catch(() => undefined)));
    };
    load(); const id = setInterval(load, 20_000);
    return () => { alive = false; clearInterval(id); };
  }, [contest.id, contest.status, ticketingOnly, voting]);

  const act = async (action: string, ask?: { title: string; message: string; label: string; danger?: boolean }) => {
    if (ask && !(await confirm({ title: ask.title, message: ask.message, confirmLabel: ask.label, danger: ask.danger }))) return;
    setBusy(true); setError(null);
    try { await api(`/contests/${contest.id}/actions/${action}`, { method: 'POST', body: {} }); await reload(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  };
  // Audit point 8 : annulation définitive (ventes arrêtées, billets payés remboursés par VOTALLY).
  const cancelEvent = async () => {
    const reason = cancelReason.trim();
    if (reason.length < 3) { setError('Indique la raison de l’annulation (elle est affichée aux acheteurs).'); return; }
    if (!(await confirm({ title: 'Annuler définitivement l’événement ?', confirmLabel: 'Annuler l’événement', danger: true,
      message: 'La vente de billets et les votes s’arrêtent tout de suite. Chaque billet payé sera remboursé à son acheteur, et les retraits de cet événement sont bloqués jusqu’à la fin des remboursements. Cette action ne peut pas être annulée.' }))) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ ticketPaymentsToRefund: number }>(`/contests/${contest.id}/cancel`, { method: 'POST', body: { reason } });
      setCancelOpen(false); setCancelReason('');
      setCancelInfo(r.ticketPaymentsToRefund > 0 ? `${r.ticketPaymentsToRefund} commande(s) de billets seront remboursées par l’équipe VOTALLY.` : 'Aucun billet payé à rembourser.');
      await reload();
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  };
  const copy = async (key: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(key); } catch { window.prompt('Copie ce lien', text); } };
  const done = checklist.filter((c) => c.ok).length;
  const pLabel = participantsLabel(contest);
  const top = (ranking ?? []).filter((r) => r.isActive !== false).slice(0, 5);
  // Plusieurs catégories : le meneur de chaque catégorie, pas un classement unique (lib/ranking).
  const rankGroups = groupsFromRows((ranking ?? []).filter((r) => r.isActive !== false));
  const byCategory = isByCategory(rankGroups);
  const topMax = Math.max(1, ...top.map((r) => r.validVotes));

  const shortcuts: { key: string; icon: LucideIcon; label: string; hint: string; onClick?: () => void; href?: string; show: boolean }[] = [
    { key: 'participants', icon: Users, label: pLabel, hint: 'Ajouter, modifier, affiches', onClick: () => goTo('participants'), show: !ticketingOnly && canEdit },
    { key: 'votes', icon: Vote, label: 'Votes et packs', hint: 'Commandes, packs de votes', onClick: () => goTo('votes'), show: voting },
    { key: 'tickets', icon: Ticket, label: 'Billetterie', hint: 'Offres, ventes, contrôle', onClick: () => goTo('tickets'), show: ticketing },
    { key: 'site', icon: LayoutTemplate, label: 'Apparence', hint: contest.sitePublished ? 'Publiée · modifier' : 'Facultatif', href: canEdit ? `/espace/${contest.id}/site` : undefined, onClick: canEdit ? undefined : () => goTo('site'), show: true },
    { key: 'stats', icon: BarChart3, label: 'Statistiques', hint: 'Évolution et répartition', onClick: () => goTo('stats'), show: voting || ticketing },
    { key: 'info', icon: PenSquare, label: 'Informations', hint: 'Identité, textes, règles', onClick: () => goTo('info'), show: canEdit },
  ];

  return (
    <section className="contest-overview vk-overview">
      {dialog}
      {contest.status === 'draft' && (
        <Panel icon={ListChecks} tone="info" kicker="Préparation" title="Prêt à être publié ?" description="Vérifie ces éléments avant d’ouvrir ton événement au public."
          actions={<span className="vk-progress-label">{done} / {checklist.length}</span>}>
          <div className="vk-progress" aria-hidden="true"><span style={{ width: `${(done / Math.max(1, checklist.length)) * 100}%` }} /></div>
          <ul className="vk-checklist">{checklist.map((c) => <li key={c.label} className={c.ok ? 'ok' : 'todo'}>{c.ok ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}<span>{c.label}</span></li>)}</ul>
          <div className="contest-inline-actions">
            {ticketingOnly ? <button type="button" className="btn btn-link" onClick={() => goTo('tickets')}>Gérer la billetterie</button>
              : <button type="button" className="btn btn-link" onClick={() => goTo('participants')}>Gérer les candidats</button>}
            <button type="button" className="btn btn-link" onClick={() => goTo('info')}>Compléter les informations</button>
            {isOwner && <button type="button" className="btn btn-primary" disabled={busy || !checklist.every((c) => c.ok)} onClick={() => act('activate')}>{busy ? 'Publication…' : 'Publier l’événement'}</button>}
          </div>
        </Panel>
      )}

      <div className="contest-section-title"><div><span className="contest-kicker">Performance</span><h3>Indicateurs de l’événement</h3></div><span className="contest-live-note"><i /> Actualisation automatique</span></div>
      {ticketingOnly ? (
        <div className="vk-stats">
          <StatTile icon={Ticket} tone="brand" label="Billets vendus" value={tk ? fmt(tk.sold) : '…'} hint={tk ? `${fmt(tk.buyers)} acheteur(s)` : 'Commandes confirmées'} />
          <StatTile icon={Armchair} label="Places restantes" value={tk ? (tk.remaining == null ? 'Illimitées' : fmt(tk.remaining)) : '…'} hint="Toutes offres confondues" />
          <StatTile icon={ScanLine} tone="success" label="Entrées contrôlées" value={tk ? fmt(tk.checkedIn) : '…'} hint="Billets scannés à l’entrée" />
          <StatTile icon={Clock} tone="warning" label="Paiements en attente" value={tk ? fmt(tk.ordersPending) : '…'} hint="Commandes à confirmer" />
          {isOwner && tk?.netXaf !== undefined && <StatTile icon={Wallet} emphasis label="Recettes nettes" value={xaf(tk.netXaf)} hint="Billets confirmés" />}
        </div>
      ) : (
        <div className="vk-stats">
          <StatTile icon={Vote} tone="brand" label="Votes valides" value={dash ? fmt(dash.validVotes) : '…'} hint="Total comptabilisé" />
          <StatTile icon={CreditCard} label="Votes payants" value={dash ? fmt(dash.paidVotes) : '…'} hint="Contributions payées" />
          <StatTile icon={Gift} label="Votes gratuits" value={dash ? fmt(dash.freeVotes) : '…'} hint="Participations gratuites" />
          <StatTile icon={Clock} tone="warning" label="Paiements en attente" value={dash ? fmt(dash.pendingOrders) : '…'} hint="Commandes à confirmer" />
          {isOwner && dash?.balanceXaf !== undefined && contest.voteType !== 'free' && <StatTile icon={Wallet} emphasis label="Solde de l’événement" value={xaf(dash.balanceXaf)} hint="Votes et billets" />}
        </div>
      )}
      {!!dash?.openFraudFlags && <p className="vk-alert" role="alert"><ShieldAlert size={18} aria-hidden="true" />{dash.openFraudFlags} alerte(s) de fraude à examiner.</p>}

      <div className="vk-overview-grid">
        {activity && (
          <Panel icon={Activity} title={ticketingOnly ? 'Billets vendus par jour' : 'Votes par jour'} description="Les 14 derniers jours.">
            <ActivityBars points={activity} unit={ticketingOnly ? 'billets' : 'votes'} />
          </Panel>
        )}
        {voting && (
          <Panel icon={Trophy} title="Classement en direct" description={byCategory ? `En tête de chacune des ${rankGroups.length} catégories` : top.length ? `Les ${top.length} premiers` : undefined}
            actions={<button type="button" className="btn btn-ghost sm" onClick={() => goTo('results')}>Tout voir</button>}>
            {ranking === null ? <p className="muted">Chargement…</p> : byCategory
              ? (rankGroups.every((g) => g.results.every((r) => r.validVotes === 0))
                ? <p className="vk-empty-line">Aucun vote pour l’instant. Partage le lien de l’événement pour lancer la compétition.</p>
                : <ul className="vk-rank vk-rank-cats">{rankGroups.map((g) => { const lead = g.results[0]!; return (
                  <li key={g.key}><span className="vk-rank-cat">{g.name}</span><span className="vk-rank-name">{lead.validVotes > 0 ? lead.name : 'Aucun vote'}{lead.validVotes > 0 && <small>N° {lead.number}</small>}</span><b>{fmt(lead.validVotes)}</b></li>); })}</ul>)
              : top.length === 0 || top.every((r) => r.validVotes === 0)
              ? <p className="vk-empty-line">Aucun vote pour l’instant. Partage le lien de l’événement pour lancer la compétition.</p>
              : <ol className="vk-rank">{top.map((r) => (
                <li key={r.candidateId}><span className="vk-rank-pos">{r.rank}</span><span className="vk-rank-name">{r.name}<small>N° {r.number}</small></span>
                  <span className="vk-rank-bar" aria-hidden="true"><i style={{ width: `${(r.validVotes / topMax) * 100}%` }} /></span><b>{fmt(r.validVotes)}</b></li>))}</ol>}
          </Panel>
        )}
      </div>

      <Panel icon={Zap} title="Raccourcis">
        <div className="vk-shortcuts">
          {shortcuts.filter((x) => x.show).map((x) => {
            const inner = <><IconTile icon={x.icon} /><span><b>{x.label}</b><small>{x.hint}</small></span><ChevronRight size={16} aria-hidden="true" /></>;
            return x.href ? <Link key={x.key} className="vk-shortcut" href={x.href}>{inner}</Link> : <button key={x.key} type="button" className="vk-shortcut" onClick={x.onClick}>{inner}</button>;
          })}
        </div>
      </Panel>

      {contest.status !== 'draft' && (
        <Panel icon={Share2} kicker="Visibilité" title="Adresse publique" description={ticketingOnly ? 'Partage ces liens pour vendre tes billets.' : 'Partage ces liens pour permettre au public de participer.'}>
          {([...(urls.subdomain ? [['sub', 'Adresse personnalisée', urls.subdomain]] : []), ['path', 'Lien direct', urls.path]] as [string, string, string][]).map(([k, label, u]) => (
            <div className="linkrow contest-linkrow" key={k}><label>{label}</label><input className="input" readOnly value={u} onFocus={(e) => e.target.select()} aria-label={label} />
              <button type="button" className="btn btn-outline sm" onClick={() => copy(k, u)}>{copied === k ? 'Copié' : 'Copier'}</button>
              <a className="btn btn-ghost sm" href={u} target="_blank" rel="noopener noreferrer">Ouvrir</a></div>))}
          <a className="btn btn-wa sm contest-whatsapp" target="_blank" rel="noopener noreferrer"
             href={`https://wa.me/?text=${encodeURIComponent(ticketingOnly ? `Réserve tes billets pour « ${contest.name} » : ${urls.best}` : `Vote sur « ${contest.name} » : ${urls.best}`)}`}>Partager sur WhatsApp</a>
        </Panel>
      )}

      {contest.cancelledAt && (
        <div className="vk-banner is-danger" role="status">
          <strong>Événement annulé le {new Date(contest.cancelledAt).toLocaleDateString('fr-FR')}.</strong>{' '}
          {contest.cancellationReason ? `Raison : ${contest.cancellationReason}. ` : ''}
          Les billets payés sont remboursés aux acheteurs par l’équipe VOTALLY{contest.payoutFrozenAt ? ' ; les retraits de cet événement restent bloqués jusqu’à la fin des remboursements.' : '.'}
          {cancelInfo && <> {cancelInfo}</>}
        </div>
      )}

      {isOwner && contest.status !== 'draft' && contest.status !== 'archived' && (
        <Panel icon={Power} kicker="Actions" title="Cycle de vie de l’événement" description={ticketingOnly ? 'Les actions disponibles dépendent de son statut actuel.'
          : contest.ticketingEnabled ? 'La pause et la clôture concernent les votes : la billetterie reste ouverte jusqu’à la fin du jour de l’événement.' : 'Les votes se ferment tout seuls à la date de fin. Tu peux aussi les arrêter avant.'}>
          <div className="actions contest-inline-actions">
            {contest.status === 'active' && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => act('pause', { title: ticketingOnly ? 'Suspendre l’événement ?' : 'Mettre les votes en pause ?', label: 'Suspendre',
              message: ticketingOnly ? 'La vente de billets sera interrompue jusqu’à la reprise. Les billets vendus restent valables.' : `Les votes seront interrompus jusqu’à la reprise. Les votes déjà comptés sont conservés.${contest.ticketingEnabled ? ' La vente de billets continue.' : ''}` })}>{ticketingOnly ? 'Mettre en pause' : 'Mettre les votes en pause'}</button>}
            {contest.status === 'paused' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act('resume')}>Reprendre</button>}
            {(contest.status === 'active' || contest.status === 'paused') &&
              <button type="button" className="btn btn-ghost danger" disabled={busy} onClick={() => act('close', { title: 'Clôturer l’événement ?', label: 'Clôturer définitivement', danger: true,
                message: ticketingOnly ? 'La vente de billets sera arrêtée définitivement (les billets vendus restent valables).' : `Les votes seront bloqués définitivement. Cette action ne peut pas être annulée.${contest.ticketingEnabled ? ' La vente de billets continue jusqu’à la fin du jour de l’événement.' : ''}` })}>{ticketingOnly ? 'Clôturer' : 'Clôturer les votes'}</button>}
            {contest.status === 'closed' && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => act('archive', { title: 'Archiver cet événement ?', label: 'Archiver', message: 'Il restera consultable dans « Mes événements », rangé avec les événements terminés.' })}>Archiver</button>}
            {!contest.cancelledAt && !cancelOpen && <button type="button" className="btn btn-ghost danger" disabled={busy} onClick={() => setCancelOpen(true)}>Annuler l’événement</button>}
          </div>
          {!contest.cancelledAt && cancelOpen && (
            <div className="contest-cancel-form">
              <label className="field-label" htmlFor="cancel-reason">Raison de l’annulation (visible par les acheteurs)</label>
              <textarea id="cancel-reason" className="input" rows={2} maxLength={500} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Ex. : salle indisponible, événement reporté sans date" />
              <p className="muted small">Les billets payés seront remboursés aux acheteurs. Les retraits de cet événement seront bloqués jusqu’à la fin des remboursements.</p>
              <div className="actions contest-inline-actions">
                <button type="button" className="btn btn-ghost danger" disabled={busy} onClick={cancelEvent}>Confirmer l’annulation</button>
                <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setCancelOpen(false); setCancelReason(''); }}>Ne pas annuler</button>
              </div>
            </div>
          )}
        </Panel>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {isOwner && ticketingOnly && tk?.grossXaf !== undefined && (
        <Panel icon={Wallet} kicker="Suivi financier" title="Recettes des billets" description="Billets payés et confirmés. Le détail des commandes est dans « Paiements ».">
          <dl className="totals contest-finance-totals">
            <div><dt>Billets vendus (hors frais)</dt><dd>{xaf(tk.grossXaf)}</dd></div>
            <div><dt>Commission VOTALLY sur les billets</dt><dd>− {xaf(tk.commissionXaf)}</dd></div>
            <div className="grand"><dt>Net des billets</dt><dd>{xaf(tk.netXaf)}</dd></div>
          </dl>
          <p className="muted small">Les frais de transaction sont payés par les acheteurs en plus du prix des billets. Les retraits (Mobile Money) sont possibles à tout moment dès 5 000 FCFA, une fois ton identité vérifiée.</p>
          <div className="actions"><button type="button" className="btn btn-outline sm" onClick={() => goTo('payments')}>Voir les paiements</button>
            <Link href="/espace/finances" className="btn btn-ghost sm">Mes finances et retraits</Link></div>
        </Panel>
      )}

      {isOwner && dash && contest.voteType !== 'free' && (
        <Panel icon={Wallet} kicker="Suivi financier" title="Recettes des votes" description="Vue synthétique des votes payés. Le détail (votes et billets séparés) est dans « Paiements ».">
          <dl className="totals contest-finance-totals">
            <div><dt>Votes payés (hors frais)</dt><dd>{xaf(dash.grossXaf)}</dd></div>
            <div><dt>Commission VOTALLY sur les votes</dt><dd>− {xaf(dash.commissionXaf)}</dd></div>
            <div><dt>Net des votes</dt><dd>{xaf(dash.netXaf)}</dd></div>
            <div className="grand"><dt>Solde de l’événement (votes et billets)</dt><dd>{xaf(dash.balanceXaf)}</dd></div>
          </dl>
          <p className="muted small">Les frais de transaction sont payés par les votants en plus du prix des votes. Les retraits (Mobile Money) sont possibles à tout moment dès 5 000 FCFA, une fois ton identité vérifiée.</p>
          <div className="actions"><button type="button" className="btn btn-outline sm" onClick={() => goTo('payments')}>Voir les paiements</button>
            <Link href="/espace/finances" className="btn btn-ghost sm">Mes finances et retraits</Link></div>
        </Panel>
      )}
    </section>
  );
}

export default function ContestAdmin({ id }: { id: string }) {
  const [contest, setContest] = useState<MyContest | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [cands, setCands] = useState<MyCandidate[]>([]);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');

  const reload = useCallback(async () => {
    try {
      const [c, k] = await Promise.all([api<{ contest: MyContest; myRole: Role }>(`/contests/${id}`), api<{ candidates: MyCandidate[] }>(`/contests/${id}/candidates`)]);
      setContest(c.contest); setRole(c.myRole); setCands(k.candidates);
    } catch (e) { if (e instanceof ApiError && e.status === 404) setMissing(true); }
  }, [id]);
  useEffect(() => { reload(); }, [reload]);
  // Arrivée depuis la création : « ?onglet=billetterie » ouvre la billetterie, « ?publie=1 » affiche un message de succès.
  const [justPublished, setJustPublished] = useState(false);
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('onglet') === 'billetterie') setTab('tickets');
    if (qs.get('publie') === '1') setJustPublished(true);
  }, []);

  if (missing) return <div className="panel center"><h2>Événement introuvable</h2><Link href="/espace" className="btn btn-primary">Retour à mes événements</Link></div>;
  if (!contest || !role) return <div className="contest-loading"><span className="organizer-spinner" /><p>Chargement de l’espace de l’événement…</p></div>;
  const canEdit = role === 'owner' || role === 'manager';
  const activeCount = cands.filter((c) => c.isActive).length;
  const tabs = tabsFor(contest, role);
  const currentTab = tabs.find((item) => item.key === tab) ?? tabs[0]!;

  return (
    <div className="contest-admin">
      <Link href="/espace" className="contest-back">← <span>Retour à mes événements</span></Link>
      {justPublished && contest.status === 'active' && <div className="published-banner" role="status">
        <strong>Ton événement est en ligne.</strong>
        <span>Partage le lien de la page, puis l’affiche de chaque {participantsLabel(contest, false).toLowerCase()} depuis la rubrique « {participantsLabel(contest)} » : chacun peut faire campagne avec son QR code.</span>
        <a className="btn btn-primary sm" href={publicUrls(contest.slug).best} target="_blank" rel="noreferrer">Voir la page</a>
        <button type="button" className="btn btn-ghost sm" onClick={() => setTab('participants')}>Affiches des {participantsLabel(contest).toLowerCase()}</button>
      </div>}
      <header className={`contest-hero paper-${paperOf(contest.eventType)}`}>
        <div className="contest-hero-copy">
          <span className="contest-kicker">{eventTypeName(contest)}</span>
          <div className="contest-title-line"><h1>{contest.name}</h1><StatusPill tone={contest.status === 'active' ? 'success' : contest.status === 'paused' ? 'warning' : contest.status === 'draft' ? 'info' : 'neutral'}>{contest.status === 'draft' ? 'En préparation' : contest.status === 'paused' ? 'Suspendu' : STATUS_LABEL[contest.status]}</StatusPill></div>
          <p>{contest.description || (isTicketingOnly(contest) ? 'Pilote ta billetterie, suis les ventes et contrôle les entrées depuis cet espace.' : 'Pilote ton événement, suis les participations et configure son fonctionnement depuis cet espace.')}</p>
          {contest.moderationHiddenAt && <p className="error small" role="alert">Événement masqué par la modération VOTALLY : {contest.moderationReason}</p>}
          <div className="contest-meta"><span>{eventTypeName(contest)}</span>{isTicketingOnly(contest) && <span>Billetterie seule</span>}{eventModules(contest).has('voting') && <span>{VOTE_TYPE_LABEL[contest.voteType]}{contest.voteType !== 'free' && ` · ${xaf(contest.votePriceXaf)} / vote`}</span>}{contest.categoryLabel && <span>{contest.categoryLabel}</span>}<span>Ton rôle : {ROLE_LABEL[role]}</span><span>{contest.visibility === 'public' ? 'Événement public' : 'Événement privé'}</span></div>
        </div>
        <div className="contest-hero-links">
          {contest.status !== 'draft' && contest.status !== 'archived'
            ? <a className="vt-btn vt-btn-primary vt-btn-sm" href={`/${contest.slug}`} target="_blank" rel="noreferrer">Voir la page publique</a>
            : <span className="contest-hero-hint">{contest.status === 'draft' ? 'Page publique visible après publication' : 'Événement archivé'}</span>}
          {contest.sitePublished && <a className="vt-btn vt-btn-inverse vt-btn-sm" href={`/espace/${contest.id}/site`}>Modifier l’apparence</a>}
        </div>
      </header>

      {isTicketingOnly(contest) ? (
      <div className="contest-quick-stats is-iconic">
        <QuickStat icon={Ticket} tone="info" label="Format" value="Billetterie seule" />
        <QuickStat icon={ListChecks} tone="brand" label="Offres actives" value={contest.activeTicketTypes ?? 0} />
        <QuickStat icon={Power} tone={contest.ticketingEnabled ? 'success' : 'neutral'} label="Billetterie" value={contest.ticketingEnabled ? 'Ouverte' : 'Fermée'} />
        <QuickStat icon={CalendarDays} tone="warning" label="Date de l’événement" value={eventDateText(eventInfoOf(contest)) ?? 'Non définie'} />
      </div>
      ) : (
      <div className="contest-quick-stats is-iconic">
        <QuickStat icon={Users} tone="brand" label={`${participantsLabel(contest)} actifs`} value={<>{activeCount}<small> / {cands.length}</small></>} />
        <QuickStat icon={eventModules(contest).has('voting') && contest.voteType === 'free' ? Gift : CreditCard} tone="success" label="Vote" value={contest.voteType === 'free' ? 'Gratuit' : `${xaf(contest.votePriceXaf)}`} />
        <QuickStat icon={Ticket} tone={contest.ticketingEnabled ? 'info' : 'neutral'} label="Billetterie" value={contest.ticketingEnabled ? 'Activée' : 'Désactivée'} />
        <QuickStat icon={Clock} tone="warning" label="Fin des votes" value={contest.endsAt ? new Date(contest.endsAt).toLocaleDateString('fr-FR', { timeZone: 'Africa/Douala', day: 'numeric', month: 'long', year: 'numeric' }) : 'Non définie'} />
      </div>
      )}

      <div className="contest-workspace">
        <nav className="contest-sidebar" aria-label="Navigation de l’événement">
          <span className="contest-sidebar-label">Gestion de l’événement</span>
          {tabs.map((item) => <button key={item.key} type="button" className={tab === item.key ? 'active' : ''} onClick={() => { setTab(item.key); reload(); }} aria-current={tab === item.key ? 'page' : undefined}>
            <span className="contest-tab-icon"><item.icon size={17} aria-hidden="true" /></span><span className="contest-tab-copy"><strong>{item.label}</strong><small>{item.hint}</small></span><span className="contest-tab-arrow"><ChevronRight size={16} aria-hidden="true" /></span>
          </button>)}
          <div className="contest-sidebar-foot"><span className="contest-sidebar-dot" /> Espace sécurisé</div>
        </nav>
        <main className="contest-content">
          <div className="contest-content-heading"><div><span className="contest-kicker">Gestion</span><h2>{currentTab.label}</h2><p>{currentTab.hint}</p></div><span className="contest-role-chip">{ROLE_LABEL[role]}</span></div>
          {currentTab.key === 'overview' && <Overview contest={contest} candidates={cands} role={role} reload={reload} goTo={(t) => { setTab(t); reload(); }} />}
          {currentTab.key === 'info' && <SettingsTab contest={contest} canEdit={canEdit} isOwner={role === 'owner'} reload={reload} />}
          {currentTab.key === 'participants' && <CandidatesTab contest={contest} candidates={cands} canEdit={canEdit} reload={reload} />}
          {currentTab.key === 'votes' && <>{contest.voteType !== 'free' && canEdit && <PacksPanel contest={contest} isOwner={role === 'owner'} />}<VotesTab contestId={contest.id} canSeeOrders={canEdit} isOwner={role === 'owner'} show="orders" /></>}
          {currentTab.key === 'results' && <VotesTab contestId={contest.id} canSeeOrders={canEdit} isOwner={role === 'owner'} show="ranking" />}
          {currentTab.key === 'tickets' && <TicketsTab contestId={contest.id} canEdit={canEdit} isOwner={role === 'owner'} ticketingOnly={isTicketingOnly(contest)} onChange={() => { reload(); }} />}
          {currentTab.key === 'site' && <SiteTab contest={contest} role={role} />}
          {currentTab.key === 'payments' && <PaymentsTab contestId={contest.id} showVotes={eventModules(contest).has('voting') && contest.voteType !== 'free'} showTickets={eventModules(contest).has('ticketing') || !!contest.ticketingEnabled} />}
          {currentTab.key === 'stats' && <StatsTab contestId={contest.id} showVotes={eventModules(contest).has('voting')} showTickets={eventModules(contest).has('ticketing') || !!contest.ticketingEnabled} showCategories={eventModules(contest).has('categories')} />}
          {currentTab.key === 'settings' && <ParamsTab contest={contest} role={role} reload={reload} />}
        </main>
      </div>
    </div>
  );
}

function QuickStat({ icon, tone, label, value }: { icon: Parameters<typeof IconTile>[0]['icon']; tone: Parameters<typeof IconTile>[0]['tone']; label: string; value: React.ReactNode }) {
  return <div><IconTile icon={icon} tone={tone} /><span>{label}</span><strong>{value}</strong></div>;
}
