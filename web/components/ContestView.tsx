'use client';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { formatXaf, mediaUrl, sanitizeColor } from '../lib/format';
import { ticketSalesOpen, type ContestPage } from '../lib/types';
import CandidateCard from './CandidateCard';
import Results from './Results';
import ShareBar from './ShareBar';
import VoteSheet from './VoteSheet';
import TicketSheet from './TicketSheet';
import { useLang } from './useLang';
import { paperOf } from '../lib/events-ui';
import { contrast, onColor } from '../lib/site/model';
import { EventFooter, EventHeader } from './event/EventChrome';
import { mediaLink, profileFacts } from '../lib/setup';

export type PublicSection = 'home' | 'candidates' | 'ranking' | 'rules' | 'about';

/**
 * Page publique d'un événement sans mini-site publié (phase 7 : refonte complète).
 * Même comportement qu'avant : sélection des participants, feuille de vote, billetterie, classement, partage, FR/EN.
 */
export default function ContestView({ contest, candidates, packs, base, focusNumber, section = 'home', eventType, platformCategory, categories = [] }:
  ContestPage & { base: string; focusNumber?: number; section?: PublicSection }) {
  const { lang, setLang, t, err } = useLang(contest.defaultLocale);
  const fr = lang === 'fr';
  const [sheet, setSheet] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [origin, setOrigin] = useState('');
  const [search, setSearch] = useState('');
  const [catTab, setCatTab] = useState<string>('all');
  const route = (path: string) => `${base}${path}` || '/';
  const focus = candidates.find((c) => c.number === focusNumber);
  const [selected, setSelected] = useState<string[]>(focus ? [focus.id] : []);

  useEffect(() => {
    setNow(Date.now()); setOrigin(window.location.origin);
    const wanted = new URLSearchParams(window.location.search).get('categorie');
    if (wanted) setCatTab(wanted);
    if (focus) document.getElementById(`c${focus.number}`)?.scrollIntoView({ block: 'center' });
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [focus]);

  const color = sanitizeColor(contest.theme?.primaryColor, '#D71920');
  const banner = mediaUrl(contest.bannerKey);
  const site = (contest.siteContent ?? {}) as Record<string, string | null | undefined>;
  const pLabel = fr ? (eventType?.participantLabelPlural ?? 'Participants') : 'Participants';
  const pOne = fr ? (eventType?.participantLabel ?? 'Participant') : 'Participant';
  const starts = contest.startsAt ? new Date(contest.startsAt).getTime() : null;
  const ends = contest.endsAt ? new Date(contest.endsAt).getTime() : null;
  const notStarted = now !== null && starts !== null && now < starts;
  const over = contest.status === 'closed' || (now !== null && ends !== null && now >= ends);
  const canVote = contest.status === 'active' && !notStarted && !over;
  const fmtDate = (ms: number) => new Date(ms).toLocaleString(fr ? 'fr-FR' : 'en-GB', { timeZone: 'Africa/Douala', dateStyle: 'medium', timeStyle: 'short' });
  const phase = over ? 'ended' : contest.status === 'paused' ? 'paused' : notStarted ? 'upcoming' : 'live';
  const phaseLabel = { ended: fr ? 'Votes clôturés' : 'Voting closed', paused: fr ? 'Votes en pause' : 'Voting paused', upcoming: fr ? 'Bientôt' : 'Coming soon', live: fr ? 'Votes ouverts' : 'Voting open' }[phase];
  const countdownTarget = phase === 'upcoming' ? starts : phase === 'live' ? ends : null;
  const remaining = countdownTarget && now !== null ? Math.max(0, Math.floor((countdownTarget - now) / 1000)) : 0;
  const countdown = [
    { v: Math.floor(remaining / 86400), l: fr ? 'jours' : 'days' }, { v: Math.floor((remaining % 86400) / 3600), l: fr ? 'heures' : 'hours' },
    { v: Math.floor((remaining % 3600) / 60), l: 'min' }, { v: remaining % 60, l: 's' },
  ];
  const toggle = (id: string) => setSelected((cur) => {
    if (cur.includes(id)) return cur.filter((x) => x !== id);
    if (contest.maxChoicesPerVote === 1) return [id];
    return cur.length >= contest.maxChoicesPerVote ? cur : [...cur, id];
  });
  const chosen = useMemo(() => selected.map((id) => candidates.find((c) => c.id === id)!).filter(Boolean), [selected, candidates]);
  // 036 : présentation selon le type (portraits, catégories d'awards, écoute pour la musique…) et onglets par catégorie.
  const layout = eventType?.layout ?? 'grid';
  const cats = categories.filter((k) => candidates.some((c) => c.categoryId === k.id));
  const catName = (id: string | null | undefined) => cats.find((k) => k.id === id)?.name ?? null;
  const activeCat = cats.some((k) => k.id === catTab) ? catTab : 'all';
  const inTab = useMemo(() => (activeCat === 'all' ? candidates : candidates.filter((c) => c.categoryId === activeCat)), [candidates, activeCat]);
  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase(fr ? 'fr' : 'en');
    return q ? inTab.filter((c) => c.name.toLocaleLowerCase(fr ? 'fr' : 'en').includes(q) || String(c.number).includes(q)) : inTab;
  }, [inTab, search, fr]);
  const pageUrl = origin ? `${origin}${base}` : '';
  const shareText = t('shareText', { name: focus?.name ?? contest.name, contest: contest.name });
  const votePrice = contest.voteType === 'free' ? (fr ? 'Gratuit' : 'Free')
    : contest.voteType === 'mixed' ? `${fr ? 'Gratuit ou' : 'Free or'} ${formatXaf(contest.votePriceXaf, lang)}` : formatXaf(contest.votePriceXaf, lang);
  const style = { '--primary': color, '--ev-accent': color, '--ev-on': onColor(color), '--ev-ink': contrast(color, '#FFFFFF') >= 4.5 ? color : '#15151A' } as CSSProperties;
  const preview = inTab.slice(0, 8);
  const contact = site.contactEmail || site.contactPhone || site.websiteUrl || site.instagramUrl || site.facebookUrl;

  const participantsGrid = (list: typeof candidates, showCat = true) => (
    <div className="ev-grid">
      {list.map((c) => <CandidateCard key={c.id} c={c} t={t} canVote={canVote} selected={selected.includes(c.id)} highlight={c.number === focusNumber}
        onToggle={() => toggle(c.id)} href={`${base}/c/${c.number}`} category={showCat && cats.length > 1 && activeCat === 'all' ? catName(c.categoryId) : null}
        facts={profileFacts(eventType?.fields, c.profile).slice(0, 2).map((f) => f.value).join(' · ')}
        media={mediaLink(c.profile)} mediaLabel={layout === 'media' && eventType?.code === 'music' ? (fr ? 'Écouter' : 'Listen') : (fr ? 'Voir la vidéo' : 'Watch')} />)}
    </div>
  );
  const catTabs = cats.length > 1 && (
    <div className="ev-cat-tabs" role="tablist" aria-label={fr ? 'Catégories' : 'Categories'}>
      <button type="button" role="tab" aria-selected={activeCat === 'all'} className={activeCat === 'all' ? 'on' : ''} onClick={() => setCatTab('all')}>
        {fr ? 'Tous' : 'All'} <small>{candidates.length}</small></button>
      {cats.map((k) => <button key={k.id} type="button" role="tab" aria-selected={activeCat === k.id} className={activeCat === k.id ? 'on' : ''} onClick={() => setCatTab(k.id)}>
        {k.name} <small>{candidates.filter((c) => c.categoryId === k.id).length}</small></button>)}
    </div>
  );

  return (
    <div className={`ev-page ev-phase-${phase} ev-layout-${layout}`} style={style}>
      <a className="ev-skip" href="#ev-main">{fr ? 'Aller au contenu' : 'Skip to content'}</a>
      <EventHeader contest={contest} base={base} current={section} participantsLabel={pLabel} lang={lang} setLang={setLang} shareHref={route('/#partager')} />

      <main id="ev-main">
        {section === 'home' ? (
          <section className={`ev-hero paper-${paperOf(eventType?.code)}${banner ? ' has-image' : ''}`}>
            <div className="ev-hero-inner">
              <div className="ev-hero-copy">
                <p className="ev-meta-line">
                  <span className={`ev-pill ev-pill-${phase}`}><i aria-hidden="true" />{phaseLabel}</span>
                  {eventType && <span>{fr ? eventType.label : ''}</span>}
                  {platformCategory && <span>{platformCategory.label}</span>}
                </p>
                <h1>{contest.name}</h1>
                {site.tagline && <p className="ev-tagline">{site.tagline}</p>}
                <p className="ev-facts-line">
                  {contest.organizerName && <span>{fr ? 'Par' : 'By'} <b>{contest.organizerName}</b></span>}
                  {site.location && <span>{site.location}</span>}
                  {ends && !over && <span>{fr ? 'Clôture' : 'Closes'} {fmtDate(ends)}</span>}
                  {starts && notStarted && <span>{fr ? 'Ouverture' : 'Opens'} {fmtDate(starts)}</span>}
                </p>
                <div className="ev-actions">
                  <a className="vt-btn vt-btn-primary vt-btn-lg" href={route('/candidats')}>{canVote ? (fr ? 'Voter maintenant' : 'Vote now') : `${fr ? 'Voir les' : 'See the'} ${pLabel.toLowerCase()}`}</a>
                  {ticketSalesOpen(contest) && <TicketSheet slug={contest.slug} lang={lang} accent={color} buttonClassName="vt-btn vt-btn-outline vt-btn-lg" label={fr ? 'Réserver des billets' : 'Get tickets'} />}
                  {contest.resultsDisplay !== 'hidden' && <a className="vt-btn vt-btn-outline vt-btn-lg" href={route('/classement')}>{fr ? 'Classement' : 'Ranking'}</a>}
                </div>
              </div>
              <aside className="ev-hero-panel" aria-label={fr ? 'En bref' : 'At a glance'}>
                {banner && <img className="ev-hero-photo" src={banner} alt="" width={1600} height={600} />}
                {countdownTarget && contest.status === 'active' && (
                  <div className="ev-countdown" aria-live="off">
                    <span>{phase === 'upcoming' ? (fr ? 'Ouverture des votes dans' : 'Voting opens in') : (fr ? 'Fin des votes dans' : 'Voting ends in')}</span>
                    <div>{countdown.map((p) => <div key={p.l}><strong>{now === null ? '--' : String(p.v).padStart(2, '0')}</strong><small>{p.l}</small></div>)}</div>
                  </div>
                )}
                <dl className="ev-stats">
                  <div><dt>{pLabel}</dt><dd>{candidates.length}</dd></div>
                  <div><dt>{fr ? 'Prix du vote' : 'Vote price'}</dt><dd>{votePrice}</dd></div>
                  {contest.maxChoicesPerVote > 1 && <div><dt>{fr ? 'Choix par vote' : 'Choices per vote'}</dt><dd>{contest.maxChoicesPerVote}</dd></div>}
                  {contest.voteType !== 'paid' && contest.freeVotesPerPeriod !== 0 && <div><dt>{fr ? 'Vote gratuit' : 'Free vote'}</dt><dd>{contest.freeVotesPerPeriod == null ? (fr ? 'Illimité' : 'Unlimited') : `${contest.freeVotesPerPeriod} / ${contest.freeVotePeriodHours} h`}</dd></div>}
                </dl>
              </aside>
            </div>
          </section>
        ) : (
          <section className={`ev-subhero paper-${paperOf(eventType?.code)}`}>
            <div className="ev-wrap">
              <p className="ev-meta-line"><span className={`ev-pill ev-pill-${phase}`}><i aria-hidden="true" />{phaseLabel}</span><span>{contest.name}</span></p>
              <h1>{section === 'candidates' ? pLabel : section === 'ranking' ? (fr ? 'Classement' : 'Ranking') : section === 'rules' ? (fr ? 'Règlement' : 'Rules') : (fr ? 'À propos' : 'About')}</h1>
              {section === 'candidates' && <p>{canVote ? (contest.maxChoicesPerVote > 1 ? t('selectHint', { n: contest.maxChoicesPerVote }) : (fr ? `Choisissez votre ${pOne.toLowerCase()}, puis validez votre vote.` : 'Pick a participant, then confirm your vote.')) : phaseLabel}</p>}
              {section === 'ranking' && <p>{fr ? 'Positions calculées à partir des votes validés uniquement.' : 'Positions are computed from validated votes only.'}</p>}
            </div>
          </section>
        )}

        {section === 'home' && (
          <>
            <section className="ev-howto" aria-label={fr ? 'Comment voter' : 'How to vote'}>
              <ol className="ev-wrap">
                <li><b>1</b><span><strong>{fr ? `Choisis ton ${pOne.toLowerCase()}` : 'Pick a participant'}</strong><small>{fr ? 'Ouvre sa fiche ou sélectionne-le dans la liste.' : 'Open a profile or select from the list.'}</small></span></li>
                <li><b>2</b><span><strong>{contest.voteType === 'free' ? (fr ? 'Vote avec ton numéro' : 'Vote with your phone') : (fr ? 'Paie ton vote' : 'Pay for your vote')}</strong><small>{contest.voteType === 'free' ? (fr ? 'Gratuit, sans inscription.' : 'Free, no sign-up.') : (fr ? `${votePrice} le vote · Mobile Money ou carte.` : `${votePrice} per vote · Mobile Money or card.`)}</small></span></li>
                <li><b>3</b><span><strong>{fr ? 'Suis le classement' : 'Follow the ranking'}</strong><small>{contest.resultsDisplay === 'realtime' ? (fr ? 'Mis à jour en direct.' : 'Updated live.') : contest.resultsDisplay === 'hidden' ? (fr ? 'Annoncé par l’organisateur.' : 'Announced by the organiser.') : (fr ? 'Dévoilé à la clôture.' : 'Revealed at closing.')}</small></span></li>
              </ol>
            </section>
            <section className="ev-section">
              <div className="ev-wrap">
                <div className="ev-section-head">
                  <div><p className="vt-kicker">{layout === 'categories' ? (fr ? 'Les nommés' : 'Nominees') : (fr ? 'En compétition' : 'Competing')}</p><h2>{layout === 'categories' && cats.length > 1 ? (fr ? 'Les catégories' : 'Categories') : pLabel}</h2></div>
                  {candidates.length > 8 && <a className="vt-link-arrow" href={route('/candidats')}>{fr ? `Voir les ${candidates.length}` : `See all ${candidates.length}`} <span aria-hidden="true">→</span></a>}
                </div>
                {layout === 'categories' && cats.length > 1 ? (
                  <div className="ev-cat-blocks">
                    {cats.map((k) => {
                      const list = candidates.filter((c) => c.categoryId === k.id);
                      return <section key={k.id} className="ev-cat-block" aria-labelledby={`cat-${k.id}`}>
                        <header><h3 id={`cat-${k.id}`}>{k.name}</h3><span>{list.length} {fr ? (list.length > 1 ? 'nommés' : 'nommé') : 'nominees'}</span></header>
                        {participantsGrid(list.slice(0, 4), false)}
                        {list.length > 4 && <a className="vt-link-arrow" href={`${route('/candidats')}?categorie=${k.id}`}>{fr ? `Les ${list.length} nommés` : `All ${list.length}`} <span aria-hidden="true">→</span></a>}
                      </section>;
                    })}
                  </div>
                ) : candidates.length ? <>{catTabs}{participantsGrid(preview)}</>
                  : <div className="vt-empty"><span className="vt-empty-mark" aria-hidden="true">?</span><h3>{fr ? 'Aucun participant publié' : 'No participants yet'}</h3></div>}
              </div>
            </section>
            {contest.resultsDisplay !== 'hidden' && (
              <section className="ev-section ev-section-dark">
                <div className="ev-wrap">
                  <div className="ev-section-head"><div><p className="vt-kicker">{fr ? 'Résultats' : 'Results'}</p><h2>{fr ? 'Le classement' : 'Leaderboard'}</h2></div>
                    <a className="vt-link-arrow" href={route('/classement')}>{fr ? 'Classement complet' : 'Full ranking'} <span aria-hidden="true">→</span></a></div>
                  <Results slug={contest.slug} realtime={contest.resultsDisplay === 'realtime' && !over} t={t} err={err} />
                </div>
              </section>
            )}
          </>
        )}

        {(section === 'home' || section === 'about') && (
          <section className="ev-section" id="informations">
            <div className="ev-wrap ev-info">
              <div className="ev-info-main">
                <p className="vt-kicker">{fr ? 'À propos' : 'About'}</p>
                <h2>{fr ? 'L’événement' : 'The event'}</h2>
                {(site.concept || contest.description) ? <p className="ev-prose">{site.concept || contest.description}</p>
                  : <p className="ev-prose ev-muted">{fr ? 'L’organisateur n’a pas encore publié de présentation.' : 'No description has been published yet.'}</p>}
                {site.objectives && <><h3>{fr ? 'Objectifs' : 'Goals'}</h3><p className="ev-prose">{site.objectives}</p></>}
              </div>
              <dl className="ev-info-side">
                {contest.organizerName && <div><dt>{fr ? 'Organisateur' : 'Organiser'}</dt><dd>{contest.organizerName}</dd></div>}
                {site.location && <div><dt>{fr ? 'Lieu' : 'Venue'}</dt><dd>{site.location}</dd></div>}
                {starts && <div><dt>{fr ? 'Début des votes' : 'Voting opens'}</dt><dd>{fmtDate(starts)}</dd></div>}
                {ends && <div><dt>{fr ? 'Fin des votes' : 'Voting closes'}</dt><dd>{fmtDate(ends)}</dd></div>}
                {site.eligibility && <div><dt>{fr ? 'Éligibilité' : 'Eligibility'}</dt><dd>{site.eligibility}</dd></div>}
                {contact && <div><dt>Contact</dt><dd className="ev-contact">
                  {site.contactEmail && <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>}
                  {site.contactPhone && <a href={`tel:${site.contactPhone}`}>{site.contactPhone}</a>}
                  {site.websiteUrl && <a href={site.websiteUrl} target="_blank" rel="noreferrer">{fr ? 'Site officiel' : 'Website'} ↗</a>}
                  {site.instagramUrl && <a href={site.instagramUrl} target="_blank" rel="noreferrer">Instagram ↗</a>}
                  {site.facebookUrl && <a href={site.facebookUrl} target="_blank" rel="noreferrer">Facebook ↗</a>}
                </dd></div>}
                <div><dt>{fr ? 'Règlement' : 'Rules'}</dt><dd><a href={route('/reglement')}>{fr ? 'Lire le règlement' : 'Read the rules'} →</a></dd></div>
              </dl>
            </div>
          </section>
        )}

        {section === 'candidates' && (
          <section className="ev-section is-tight">
            <div className="ev-wrap">
              <label className="vt-search ev-search">
                <span className="vt-sr">{fr ? 'Rechercher' : 'Search'}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={fr ? 'Nom ou numéro' : 'Name or number'} />
                {search && <button type="button" className="ev-search-clear" onClick={() => setSearch('')} aria-label={fr ? 'Effacer la recherche' : 'Clear search'}>×</button>}
              </label>
              {catTabs}
              <p className="vt-result-count" role="status">{filtered.length} / {candidates.length}</p>
              {filtered.length ? participantsGrid(filtered)
                : <div className="vt-empty"><span className="vt-empty-mark" aria-hidden="true">?</span><h3>{fr ? 'Aucun résultat' : 'No match'}</h3><p className="vt-empty-text">{fr ? 'Essayez un autre nom ou numéro.' : 'Try another name or number.'}</p></div>}
            </div>
          </section>
        )}

        {section === 'ranking' && (
          <section className="ev-section is-tight"><div className="ev-wrap"><Results slug={contest.slug} realtime={contest.resultsDisplay === 'realtime' && !over} t={t} err={err} /></div></section>
        )}

        {section === 'rules' && (
          <section className="ev-section is-tight">
            <div className="ev-wrap ev-narrow">
              {contest.rules ? <article className="ev-rules">{contest.rules}</article>
                : <div className="vt-empty"><span className="vt-empty-mark" aria-hidden="true">§</span><h3>{fr ? 'Règlement non publié' : 'Rules not published yet'}</h3></div>}
            </div>
          </section>
        )}

        {section === 'home' && (
          <section className="ev-share" id="partager">
            <div className="ev-wrap ev-share-inner">
              <div><p className="vt-kicker">{fr ? 'Faites passer le mot' : 'Spread the word'}</p><h2>{fr ? 'Chaque partage rapproche vos favoris de la victoire.' : 'Every share brings your favourites closer to winning.'}</h2></div>
              {pageUrl && <ShareBar url={pageUrl} text={shareText} t={t} />}
            </div>
          </section>
        )}
      </main>

      <EventFooter contest={contest} lang={lang} />

      {canVote && chosen.length > 0 && !sheet && (
        <div className="ev-votebar" role="region" aria-label={fr ? 'Votre sélection' : 'Your selection'}>
          <div className="ev-votebar-inner">
            <div><strong>{chosen.length}</strong> <span>{chosen.length > 1 ? (fr ? 'sélectionnés' : 'selected') : (fr ? 'sélectionné' : 'selected')}</span>
              <small>{chosen.map((c) => c.name).join(', ')}</small></div>
            <button className="vt-btn vt-btn-primary" type="button" onClick={() => setSheet(true)}>{t('voteFor', { n: chosen.length })}</button>
          </div>
        </div>
      )}
      {sheet && <VoteSheet contest={contest} packs={packs} selected={chosen} lang={lang} tt={{ t, err }} shareUrl={pageUrl || ''} eventUrl={pageUrl || undefined} accent={color} rankingHref={`${base}/classement`} onClose={() => setSheet(false)} />}
    </div>
  );
}
