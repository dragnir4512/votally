'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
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
type TabDef = { key: Tab; label: string; hint: string; icon: string };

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
    { key: 'overview', label: 'Vue d’ensemble', hint: 'Activité et état de l’événement', icon: '▦', show: true },
    { key: 'info', label: 'Informations générales', hint: isTicketingOnly(contest) ? 'Date, lieu et présentation' : 'Identité, textes et règles', icon: '✎', show: true },
    { key: 'participants', label: participantsLabel(contest), hint: 'Profils et participation', icon: '◎', show: mods.has('participants') || voting },
    { key: 'votes', label: 'Votes', hint: 'Commandes et packs', icon: '↗', show: voting },
    { key: 'results', label: 'Résultats', hint: 'Classement', icon: '★', show: voting },
    { key: 'tickets', label: 'Billetterie', hint: 'Offres, ventes et accès', icon: '▣', show: ticketing },
    { key: 'payments', label: 'Paiements', hint: 'Revenus, commissions, solde', icon: '₣', show: role === 'owner' && money },
    { key: 'stats', label: 'Statistiques', hint: 'Évolution et répartition', icon: '◔', show: voting || ticketing },
    // Facultatif : la page standard de l'événement est prête sans rien concevoir ; le mini-site est une option.
    { key: 'site', label: 'Mini-site (option)', hint: 'Page personnalisée, facultative', icon: '✦', show: true },
    { key: 'settings', label: 'Paramètres', hint: 'Type, équipe et accès', icon: '⚙', show: true },
  ];
  if (isTicketingOnly(contest)) {
    // Billetterie seule : la billetterie passe juste après la vue d'ensemble.
    const tk = all.findIndex((t) => t.key === 'tickets');
    all.splice(1, 0, ...all.splice(tk, 1));
  }
  return all.filter((t) => t.show).map(({ show: _show, ...t }) => t);
}

type TicketSummary = { sold: number; checkedIn: number; remaining: number | null; ordersPending: number; buyers: number; grossXaf?: number; commissionXaf?: number; netXaf?: number };

export function Overview({ contest, candidates, role, reload, goTo }: { contest: MyContest; candidates: MyCandidate[]; role: Role; reload: () => Promise<void>; goTo: (t: Tab) => void }) {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const isOwner = role === 'owner';
  const urls = publicUrls(contest.slug);
  const checklist = publishChecklist(contest, candidates.filter((c) => c.isActive).length);
  const ticketingOnly = isTicketingOnly(contest);
  const [tk, setTk] = useState<TicketSummary | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => (ticketingOnly
      ? api<{ summary: TicketSummary }>(`/contests/${contest.id}/ticketing/summary`).then((r) => alive && setTk(r.summary))
      : api<{ dashboard: Dashboard }>(`/contests/${contest.id}/dashboard`).then((r) => alive && setDash(r.dashboard))).catch(() => undefined);
    load(); const id = setInterval(load, 20_000);
    return () => { alive = false; clearInterval(id); };
  }, [contest.id, contest.status, ticketingOnly]);

  const act = async (action: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setError(null);
    try { await api(`/contests/${contest.id}/actions/${action}`, { method: 'POST', body: {} }); await reload(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  };
  const copy = async (key: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(key); } catch { window.prompt('Copie ce lien', text); } };

  return (
    <section className="contest-overview">
      {contest.status === 'draft' && (
        <div className="panel contest-panel contest-publish-panel">
          <div className="contest-panel-heading"><div><span className="contest-kicker">PRÉPARATION</span><h3>Prêt à être publié ?</h3><p>Vérifie ces éléments avant d’ouvrir ton événement au public.</p></div><span className="contest-panel-symbol">✓</span></div>
          <ul className="check contest-checklist">{checklist.map((c) => <li key={c.label} className={c.ok ? 'ok' : 'todo'}>{c.ok ? '✓' : '○'} {c.label}</li>)}</ul>
          <div className="contest-inline-actions">
            {ticketingOnly ? <button type="button" className="btn btn-link" onClick={() => goTo('tickets')}>Gérer la billetterie</button>
              : <button type="button" className="btn btn-link" onClick={() => goTo('participants')}>Gérer les candidats</button>}
            <button type="button" className="btn btn-link" onClick={() => goTo('info')}>Compléter les informations</button>
            {isOwner && <button type="button" className="btn btn-primary" disabled={busy || !checklist.every((c) => c.ok)} onClick={() => act('activate')}>{busy ? 'Publication…' : 'Publier l’événement'}</button>}
          </div>
        </div>
      )}

      {contest.status !== 'draft' && (
        <div className="panel contest-panel">
          <div className="contest-panel-heading"><div><span className="contest-kicker">VISIBILITÉ</span><h3>Adresse publique</h3><p>{ticketingOnly ? 'Partage ces liens pour vendre tes billets.' : 'Partage ces liens pour permettre au public de participer.'}</p></div><span className="contest-panel-symbol">↗</span></div>
          {([...(urls.subdomain ? [['sub', 'Adresse personnalisée', urls.subdomain]] : []), ['path', 'Lien direct', urls.path]] as [string, string, string][]).map(([k, label, u]) => (
            <div className="linkrow contest-linkrow" key={k}><label>{label}</label><input className="input" readOnly value={u} onFocus={(e) => e.target.select()} aria-label={label} />
              <button type="button" className="btn btn-outline sm" onClick={() => copy(k, u)}>{copied === k ? 'Copié ✓' : 'Copier'}</button>
              <a className="btn btn-ghost sm" href={u} target="_blank" rel="noopener noreferrer">Ouvrir</a></div>))}
          <a className="btn btn-wa sm contest-whatsapp" target="_blank" rel="noopener noreferrer"
             href={`https://wa.me/?text=${encodeURIComponent(ticketingOnly ? `Réserve tes billets pour « ${contest.name} » : ${urls.best}` : `Vote sur « ${contest.name} » : ${urls.best}`)}`}>Partager sur WhatsApp</a>
        </div>
      )}

      {isOwner && contest.status !== 'draft' && contest.status !== 'archived' && (
        <div className="panel contest-panel">
          <div className="contest-panel-heading"><div><span className="contest-kicker">ACTIONS</span><h3>Cycle de vie de l’événement</h3><p>Les actions disponibles dépendent de son statut actuel.</p></div></div>
          <div className="actions contest-inline-actions">
            {contest.status === 'active' && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => act('pause')}>Mettre en pause</button>}
            {contest.status === 'paused' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act('resume')}>Reprendre</button>}
            {(contest.status === 'active' || contest.status === 'paused') &&
              <button type="button" className="btn btn-ghost danger" disabled={busy} onClick={() => act('close', ticketingOnly ? 'Clôturer l’événement ? La vente de billets sera arrêtée définitivement (les billets vendus restent valables).' : 'Clôturer l’événement ? Les votes seront bloqués définitivement.')}>Clôturer</button>}
            {contest.status === 'closed' && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => act('archive', 'Archiver cet événement ?')}>Archiver</button>}
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="contest-section-title"><div><span className="contest-kicker">PERFORMANCE</span><h3>Indicateurs de l’événement</h3></div><span className="contest-live-note"><i /> Actualisation automatique</span></div>
      {ticketingOnly ? (
      <div className="stats contest-stats">
        <div className="stat contest-stat"><span>Billets vendus</span><b>{tk?.sold ?? '…'}</b><small>{tk ? `${tk.buyers} acheteur(s)` : 'Commandes confirmées'}</small></div>
        <div className="stat contest-stat"><span>Places restantes</span><b>{tk ? (tk.remaining ?? 'Illimitées') : '…'}</b><small>Toutes offres confondues</small></div>
        <div className="stat contest-stat"><span>Entrées contrôlées</span><b>{tk?.checkedIn ?? '…'}</b><small>Billets scannés à l’entrée</small></div>
        <div className="stat contest-stat"><span>Paiements en attente</span><b>{tk?.ordersPending ?? '…'}</b><small>Commandes à confirmer</small></div>
      </div>
      ) : (
      <div className="stats contest-stats">
        <div className="stat contest-stat"><span>Votes valides</span><b>{dash?.validVotes ?? '…'}</b><small>Total comptabilisé</small></div>
        <div className="stat contest-stat"><span>Votes payants</span><b>{dash?.paidVotes ?? '…'}</b><small>Contributions payées</small></div>
        <div className="stat contest-stat"><span>Votes gratuits</span><b>{dash?.freeVotes ?? '…'}</b><small>Participations gratuites</small></div>
        <div className="stat contest-stat"><span>Paiements en attente</span><b>{dash?.pendingOrders ?? '…'}</b><small>Commandes à confirmer</small></div>
      </div>
      )}
      {isOwner && ticketingOnly && tk?.grossXaf !== undefined && (
        <div className="panel contest-panel contest-finance">
          <div className="contest-panel-heading"><div><span className="contest-kicker">SUIVI FINANCIER</span><h3>Recettes des billets</h3><p>Billets payés et confirmés. Le détail des commandes est dans « Paiements ».</p></div><span className="contest-panel-symbol">₣</span></div>
          <dl className="totals contest-finance-totals">
            <div><dt>Billets vendus (hors frais)</dt><dd>{xaf(tk.grossXaf)}</dd></div>
            <div><dt>Commission VOTALLY sur les billets</dt><dd>− {xaf(tk.commissionXaf)}</dd></div>
            <div className="grand"><dt>Net des billets</dt><dd>{xaf(tk.netXaf)}</dd></div>
          </dl>
          <p className="muted small">Les frais de transaction sont payés par les acheteurs en plus du prix des billets. Les retraits (Mobile Money) sont possibles à tout moment dès 5 000 FCFA, une fois ton identité vérifiée.</p>
          <div className="actions"><button type="button" className="btn btn-outline sm" onClick={() => goTo('payments')}>Voir les paiements</button>
            <Link href="/espace/finances" className="btn btn-ghost sm">Mes finances et retraits</Link></div>
        </div>
      )}
      {!!dash?.openFraudFlags && <p className="notice small">⚠ {dash.openFraudFlags} alerte(s) de fraude à examiner.</p>}

      {isOwner && dash && contest.voteType !== 'free' && (
        <div className="panel contest-panel contest-finance">
          <div className="contest-panel-heading"><div><span className="contest-kicker">SUIVI FINANCIER</span><h3>Recettes des votes</h3><p>Vue synthétique des votes payés. Le détail (votes et billets séparés) est dans « Paiements ».</p></div><span className="contest-panel-symbol">₣</span></div>
          <dl className="totals contest-finance-totals">
            <div><dt>Votes payés (hors frais)</dt><dd>{xaf(dash.grossXaf)}</dd></div>
            <div><dt>Commission VOTALLY sur les votes</dt><dd>− {xaf(dash.commissionXaf)}</dd></div>
            <div><dt>Net des votes</dt><dd>{xaf(dash.netXaf)}</dd></div>
            <div className="grand"><dt>Solde de l’événement (votes et billets)</dt><dd>{xaf(dash.balanceXaf)}</dd></div>
          </dl>
          <p className="muted small">Les frais de transaction sont payés par les votants en plus du prix des votes. Les retraits (Mobile Money) sont possibles à tout moment dès 5 000 FCFA, une fois ton identité vérifiée.</p>
          <div className="actions"><button type="button" className="btn btn-outline sm" onClick={() => goTo('payments')}>Voir les paiements</button>
            <Link href="/espace/finances" className="btn btn-ghost sm">Mes finances et retraits</Link></div>
        </div>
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
      <header className="contest-hero">
        <div className="contest-hero-copy">
          <span className="contest-kicker">ESPACE ORGANISATEUR / {eventTypeName(contest).toUpperCase()}</span>
          <div className="contest-title-line"><h1>{contest.name}</h1><span className={`badge st-${contest.status}`}>{STATUS_LABEL[contest.status]}</span></div>
          <p>{contest.description || (isTicketingOnly(contest) ? 'Pilote ta billetterie, suis les ventes et contrôle les entrées depuis cet espace.' : 'Pilote ton événement, suis les participations et configure son fonctionnement depuis cet espace.')}</p>
          {contest.moderationHiddenAt && <p className="error small" role="alert">Événement masqué par la modération VOTALLY : {contest.moderationReason}</p>}
          <div className="contest-meta"><span>{eventTypeName(contest)}</span>{isTicketingOnly(contest) && <span>Billetterie seule</span>}{eventModules(contest).has('voting') && <span>{VOTE_TYPE_LABEL[contest.voteType]}{contest.voteType !== 'free' && ` · ${xaf(contest.votePriceXaf)} / vote`}</span>}{contest.categoryLabel && <span>{contest.categoryLabel}</span>}<span>Ton rôle : {ROLE_LABEL[role]}</span><span>{contest.visibility === 'public' ? 'Événement public' : 'Événement privé'}</span></div>
        </div>
        <div className="contest-hero-links">
          {contest.status !== 'draft' && contest.status !== 'archived'
            ? <a className="vt-btn vt-btn-primary vt-btn-sm" href={`/${contest.slug}`} target="_blank" rel="noreferrer">Voir la page publique ↗</a>
            : <span className="contest-hero-hint">{contest.status === 'draft' ? 'Page publique visible après publication' : 'Événement archivé'}</span>}
          {contest.sitePublished && <a className="vt-btn vt-btn-inverse vt-btn-sm" href={`/espace/${contest.id}/site`}>Éditer le mini-site</a>}
        </div>
      </header>

      {isTicketingOnly(contest) ? (
      <div className="contest-quick-stats">
        <div><span>Format</span><strong>Billetterie seule</strong></div>
        <div><span>Offres actives</span><strong>{contest.activeTicketTypes ?? 0}</strong></div>
        <div><span>Billetterie</span><strong>{contest.ticketingEnabled ? 'Ouverte' : 'Fermée'}</strong></div>
        <div><span>Date de l’événement</span><strong>{eventDateText(eventInfoOf(contest)) ?? 'Non définie'}</strong></div>
      </div>
      ) : (
      <div className="contest-quick-stats">
        <div><span>{participantsLabel(contest)} actifs</span><strong>{activeCount}</strong></div>
        <div><span>Total {participantsLabel(contest).toLowerCase()}</span><strong>{cands.length}</strong></div>
        <div><span>Billetterie</span><strong>{contest.ticketingEnabled ? 'Activée' : 'Désactivée'}</strong></div>
        <div><span>Fin de l’événement</span><strong>{contest.endsAt ? new Date(contest.endsAt).toLocaleDateString('fr-FR', { timeZone: 'Africa/Douala' }) : 'Non définie'}</strong></div>
      </div>
      )}

      <div className="contest-workspace">
        <nav className="contest-sidebar" aria-label="Navigation de l’événement">
          <span className="contest-sidebar-label">GESTION DE L’ÉVÉNEMENT</span>
          {tabs.map((item) => <button key={item.key} type="button" className={tab === item.key ? 'active' : ''} onClick={() => { setTab(item.key); reload(); }} aria-current={tab === item.key ? 'page' : undefined}>
            <span className="contest-tab-icon">{item.icon}</span><span className="contest-tab-copy"><strong>{item.label}</strong><small>{item.hint}</small></span><span className="contest-tab-arrow">›</span>
          </button>)}
          <div className="contest-sidebar-foot"><span className="contest-sidebar-dot" /> Espace sécurisé</div>
        </nav>
        <main className="contest-content">
          <div className="contest-content-heading"><div><span className="contest-kicker">GESTION</span><h2>{currentTab.label}</h2><p>{currentTab.hint}</p></div><span className="contest-role-chip">{ROLE_LABEL[role]}</span></div>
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
