'use client';
import Link from 'next/link';
import { useContext, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { BarChart3, CalendarDays, ExternalLink, LayoutTemplate, ListChecks, Plus, Ticket, Trophy, Vote, Wallet } from 'lucide-react';
import { StatTile, StatusPill } from '../../components/ui/Kit';
import { initials, mediaUrl, sanitizeColor } from '../../lib/format';
import { api } from '../../lib/client';
import { onboardingProgress, onboardingSteps } from '../../lib/onboarding';
import { MeContext } from '../../lib/session';
import { eventDateText, eventInfoOf, eventModules, eventTypeName, isTicketingOnly, participantsLabel, ROLE_LABEL, xaf, type MyContest, type Status } from '../../lib/creator';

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
  const won = c.status === 'closed' || c.status === 'archived';
  // Plusieurs catégories : un meneur par catégorie, jamais un classement unique.
  if (c.categoryLeaders && c.categoryLeaders.length >= 2) {
    const led = c.categoryLeaders.filter((l) => l.validVotes > 0);
    if (!led.length) return <span className="muted">Aucun vote</span>;
    return <span><b>{won ? 'Gagnants' : 'En tête'} :</b> {led.slice(0, 2).map((l) => `${l.category} : ${l.name}`).join(' · ')}{led.length > 2 ? ` · +${led.length - 2} catégorie${led.length > 3 ? 's' : ''}` : ''}</span>;
  }
  if (!c.leader) return <span className="muted">Aucun vote</span>;
  return <span><b>{won ? 'Gagnant' : 'En tête'} :</b> {c.leader.name} ({num(c.leader.validVotes)} votes)</span>;
}

/**
 * Refonte (capture 4) : statuts lisibles par l'organisateur. « Brouillon » devient « En préparation »,
 * « En pause » devient « Suspendu » ; les archives sont rangées avec les événements terminés.
 */
const CARD_STATUS: Record<Status, { label: string; tone: 'success' | 'warning' | 'info' | 'neutral' }> = {
  active: { label: 'En cours', tone: 'success' }, draft: { label: 'En préparation', tone: 'info' },
  paused: { label: 'Suspendu', tone: 'warning' }, closed: { label: 'Terminé', tone: 'neutral' }, archived: { label: 'Terminé · archivé', tone: 'neutral' },
};
type Filter = 'all' | 'active' | 'draft' | 'paused' | 'ended';
const FILTERS: { key: Filter; label: string; match: (s: Status) => boolean }[] = [
  { key: 'all', label: 'Tous', match: () => true },
  { key: 'active', label: 'En cours', match: (s) => s === 'active' },
  { key: 'draft', label: 'En préparation', match: (s) => s === 'draft' },
  { key: 'paused', label: 'Suspendus', match: (s) => s === 'paused' },
  { key: 'ended', label: 'Terminés', match: (s) => s === 'closed' || s === 'archived' },
];

function EventLogo({ c }: { c: MyContest }) {
  const logo = typeof c.theme?.logoKey === 'string' ? mediaUrl(c.theme.logoKey) : null;
  const color = sanitizeColor(c.theme?.primaryColor, '#17171B');
  return logo ? <img className="vk-event-logo" src={logo} alt="" width={56} height={56} loading="lazy" />
    : <span className="vk-event-logo vk-event-logo-empty" style={{ '--ev-c': color } as CSSProperties} aria-hidden="true">{initials(c.name)}</span>;
}

export default function MesEvenements() {
  const [items, setItems] = useState<MyContest[] | null>(null);
  const [hasError, setHasError] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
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
  const matcher = FILTERS.find((f) => f.key === filter)!.match;
  const shown = (items ?? []).filter((c) => matcher(c.status));
  const count = (f: (typeof FILTERS)[number]) => (items ?? []).filter((c) => f.match(c.status)).length;
  const dash = (v: string | number) => (items ? v : '—');

  return (
    <div className="organizer-dashboard">
      <section className="organizer-welcome">
        <div>
          <p className="organizer-eyebrow"><span /> ESPACE ORGANISATEUR</p>
          <h1>Pilotez vos événements.</h1>
          <p>Retrouvez tous vos événements, leurs votes, leur billetterie, leurs recettes et leur mini-site depuis un seul espace.</p>
        </div>
        <div className="organizer-welcome-actions">
          <Link className="organizer-primary" href="/espace/nouveau"><Plus size={18} aria-hidden="true" /> Créer un événement</Link>
          <Link className="organizer-outline" href="/espace/finances">Mes finances</Link>
        </div>
      </section>

      {onboarding && !onboarding.complete && (
        <div className="onb-banner" role="status">
          <div><strong>Démarrage : {onboarding.done} / {onboarding.total} étapes</strong><span>Prochaine étape : {onboarding.next?.title ?? 'vérification en cours'}</span></div>
          <Link className="vt-btn vt-btn-dark vt-btn-sm" href="/espace/bienvenue">Continuer le démarrage</Link>
        </div>
      )}
      <section className="vk-stats" aria-label="Vue d'ensemble">
        <StatTile icon={ListChecks} label="Mes événements" value={dash(stats.total)} hint="Tous statuts confondus" />
        <StatTile icon={CalendarDays} tone="success" label="En cours" value={dash(stats.active)} hint="Ouverts ou suspendus" />
        <StatTile icon={Vote} tone="info" label="Votes enregistrés" value={dash(num(stats.votes))} hint="Votes valides" />
        <StatTile icon={Ticket} tone="warning" label="Billets vendus" value={dash(num(stats.tickets))} hint="Commandes confirmées" />
      </section>

      <section className="organizer-list-section">
        <div className="organizer-section-heading">
          <div><p className="organizer-eyebrow">VOTRE ACTIVITÉ</p><h2>Vos événements</h2><p>Chaque événement a son propre espace de gestion.</p></div>
          {items && items.length > 0 && (
            <div className="tabs vk-filter-tabs" role="tablist" aria-label="Filtrer par statut">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
                  {f.label} ({count(f)})
                </button>))}
            </div>)}
        </div>

        {!items && <div className="organizer-loading"><span className="organizer-spinner" />Chargement de vos événements…</div>}

        {hasError && <div className="organizer-empty"><span className="organizer-empty-icon">!</span><h3>Impossible de charger vos événements</h3><p>Vérifiez votre connexion puis rechargez la page.</p><button type="button" className="organizer-outline" onClick={() => window.location.reload()}>Réessayer</button></div>}

        {items && !hasError && items.length === 0 && (
          <div className="organizer-empty"><span className="organizer-empty-icon"><Plus size={22} aria-hidden="true" /></span><h3>Votre premier événement commence ici</h3><p>Choisissez un type d’événement, ajoutez vos participants et configurez les règles avant sa publication.</p><Link className="organizer-primary" href="/espace/nouveau">Créer mon premier événement</Link></div>
        )}

        {items && !hasError && items.length > 0 && shown.length === 0 && <p className="muted">Aucun événement dans cette catégorie.</p>}

        {shown.length > 0 && (
          <div className="vk-event-grid">
            {shown.map((c) => {
              const mods = eventModules(c);
              const st = CARD_STATUS[c.status];
              const revenue = c.voteRevenueXaf != null || c.ticketRevenueXaf != null ? (c.voteRevenueXaf ?? 0) + (mods.has('ticketing') ? c.ticketRevenueXaf ?? 0 : 0) : null;
              const isPublic = c.status === 'active' || c.status === 'paused' || c.status === 'closed';
              return (
                <article key={c.id} className={`vk-event-card is-${c.status}`} aria-label={c.name}>
                  <header className="vk-event-head">
                    <EventLogo c={c} />
                    <div className="vk-event-titles">
                      <h3><Link href={`/espace/${c.id}`}>{c.name}</Link></h3>
                      <p>{isTicketingOnly(c) ? `Billetterie · ${eventTypeName(c)}` : eventTypeName(c)}</p>
                    </div>
                    <StatusPill tone={st.tone}>{st.label}</StatusPill>
                  </header>
                  <p className="vk-event-date"><CalendarDays size={15} aria-hidden="true" />{isTicketingOnly(c) ? (eventDateText(eventInfoOf(c)) ?? 'Date à définir') : dateRange(c)}{c.categoryLabel ? ` · ${c.categoryLabel}` : ''}</p>
                  {c.moderationHiddenAt && <p className="error small">Masqué par la modération VOTALLY : {c.moderationReason}</p>}
                  <dl className="vk-event-facts">
                    {mods.has('participants') && <div><dt>{participantsLabel(c)}</dt><dd>{num(c.candidatesCount)}</dd></div>}
                    {mods.has('voting') && <div><dt>Votes</dt><dd>{num(c.totalVotes)}</dd></div>}
                    {mods.has('ticketing') && <div><dt>Billets vendus</dt><dd>{num(c.ticketsSold)}</dd></div>}
                    {revenue != null && <div><dt>Recettes nettes</dt><dd>{xaf(revenue)}</dd></div>}
                  </dl>
                  {(mods.has('voting') || mods.has('ticketing')) && (
                    <ul className="vk-event-notes">
                      {mods.has('voting') && <li><Trophy size={15} aria-hidden="true" /><ResultCell c={c} /></li>}
                      {mods.has('ticketing') && <li><Ticket size={15} aria-hidden="true" />Billetterie {c.ticketingEnabled ? 'activée' : 'désactivée'}</li>}
                      {revenue != null && mods.has('voting') && mods.has('ticketing') && <li><Wallet size={15} aria-hidden="true" />Votes {xaf(c.voteRevenueXaf ?? 0)} · Billets {xaf(c.ticketRevenueXaf ?? 0)}</li>}
                      <li><LayoutTemplate size={15} aria-hidden="true" />Mini-site {c.sitePublished ? 'publié' : 'non publié'} · {c.myRole ? ROLE_LABEL[c.myRole] : 'Accès'}</li>
                    </ul>
                  )}
                  <footer className="vk-event-actions">
                    <Link className="vt-btn vt-btn-dark vt-btn-sm" href={`/espace/${c.id}`}><BarChart3 size={16} aria-hidden="true" />Gérer</Link>
                    {c.myRole !== 'viewer' && <Link className="vt-btn vt-btn-outline vt-btn-sm" href={`/espace/${c.id}/site`}>Personnaliser le mini-site</Link>}
                    {isPublic && <a className="vt-btn vt-btn-ghost vt-btn-sm" href={`/${c.slug}`} target="_blank" rel="noopener noreferrer" aria-label={`Voir la page publique de ${c.name}`}><ExternalLink size={16} aria-hidden="true" />Voir</a>}
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
