// Rendu d'un mini-site VOTALLY. Composant partagé : rendu côté serveur pour le public (SEO, rapidité),
// et côté navigateur dans l'éditeur (aperçu en direct). Aucune donnée saisie deux fois : chaque champ vide
// d'une section est rempli automatiquement avec les données de l'événement.
import type { CSSProperties, ReactNode } from 'react';
import { formatXaf, initials, mediaUrl } from '../../lib/format';
import { designClasses, designVars, fontsHref, type ResolvedSite, type Section, type SiteData } from '../../lib/site/model';
import { Countdown, LangSwitch, Menu, ParticipantsBlock, RankingBlock, ShareBlock, SiteProvider, TicketButton } from './islands';

export type SitePage = 'home' | 'candidates' | 'ranking' | 'rules' | 'about';

type Props = { site: ResolvedSite; data: SiteData; base: string; page?: SitePage; preview?: boolean };

const KIND_PLURAL: Record<string, string> = {
  person: 'personnes', candidate: 'candidats', team: 'équipes', group: 'groupes', artist: 'artistes', project: 'projets',
  artwork: 'œuvres', participant: 'participants', list: 'listes', other: 'participants',
};
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Africa/Douala', day: 'numeric', month: 'long', year: 'numeric' });
const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'long', timeStyle: 'short' });

function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    calendar: 'M7 3v3M17 3v3M4 9h16M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
    users: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM21 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
    trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4',
    ticket: 'M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4V8zM14 6v12',
    image: 'M4 5h16v14H4zM4 15l4-4 5 5 3-3 4 4M15.5 9.5a1 1 0 1 0 0-.01',
    play: 'M6 4l14 8-14 8V4z', help: 'M9.1 9a3 3 0 1 1 4.2 2.7c-.8.4-1.3 1.1-1.3 2v.3M12 18h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
    mail: 'M3 6h18v12H3zM3 7l9 6 9-6', phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
    pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3z', clock: 'M12 7v5l3 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', handshake: 'M3 12l4-4 4 2 4-2 6 4-6 6-4-3-4 3z', spark: 'M12 2v6M12 16v6M2 12h6M16 12h6M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3',
  };
  return <svg className="vs-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={paths[name] ?? paths.star} /></svg>;
}

/** Lien d'une section : cible interne (vote, classement…), ancre ou lien externe déjà validé par l'API. */
function makeHref(site: ResolvedSite, base: string, page: SitePage) {
  const anchorOf = (kind: string) => site.sections.find((s) => s.kind === kind)?.key;
  const home = base || '/';
  const anchor = (key: string) => (page === 'home' ? `#${key}` : `${base}/#${key}`);
  return (target: string | null | undefined, fallback = ''): string => {
    const v = target || fallback;
    if (!v) return home;
    if (v.startsWith('#')) return anchor(v.slice(1));
    if (v === 'vote' || v === 'candidates') { const k = anchorOf('participants'); return k ? anchor(k) : `${base}/candidats`; }
    if (v === 'ranking') { const k = anchorOf('ranking'); return k ? anchor(k) : `${base}/classement`; }
    if (v === 'tickets') { const k = anchorOf('tickets'); return k ? anchor(k) : home; }
    if (v === 'rules') return `${base}/reglement`;
    if (v === 'about') { const k = anchorOf('about'); return k ? anchor(k) : `${base}/a-propos`; }
    return v;
  };
}

function videoEmbed(url: string): string | null {
  try {
    const u = new URL(url); const h = u.hostname.replace(/^www\.|^m\./, '');
    let id: string | null = null;
    if (h === 'youtu.be') id = u.pathname.slice(1);
    else if (h === 'youtube.com') id = u.searchParams.get('v') ?? (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/)?.[1] ?? null);
    if (id && /^[\w-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
    if (h === 'vimeo.com' || h === 'player.vimeo.com') { const v = u.pathname.match(/(\d{6,12})/)?.[1]; if (v) return `https://player.vimeo.com/video/${v}?dnt=1`; }
  } catch { /* lien invalide : affiché comme simple lien */ }
  return null;
}
const platformOf = (url: string) => { try { const h = new URL(url).hostname; return /tiktok/.test(h) ? 'TikTok' : /instagram/.test(h) ? 'Instagram' : /facebook|fb\.watch/.test(h) ? 'Facebook' : /vimeo/.test(h) ? 'Vimeo' : 'YouTube'; } catch { return 'Vidéo'; } };

export default function SiteRenderer({ site, data, base, page = 'home', preview = false }: Props) {
  const { contest, candidates } = data;
  const categories = data.categories ?? [];
  const sc = (contest.siteContent ?? {}) as Record<string, string | undefined>;
  const d = site.design;
  const href = makeHref(site, base, page);
  const logoKey = site.identity.logoKey ?? (typeof contest.theme?.logoKey === 'string' ? contest.theme.logoKey : null);
  const logo = mediaUrl(logoKey);
  const banner = mediaUrl(site.identity.bannerKey ?? contest.bannerKey);
  const siteName = site.identity.siteName || contest.name;
  const closed = contest.status === 'closed' || (contest.endsAt ? Date.parse(contest.endsAt) <= Date.now() : false);
  const upcoming = contest.startsAt ? Date.parse(contest.startsAt) > Date.now() : false;
  const statusText = closed ? 'Votes clôturés' : contest.status === 'paused' ? 'Votes en pause' : upcoming && contest.startsAt ? `Ouverture le ${fmtDate(contest.startsAt)}` : 'Votes ouverts';
  const kindWord = (() => { const kinds = new Set(candidates.map((c) => c.kind ?? 'candidate')); return kinds.size === 1 ? KIND_PLURAL[[...kinds][0]!] ?? 'participants' : 'participants'; })();
  const priceText = contest.voteType === 'free' ? 'Vote gratuit' : `${formatXaf(contest.votePriceXaf, 'fr')} le vote`;
  const navTargets = site.sections.filter((s) => ['about', 'schedule', 'participants', 'categories', 'ranking', 'results', 'tickets', 'gallery', 'videos', 'faq', 'contact', 'partners'].includes(s.kind));
  const navLabel = (s: Section) => s.content.eyebrow && s.content.eyebrow.length < 22 ? s.content.eyebrow : ({ about: 'À propos', schedule: 'Programme', participants: s.content.title && s.content.title.length < 22 ? s.content.title : 'Participants', categories: 'Catégories', ranking: 'Classement', results: 'Résultats', tickets: 'Billets', gallery: 'Galerie', videos: 'Vidéos', faq: 'FAQ', contact: 'Contact', partners: 'Partenaires' } as Record<string, string>)[s.kind] ?? s.kind;
  // Un lien « Billets » n'est proposé que si le site a réellement une section Billets où acheter (sinon : bouton sans effet).
  const canBuyTickets = data.ticketTypes.length > 0 && site.sections.some((s) => s.kind === 'tickets');
  const ctaTarget = site.nav.ctaTarget ?? (canBuyTickets && !site.sections.some((s) => s.kind === 'participants') ? 'tickets' : 'vote');
  const ctaLabel = site.nav.ctaLabel || (ctaTarget === 'tickets' ? 'Billets' : ctaTarget === 'ranking' ? 'Classement' : 'Voter');

  // Sections affichées selon la page (les anciennes adresses /candidats, /classement, /reglement, /a-propos restent valides)
  const header = site.sections.find((s) => s.kind === 'header');
  const footer = site.sections.find((s) => s.kind === 'footer');
  const body = site.sections.filter((s) => s.kind !== 'header' && s.kind !== 'footer');
  const pick = (kind: Section['kind'], fallback: Section): Section[] => { const f = body.filter((s) => s.kind === kind); return f.length ? f : [fallback]; };
  const shown: Section[] = page === 'home' ? body
    : page === 'candidates' ? pick('participants', { key: 'participants', kind: 'participants', isVisible: true, layout: 'grid', content: {} })
    : page === 'ranking' ? pick('ranking', { key: 'classement', kind: 'ranking', isVisible: true, layout: 'table', content: {} })
    : page === 'rules' ? [{ key: 'reglement', kind: 'custom', isVisible: true, layout: 'text', content: { eyebrow: 'Informations officielles', title: 'Règlement', body: contest.rules || 'Le règlement n’a pas encore été publié.' } }]
    : [...pick('about', { key: 'presentation', kind: 'about', isVisible: true, layout: 'two-columns', content: {} }), ...body.filter((s) => s.kind === 'contact')];

  const heading = (s: Section, def: { eyebrow?: string; title: string; subtitle?: string | null; icon?: string }) => {
    const eyebrow = s.content.eyebrow ?? def.eyebrow; const title = s.content.title || def.title; const sub = s.content.subtitle ?? def.subtitle;
    return (
      <header className="vs-head">
        {eyebrow && <p className="vs-eyebrow">{def.icon && <Icon name={def.icon} />}{eyebrow}</p>}
        <h2 className="vs-h2">{title}</h2>
        {sub && <p className="vs-sub">{sub}</p>}
      </header>
    );
  };

  const renderSection = (s: Section, index: number): ReactNode => {
    const c = s.content; const show = c.show ?? {};
    const bgImg = c.background === 'image' && c.imageKey ? mediaUrl(c.imageKey) : null;
    const wrap = (inner: ReactNode, extra = '', style?: CSSProperties) => (
      <section key={s.key} id={s.key} data-section-key={s.key} aria-label={c.title || undefined}
        className={`vs-sec vs-sec-${s.kind} vs-l-${s.layout} vs-bg-${c.background ?? 'default'} vs-align-${c.align ?? 'left'} ${extra}`}
        style={{ ...(bgImg ? { '--vs-sec-img': `url("${bgImg}")`, '--vs-overlay': String((c.overlay ?? 55) / 100) } : {}), '--vs-n': index, ...style } as CSSProperties}>
        <div className="vs-wrap">{inner}</div>
      </section>
    );

    switch (s.kind) {
      case 'hero': {
        const img = mediaUrl(c.imageKey ?? null) ?? banner;
        const title = c.title || contest.name;
        const sub = c.subtitle ?? sc.tagline ?? contest.description;
        const showStats = show.stats !== false;
        const style = img ? ({ '--vs-hero-img': `url("${img}")`, '--vs-overlay': String((c.overlay ?? 50) / 100) } as CSSProperties) : undefined;
        return (
          <section key={s.key} id={s.key} data-section-key={s.key} className={`vs-sec vs-hero vs-l-${s.layout} vs-align-${c.align ?? (s.layout === 'centered' || s.layout === 'fullscreen' ? 'center' : 'left')}${img ? ' has-img' : ''}`} style={style}>
            <div className="vs-hero-deco" aria-hidden="true"><span /><span /><span /></div>
            <div className="vs-wrap vs-hero-in">
              <div className="vs-hero-copy">
                <p className="vs-eyebrow vs-hero-status"><span className={`vs-dot${!closed && !upcoming && contest.status === 'active' ? ' is-live' : ''}`} />{c.eyebrow || statusText}</p>
                <h1 className="vs-h1">{s.layout === 'poster' ? title.split(/\s+/).map((w, i) => <span key={i}>{w} </span>) : title}</h1>
                {sub && <p className="vs-lead">{sub}</p>}
                <div className="vs-actions">
                  <a className="vs-btn vs-btn-main" href={href(c.ctaHref, 'vote')}>{c.ctaLabel || (closed ? 'Voir les résultats' : upcoming ? `Découvrir les ${kindWord}` : 'Voter maintenant')}<span aria-hidden> →</span></a>
                  {show.secondary !== false && <a className="vs-btn vs-btn-ghost" href={href(c.secondaryHref, canBuyTickets ? 'tickets' : 'ranking')}>{c.secondaryLabel || (canBuyTickets ? 'Acheter un billet' : 'Classement')}</a>}
                </div>
              </div>
              {(s.layout === 'split' || s.layout === 'editorial') && (
                <figure className="vs-hero-media">
                  {img ? <img src={img} alt="" fetchPriority="high" /> : logo ? <img className="is-logo" src={logo} alt="" /> : <span className="vs-hero-mono" aria-hidden>{initials(contest.name)}</span>}
                </figure>
              )}
              {showStats && (
                <dl className="vs-hero-stats">
                  <div><dt>{kindWord}</dt><dd>{String(candidates.length).padStart(2, '0')}</dd></div>
                  <div><dt>Vote</dt><dd>{contest.voteType === 'free' ? 'Gratuit' : formatXaf(contest.votePriceXaf, 'fr')}</dd></div>
                  {(contest.endsAt || contest.startsAt) && <div><dt>{upcoming ? 'Ouverture' : 'Clôture'}</dt><dd>{fmtDate((upcoming ? contest.startsAt : contest.endsAt) ?? contest.startsAt!)}</dd></div>}
                </dl>
              )}
            </div>
          </section>
        );
      }
      case 'countdown': {
        const target = c.targetDate || (upcoming ? contest.startsAt : !closed ? contest.endsAt : null);
        if (!target) return preview ? wrap(<p className="vs-empty">Ajoutez des dates à l’événement pour afficher le compte à rebours.</p>) : null;
        const label = c.title || (upcoming ? 'Ouverture des votes dans' : 'Clôture des votes dans');
        return wrap(<div className="vs-countdown-box"><p className="vs-eyebrow"><Icon name="clock" />{label}</p><Countdown target={target} label={label} /><p className="vs-sub">{fmtDateTime(target)}</p></div>);
      }
      case 'about': {
        const main = c.body || sc.concept || contest.description;
        const cards = [
          sc.objectives && { icon: 'star', t: 'Notre ambition', p: sc.objectives },
          (sc.location || sc.eligibility) && { icon: 'pin', t: 'Infos pratiques', p: [sc.location && `Lieu : ${sc.location}`, sc.eligibility && `Participation : ${sc.eligibility}`].filter(Boolean).join('\n') },
          show.rules !== false && contest.rules && { icon: 'help', t: 'Règlement', p: contest.rules.length > 280 ? contest.rules.slice(0, 280) + '…' : contest.rules, link: `${base}/reglement` },
        ].filter(Boolean) as { icon: string; t: string; p: string; link?: string }[];
        if (!main && !cards.length) return preview ? wrap(<>{heading(s, { eyebrow: 'À propos', title: contest.name })}<p className="vs-empty">Ajoutez une description à l’événement : elle s’affichera ici automatiquement.</p></>) : null;
        return wrap(<>
          {heading(s, { eyebrow: 'À propos', title: s.layout === 'two-columns' ? contest.name : `À propos de ${contest.name}`, icon: 'spark' })}
          <div className="vs-about">
            {main && <div className="vs-prose">{main.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>}
            {cards.length > 0 && <div className="vs-about-cards">{cards.map((k) => <article key={k.t} className="vs-card"><Icon name={k.icon} /><h3>{k.t}</h3><p>{k.p}</p>{k.link && <a href={k.link}>Lire le règlement complet →</a>}</article>)}</div>}
          </div>
        </>);
      }
      case 'schedule': {
        const items = c.items ?? [];
        if (!items.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Programme', title: 'Le programme', icon: 'calendar' })}
          {items.length ? <ol className="vs-schedule">{items.map((it, i) => <li key={i} className="vs-card"><div className="vs-when"><b>{it.date}</b>{it.time && <span>{it.time}</span>}</div><div><h3>{it.title}</h3>{it.text && <p>{it.text}</p>}{it.location && <p className="vs-meta"><Icon name="pin" />{it.location}</p>}</div></li>)}</ol>
            : <p className="vs-empty">Ajoutez les moments du programme dans le panneau de la section.</p>}
        </>);
      }
      case 'participants': {
        const list = candidates.filter((x) => (!c.filterKind || c.filterKind === 'all' || (x.kind ?? 'candidate') === c.filterKind) && (!c.categoryId || x.categoryId === c.categoryId)).slice(0, c.limit ?? 200);
        const word = c.filterKind && c.filterKind !== 'all' ? KIND_PLURAL[c.filterKind] ?? kindWord : kindWord;
        return wrap(<>
          {heading(s, { eyebrow: `${String(list.length).padStart(2, '0')} ${word}`, title: `Découvrez les ${word}`, subtitle: closed ? null : 'Choisissez vos favoris et soutenez-les.', icon: 'users' })}
          <ParticipantsBlock candidates={list} categories={categories} layout={s.layout} kindLabel={word} maxChoices={contest.maxChoicesPerVote}
            show={{ number: show.number !== false, description: show.description !== false, search: show.search !== false && list.length > 6, categories: show.categories !== false, vote: show.vote !== false }} />
        </>);
      }
      case 'categories': {
        if (!categories.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Catégories', title: 'Les catégories', icon: 'grid' })}
          {categories.length ? <ul className="vs-cats">{categories.map((k, i) => { const n = candidates.filter((x) => x.categoryId === k.id).length; return <li key={k.id} className="vs-card"><span className="vs-cat-num">{String(i + 1).padStart(2, '0')}</span><h3>{k.name}</h3>{k.description && <p>{k.description}</p>}<small>{n} {n > 1 ? kindWord : kindWord.replace(/s$/, '')}</small></li>; })}</ul>
            : <p className="vs-empty">Créez des catégories dans l’onglet Votes : elles apparaîtront ici.</p>}
        </>);
      }
      case 'gallery': {
        const photos = data.media.filter((m) => m.kind === 'photo' && m.uploadKey).slice(0, c.limit ?? 60);
        if (!photos.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Galerie', title: 'En images', icon: 'image' })}
          {photos.length ? <ul className="vs-gallery">{photos.map((m) => { const src = mediaUrl(m.uploadKey)!; return <li key={m.id}><a href={src} target="_blank" rel="noopener"><img src={src} alt={m.caption ?? ''} loading="lazy" /></a>{m.caption && <span>{m.caption}</span>}</li>; })}</ul>
            : <p className="vs-empty">Ajoutez des photos dans la médiathèque de l’éditeur.</p>}
        </>);
      }
      case 'videos': {
        const vids = data.media.filter((m) => m.kind === 'video' && m.videoUrl).slice(0, c.limit ?? 24);
        if (!vids.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Vidéos', title: 'À regarder', icon: 'play' })}
          {vids.length ? <ul className="vs-videos">{vids.map((m) => { const e = videoEmbed(m.videoUrl!); return <li key={m.id} className="vs-card">{e ? <div className="vs-embed"><iframe src={e} title={m.caption ?? 'Vidéo'} loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" /></div> : <a className="vs-video-link" href={m.videoUrl!} target="_blank" rel="noopener noreferrer"><Icon name="play" />Voir sur {platformOf(m.videoUrl!)}</a>}{m.caption && <p>{m.caption}</p>}</li>; })}</ul>
            : <p className="vs-empty">Ajoutez des liens YouTube, Vimeo, TikTok… dans la médiathèque.</p>}
        </>);
      }
      case 'ranking':
        if (contest.resultsDisplay === 'hidden' && !preview) return null;
        return wrap(<>{heading(s, { eyebrow: closed ? 'Classement final' : 'En direct', title: 'Le classement', subtitle: closed ? null : 'Mis à jour avec les votes validés.', icon: 'trophy' })}<RankingBlock layout={s.layout} limit={c.limit ?? 10} candidates={candidates} closed={closed} /></>);
      case 'results':
        return wrap(<>{heading(s, { eyebrow: 'Résultats', title: closed ? 'Les lauréats' : 'Résultats officiels', icon: 'trophy' })}<RankingBlock layout={s.layout} limit={c.limit ?? 3} candidates={candidates} closed={closed} final /></>);
      case 'tickets': {
        const types = data.ticketTypes;
        // Billetterie désactivée : section absente du site public (aperçu : simple rappel pour l'organisateur).
        if (data.ticketingEnabled === false) {
          return preview ? wrap(<>{heading(s, { eyebrow: 'Billetterie', title: 'Réservez votre place', icon: 'ticket' })}<p className="vs-empty">Billetterie désactivée : cette section est masquée sur le site public. Active-la dans l’onglet Billetterie du tableau de bord.</p></>) : null;
        }
        if (!types.length && !preview) return null;
        const from = types.length ? Math.min(...types.map((t) => t.priceXaf)) : null;
        const soon = (t: { salesStartAt?: string | null }) => !!t.salesStartAt && new Date(t.salesStartAt).getTime() > Date.now();
        return wrap(<>
          {heading(s, { eyebrow: 'Billetterie', title: 'Réservez votre place', icon: 'ticket' })}
          {types.length ? <ul className="vs-tickets">{types.map((t) => <li key={t.id} className="vs-card"><h3>{t.name}</h3><p className="vs-price">{t.priceXaf === 0 ? 'Gratuit' : formatXaf(t.priceXaf, 'fr')}</p>{t.description && <p>{t.description}</p>}{t.accessConditions && <p className="vs-ticket-conditions">{t.accessConditions}</p>}{soon(t) && <p className="vs-ticket-soon">Bientôt en vente</p>}</li>)}</ul>
            : <p className="vs-empty">Créez des tarifs dans l’onglet Billetterie : ils apparaîtront ici.</p>}
          {types.length > 0 && contest.status === 'active' && <TicketButton priceFrom={from} />}
        </>);
      }
      case 'partners': {
        const items = c.items ?? [];
        if (!items.length && !preview) return null;
        const logos = items.map((it, i) => { const img = mediaUrl(it.imageKey ?? null); const inner = <>{img ? <img src={img} alt={it.title ?? 'Partenaire'} loading="lazy" /> : <span className="vs-partner-name">{it.title}</span>}{s.layout === 'cards' && it.text && <p>{it.text}</p>}</>; return <li key={i} className={s.layout === 'cards' ? 'vs-card' : ''}>{it.href ? <a href={href(it.href)} target="_blank" rel="noopener noreferrer sponsored">{inner}</a> : inner}</li>; });
        return wrap(<>
          {heading(s, { eyebrow: 'Partenaires', title: 'Ils nous accompagnent', icon: 'handshake' })}
          {items.length ? (s.layout === 'marquee' ? <div className="vs-marquee"><ul>{logos}</ul><ul aria-hidden="true">{logos}</ul></div> : <ul className="vs-partners">{logos}</ul>)
            : <p className="vs-empty">Ajoutez les logos de vos partenaires dans le panneau de la section.</p>}
        </>);
      }
      case 'faq': {
        const items = (c.items ?? []).filter((it) => it.title);
        if (!items.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'FAQ', title: 'Questions fréquentes', icon: 'help' })}
          <div className="vs-faq">{items.map((it, i) => <details key={i} className="vs-card"><summary>{it.title}</summary><p>{it.text}</p></details>)}</div>
        </>);
      }
      case 'contact': {
        const rows = [
          sc.contactEmail && { icon: 'mail', label: 'Email', value: sc.contactEmail, href: `mailto:${sc.contactEmail}` },
          sc.contactPhone && { icon: 'phone', label: 'Téléphone', value: sc.contactPhone, href: `tel:${sc.contactPhone.replace(/\s/g, '')}` },
          sc.location && { icon: 'pin', label: 'Lieu', value: sc.location },
          ...(c.items ?? []).map((it) => ({ icon: 'star', label: it.label ?? it.title ?? '', value: it.text ?? it.value ?? '', href: it.href ?? undefined })),
        ].filter(Boolean) as { icon: string; label: string; value: string; href?: string }[];
        const socials = [['Instagram', sc.instagramUrl], ['Facebook', sc.facebookUrl], ['Site officiel', sc.websiteUrl]].filter(([, u]) => u) as [string, string][];
        if (!rows.length && !socials.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Contact', title: 'Restons en contact', subtitle: contest.organizerName ? `Organisé par ${contest.organizerName}` : null, icon: 'mail' })}
          <div className="vs-contact">{rows.map((r) => <div key={r.label + r.value} className="vs-card"><Icon name={r.icon} /><small>{r.label}</small>{r.href ? <a href={href(r.href)}>{r.value}</a> : <b>{r.value}</b>}</div>)}
            {socials.length > 0 && <div className="vs-card vs-socials"><Icon name="spark" /><small>Réseaux</small>{socials.map(([l, u]) => <a key={l} href={u} target="_blank" rel="noopener noreferrer">{l} ↗</a>)}</div>}
            {!rows.length && !socials.length && <p className="vs-empty">Renseignez email, téléphone et réseaux dans la configuration de l’événement.</p>}</div>
        </>);
      }
      case 'stats': {
        const items = c.items?.length ? c.items : [
          { value: String(candidates.length), label: kindWord },
          categories.length ? { value: String(categories.length), label: 'catégories' } : null,
          { value: contest.voteType === 'free' ? 'Gratuit' : formatXaf(contest.votePriceXaf, 'fr'), label: 'le vote' },
          data.ticketTypes.length ? { value: String(data.ticketTypes.length), label: 'types de billets' } : null,
        ].filter(Boolean) as { value: string; label: string }[];
        return wrap(<>{(c.title || c.eyebrow) && heading(s, { title: c.title ?? '' })}<dl className="vs-stats">{items.map((it, i) => <div key={i} className="vs-card"><dd>{it.value}</dd><dt>{it.label}</dt></div>)}</dl></>);
      }
      case 'cta':
        return wrap(<div className="vs-cta">
          <div>{heading(s, { eyebrow: 'Faites passer le mot', title: c.title || 'Votre soutien peut tout changer', subtitle: c.subtitle ?? 'Partagez l’événement avec votre communauté.' })}</div>
          <div className="vs-cta-actions">{c.ctaLabel ? <a className="vs-btn vs-btn-main" href={href(c.ctaHref, 'vote')}>{c.ctaLabel}</a> : <ShareBlock text={`${contest.name} — ${priceText}`} />}</div>
        </div>);
      case 'custom': {
        const img = mediaUrl(c.imageKey ?? null);
        return wrap(<div className={`vs-custom${img && c.background !== 'image' ? ' has-img' : ''}`}>
          {img && c.background !== 'image' && <figure><img src={img} alt="" loading="lazy" /></figure>}
          <div>{heading(s, { title: c.title || '', eyebrow: c.eyebrow ?? undefined })}{c.body && <div className="vs-prose">{c.body.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>}
            {c.ctaLabel && <a className="vs-btn vs-btn-main" href={href(c.ctaHref)}>{c.ctaLabel}</a>}</div>
        </div>);
      }
      default: return null;
    }
  };

  const fonts = fontsHref(d);
  return (
    <div className={designClasses(site.themeCode, d)} style={designVars(d)} data-preview={preview ? '1' : undefined}>
      {fonts && <><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" /><link rel="stylesheet" href={fonts} precedence="default" /></>}
      <SiteProvider data={data} base={base} preview={preview}>
        <div className={`vs${d.backgroundImageKey ? ' has-bg-img' : ''}`} style={d.backgroundImageKey ? ({ '--vs-page-img': `url("${mediaUrl(d.backgroundImageKey)}")` } as CSSProperties) : undefined}>
          <a className="vs-skip" href="#contenu">Aller au contenu</a>
          {header && (
            <header data-section-key={header.key} className={`vs-header vs-l-${header.layout}${site.nav.sticky !== false ? ' is-sticky' : ''}`}>
              <div className="vs-wrap vs-header-in">
                <a className="vs-brand" href={base || '/'}>{logo ? <img src={logo} alt="" width={44} height={44} /> : <span className="vs-brand-mark" aria-hidden>{initials(siteName)}</span>}<span className="vs-brand-name">{siteName}</span></a>
                <Menu>
                  {page !== 'home' && <li><a href={base || '/'}>Accueil</a></li>}
                  {navTargets.slice(0, 7).map((s) => <li key={s.key}><a href={href('#' + s.key)}>{navLabel(s)}</a></li>)}
                </Menu>
                <div className="vs-header-actions">
                  {site.nav.showLang && <LangSwitch />}
                  {ctaTarget !== 'none' && <a className="vs-btn vs-btn-main sm" href={href(ctaTarget)}>{ctaLabel}</a>}
                </div>
              </div>
            </header>
          )}
          <main id="contenu">{shown.map(renderSection)}</main>
          {footer && (
            <footer data-section-key={footer.key} className={`vs-footer vs-l-${footer.layout}`}>
              <div className="vs-wrap">
                {footer.layout === 'big' && <p className="vs-footer-word" aria-hidden>{siteName}</p>}
                <div className="vs-footer-grid">
                  <div><a className="vs-brand" href={base || '/'}>{logo ? <img src={logo} alt="" width={36} height={36} /> : <span className="vs-brand-mark" aria-hidden>{initials(siteName)}</span>}<span className="vs-brand-name">{siteName}</span></a>
                    {(footer.content.body || contest.organizerName) && <p>{footer.content.body || `Organisé par ${contest.organizerName}`}</p>}</div>
                  {footer.layout !== 'simple' && <nav aria-label="Liens du pied de page"><ul>{navTargets.slice(0, 6).map((s) => <li key={s.key}><a href={href('#' + s.key)}>{navLabel(s)}</a></li>)}<li><a href={`${base}/reglement`}>Règlement</a></li></ul></nav>}
                  {footer.layout !== 'simple' && (sc.instagramUrl || sc.facebookUrl || sc.contactEmail) && <ul className="vs-footer-social">{sc.instagramUrl && <li><a href={sc.instagramUrl} target="_blank" rel="noopener noreferrer">Instagram</a></li>}{sc.facebookUrl && <li><a href={sc.facebookUrl} target="_blank" rel="noopener noreferrer">Facebook</a></li>}{sc.contactEmail && <li><a href={`mailto:${sc.contactEmail}`}>{sc.contactEmail}</a></li>}</ul>}
                </div>
                <p className="vs-footer-legal"><span>© {new Date().getFullYear()} {siteName}</span><a href="https://votally.com" rel="noopener">Propulsé par VOTALLY</a></p>
              </div>
            </footer>
          )}
        </div>
      </SiteProvider>
    </div>
  );
}
