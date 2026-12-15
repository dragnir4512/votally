'use client';
import Link from 'next/link';
import { useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/client';
import { onboardingProgress, onboardingSteps } from '../../lib/onboarding';
import { MeContext } from '../../lib/session';
import { eventDateText, eventInfoOf, eventModules, eventTypeName, isTicketingOnly, participantsLabel, ROLE_LABEL, STATUS_LABEL, xaf, type MyContest, type Status } from '../../lib/creator';

const dateRange = (c: MyContest) => {
  const f = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Africa/Douala', day: 'numeric', month: 'short', year: 'numeric' });
  if (c.startsAt && c.endsAt) return `${f(c.startsAt)} → ${f(c.endsAt)}`;
  if (c.endsAt) return `Jusqu’au ${f(c.endsAt)}`;
  if (c.startsAt) return `À partir du ${f(c.startsAt)}`;
  return 'Dates non définies';
};
const num = (n: number | undefined | null) => (n ?? 0).toLocaleString('fr-FR');

/** Résultats tels qu'ils peuvent être lus par l'organisateur : meneur actuel, ou absence de vote. */
function ResultCell({ c }: { c: MyContest }) {
  if (!eventModules(c).has('voting')) return <span className="muted">Sans vote</span>;
  if (!c.leader) return <span className="muted">Aucun vote</span>;
  return <span><b>{c.status === 'closed' || c.status === 'archived' ? 'Gagnant' : 'En tête'} :</b> {c.leader.name} ({num(c.leader.validVotes)} votes)</span>;
}

export default function MesEvenements() {
  const [items, setItems] = useState<MyContest[] | null>(null);
  const [hasError, setHasError] = useState(false);
  const [filter, setFilter] = useState<'all' | Status>('all');
  const me = useContext(MeContext);
  const onboarding = items ? onboardingProgress(onboardingSteps({ kycStatus: me?.kycStatus, contests: items })) : null;

  useEffect(() => {
    let alive = true;
    api<{ contests: MyContest[] }>('/contests')
      .then((r) => { if (alive) setItems(r.contests); })
      .catch(() => { if (alive) { setItems([]); setHasError(true); } });
    return () => { alive = false; };
  }, []);

  const stats = useMemo(() => {
    const contests = items ?? [];
    return {
      total: contests.length,
      active: contests.filter((c) => c.status === 'active' || c.status === 'paused').length,
      votes: contests.reduce((sum, c) => sum + (c.totalVotes ?? 0), 0),
      tickets: contests.reduce((sum, c) => sum + (c.ticketsSold ?? 0), 0),
    };
  }, [items]);
  const shown = (items ?? []).filter((c) => filter === 'all' || c.status === filter);
  const counts = (s: Status) => (items ?? []).filter((c) => c.status === s).length;

  return (
    <div className="organizer-dashboard">
      <section className="organizer-welcome">
        <div>
          <p className="organizer-eyebrow"><span /> ESPACE ORGANISATEUR</p>
          <h1>Pilotez vos événements.</h1>
          <p>Retrouvez tous vos événements, leurs votes, leur billetterie, leurs recettes et leur mini-site depuis un seul espace.</p>
        </div>
        <div className="organizer-welcome-actions">
          <Link className="organizer-primary" href="/espace/nouveau"> <span aria-hidden>＋</span> Créer un événement</Link>
          <Link className="organizer-outline" href="/espace/finances">Mes finances</Link>
        </div>
      </section>

      {onboarding && !onboarding.complete && (
        <div className="onb-banner" role="status">
          <div><strong>Démarrage : {onboarding.done} / {onboarding.total} étapes</strong><span>Prochaine étape : {onboarding.next?.title ?? 'vérification en cours'}</span></div>
          <Link className="vt-btn vt-btn-dark vt-btn-sm" href="/espace/bienvenue">Continuer le démarrage</Link>
        </div>
      )}
      <section className="organizer-stats" aria-label="Vue d'ensemble">
        <article className="organizer-stat"><span className="organizer-stat-icon red">▤</span><div><small>Mes événements</small><strong>{items ? stats.total : '—'}</strong><span>Tous statuts confondus</span></div></article>
        <article className="organizer-stat"><span className="organizer-stat-icon green">↗</span><div><small>En cours</small><strong>{items ? stats.active : '—'}</strong><span>Actifs ou en pause</span></div></article>
        <article className="organizer-stat"><span className="organizer-stat-icon dark">✓</span><div><small>Votes enregistrés</small><strong>{items ? num(stats.votes) : '—'}</strong><span>Votes valides</span></div></article>
        <article className="organizer-stat"><span className="organizer-stat-icon amber">▣</span><div><small>Billets vendus</small><strong>{items ? num(stats.tickets) : '—'}</strong><span>Commandes confirmées</span></div></article>
      </section>

      <section className="organizer-list-section">
        <div className="organizer-section-heading">
          <div><p className="organizer-eyebrow">VOTRE ACTIVITÉ</p><h2>Vos événements</h2><p>Chaque événement a son propre espace de gestion.</p></div>
          {items && items.length > 0 && (
            <div className="tabs" role="tablist" aria-label="Filtrer par statut">
              {(['all', 'active', 'draft', 'paused', 'closed', 'archived'] as const).map((s) => (
                <button key={s} type="button" role="tab" aria-selected={filter === s} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>
                  {s === 'all' ? `Tous (${items.length})` : `${STATUS_LABEL[s]} (${counts(s)})`}
                </button>))}
            </div>)}
        </div>

        {!items && <div className="organizer-loading"><span className="organizer-spinner" />Chargement de vos événements…</div>}

        {hasError && <div className="organizer-empty"><span className="organizer-empty-icon">!</span><h3>Impossible de charger vos événements</h3><p>Vérifiez votre connexion puis rechargez la page.</p><button type="button" className="organizer-outline" onClick={() => window.location.reload()}>Réessayer</button></div>}

        {items && !hasError && items.length === 0 && (
          <div className="organizer-empty"><span className="organizer-empty-icon">＋</span><h3>Votre premier événement commence ici</h3><p>Choisissez un type d’événement, ajoutez vos participants et configurez les règles avant sa publication.</p><Link className="organizer-primary" href="/espace/nouveau">Créer mon premier événement <span aria-hidden>↗</span></Link></div>
        )}

        {items && !hasError && items.length > 0 && shown.length === 0 && <p className="muted">Aucun événement avec ce statut.</p>}

        {shown.length > 0 && (
          <div className="organizer-contest-grid">
            {shown.map((c) => {
              const mods = eventModules(c);
              return (
                <article key={c.id} className="organizer-contest-card event-card" aria-label={c.name}>
                  <div className="organizer-contest-top">
                    <span className={`organizer-status status-${c.status}`}><i />{STATUS_LABEL[c.status]}</span>
                    <span className="event-type-chip">{isTicketingOnly(c) ? `Billetterie · ${eventTypeName(c)}` : eventTypeName(c)}</span>
                  </div>
                  <h3><Link href={`/espace/${c.id}`}>{c.name}</Link></h3>
                  <p className="event-card-dates">{isTicketingOnly(c) ? (eventDateText(eventInfoOf(c)) ?? 'Date à définir') : dateRange(c)}{c.categoryLabel ? ` · ${c.categoryLabel}` : ''}</p>
                  {c.moderationHiddenAt && <p className="error small">Masqué par la modération VOTALLY : {c.moderationReason}</p>}
                  <dl className="event-card-facts">
                    {mods.has('participants') && <div><dt>{participantsLabel(c)}</dt><dd>{num(c.candidatesCount)}</dd></div>}
                    {mods.has('voting') && <div><dt>Votes</dt><dd>{num(c.totalVotes)}</dd></div>}
                    {mods.has('voting') && <div className="wide"><dt>Résultats</dt><dd><ResultCell c={c} /></dd></div>}
                    {mods.has('ticketing') && <div><dt>Billetterie</dt><dd>{c.ticketingEnabled ? 'Activée' : 'Désactivée'}</dd></div>}
                    {mods.has('ticketing') && <div><dt>Billets vendus</dt><dd>{num(c.ticketsSold)}</dd></div>}
                    {c.voteRevenueXaf != null && <div><dt>Recettes votes</dt><dd>{xaf(c.voteRevenueXaf)}</dd></div>}
                    {c.ticketRevenueXaf != null && mods.has('ticketing') && <div><dt>Recettes billets</dt><dd>{xaf(c.ticketRevenueXaf)}</dd></div>}
                  </dl>
                  {c.voteRevenueXaf != null && <p className="muted small">Recettes nettes, après commission VOTALLY.</p>}
                  <div className="organizer-contest-bottom event-card-actions">
                    <span>{c.myRole ? ROLE_LABEL[c.myRole] : 'Accès'} · Mini-site {c.sitePublished ? 'publié' : 'non publié'}</span>
                    <span>
                      {c.myRole !== 'viewer' && <Link href={`/espace/${c.id}/site`}>Personnaliser le mini-site</Link>}
                      <Link href={`/espace/${c.id}`}>Gérer <b>→</b></Link>
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
