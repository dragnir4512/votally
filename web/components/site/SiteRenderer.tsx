// Rendu d'un mini-site VOTALLY. Composant partagé : rendu côté serveur pour le public (SEO, rapidité),
// et côté navigateur dans l'éditeur (aperçu en direct). Aucune donnée saisie deux fois : chaque champ vide
// d'une section est rempli automatiquement avec les données de l'événement.
// L'apparence vient de la thématique (lib/site/thematiques.ts) : composition de l'accueil, cartes, podium,
// navigation et tokens ; l'organisateur l'ajuste dans son cadre (couleurs, polices, fond, logo, images).
import { participantWords } from '../../lib/site/words';
import type { CSSProperties, ReactNode } from 'react';
import { platformHref } from '../../lib/legal';
import { formatXaf, initials, mediaUrl } from '../../lib/format';
import { ticketSalesOpen } from '../../lib/types';
import { contrast, designClasses, designVars, fontsHref, onColor, type ResolvedSite, type Section, type SiteData } from '../../lib/site/model';
import { ownChoices, readableTone, sheetSkin, thematiqueClasses, thematiqueDesign, thematiqueFor, thematiqueVars, universeOf, type KitId, type SheetSkin, type Thematique } from '../../lib/site/thematiques';
import { CategoryLink, Countdown, ParticipantsBlock, RankingBlock, ShareBlock, SiteNav, SiteProvider, TicketButton, type NavEntry } from './islands';

export type SitePage = 'home' | 'candidates' | 'ranking' | 'rules' | 'about';

type Props = { site: ResolvedSite; data: SiteData; base: string; page?: SitePage; preview?: boolean };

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
    if (v === 'vote' || v === 'candidates') { const k = anchorOf('participants'); return k && page === 'home' ? anchor(k) : `${base}/candidats`; }
    if (v === 'ranking') { const k = anchorOf('ranking'); return k && page === 'home' ? anchor(k) : `${base}/classement`; }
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

/** Titre avec, pour les thématiques à empattement, le dernier mot en italique (comme sur les affiches de gala). */
function Title({ text, th }: { text: string; th: Thematique }) {
  if (!th.heading.italicAccent) return <>{text}</>;
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return <>{text}</>;
  return <>{words.slice(0, -1).join(' ')} <em>{words.at(-1)}</em></>;
}

/** Thématique et design final d'un site (aussi utilisé par l'éditeur pour ses vignettes). */
export function siteLook(site: ResolvedSite, data: SiteData) {
  const th = thematiqueFor(universeOf(data.eventType?.code, data.platformCategory?.code), site.themeCode);
  const d = thematiqueDesign(th, ownChoices(site.themeCode, site.design));
  return { th, d };
}

/** Toutes les variables CSS d'un site : design, thème et teintes de texte toujours lisibles sur ses fonds. */
export function lookVars(th: Thematique, d: ReturnType<typeof thematiqueDesign>): Record<string, string> {
  const { primary, accent, background, surface, text } = d.colors;
  const vars = { ...(designVars(d) as Record<string, string>), ...thematiqueVars(th) };
  // Texte lisible sur la couleur secondaire (bandeaux, cartes) quelle qu'elle soit.
  vars['--vs-on-surface'] = contrast(text, surface) >= 4.5 ? text : onColor(surface);
  vars['--vs-link'] = readableTone(primary, background, surface);
  // Anciennes thématiques : petits textes et chiffres colorés foncés (ou éclaircis) juste assez pour être lus.
  if (!th.kit) {
    const tone = { primary: vars['--vs-link'], accent: readableTone(accent, background, surface), text: 'var(--vs-text)' };
    vars['--th-eyebrow'] = tone[th.roles.eyebrow]; vars['--th-number'] = tone[th.roles.number];
  }
  return vars;
}

/** Refonte (capture 18) : apparence du mini-site publiée, réutilisée par les pages hors sections (profil d'un candidat). */
export interface SiteSkin { style: Record<string, string>; fonts: string | null; dark: boolean; primary: string; kit?: KitId; sheet?: SheetSkin | null }
export function siteSkin(site: ResolvedSite, data: SiteData): SiteSkin {
  const { th, d } = siteLook(site, data);
  const style = lookVars(th, d);
  return { style, kit: th.kit, sheet: sheetSkin(th, d), fonts: fontsHref(d), dark: contrast(d.colors.background, '#000000') < 7, primary: style['--vs-primary'] ?? d.colors.primary };
}

export default function SiteRenderer({ site, data, base, page = 'home', preview = false }: Props) {
  const { contest, candidates } = data;
  const categories = data.categories ?? [];
  const sc = (contest.siteContent ?? {}) as Record<string, string | undefined>;
  const { th, d } = siteLook(site, data);
  const href = makeHref(site, base, page);
  // Nom, logo et bannière : ceux de l'événement (source unique, capture 20).
  const logoKey = typeof contest.theme?.logoKey === 'string' ? contest.theme.logoKey : null;
  const logo = mediaUrl(logoKey);
  const banner = mediaUrl(contest.bannerKey);
  const siteName = contest.name;
  // Billetterie seule : l'état et le compte à rebours suivent la date de l'événement et la vente des billets.
  const ticketingOnly = contest.eventMode === 'ticketing_only';
  const info = data.eventInfo ?? null;
  const eventStart = ticketingOnly && info?.date && /^\d{4}-\d{2}-\d{2}$/.test(info.date) ? `${info.date}T${info.startTime ?? '00:00'}:00+01:00` : null;
  const eventOver = eventStart ? Date.parse(`${info!.date}T23:59:59+01:00`) < Date.now() : false;
  const closed = ticketingOnly ? contest.status === 'closed' || eventOver
    : contest.status === 'closed' || (contest.endsAt ? Date.parse(contest.endsAt) <= Date.now() : false);
  const upcoming = ticketingOnly ? false : contest.startsAt ? Date.parse(contest.startsAt) > Date.now() : false;
  const live = !closed && !upcoming && contest.status === 'active';
  const cancelled = !!contest.cancelledAt;
  const statusText = cancelled ? 'Événement annulé' : ticketingOnly
    ? (closed ? 'Événement terminé' : contest.status === 'paused' || data.ticketingEnabled === false ? 'Ventes en pause' : 'Billets en vente')
    : closed ? 'Votes clôturés' : contest.status === 'paused' ? 'Votes en pause' : upcoming && contest.startsAt ? `Ouverture le ${fmtDate(contest.startsAt)}` : 'Les votes sont ouverts';
  const ticketFrom = data.ticketTypes.length ? Math.min(...data.ticketTypes.map((t) => t.priceXaf)) : null;
  const words = participantWords(candidates.map((c) => c.kind), data.eventType);
  const kindWord = words.many;
  const priceText = ticketingOnly ? (ticketFrom ? `billets dès ${formatXaf(ticketFrom, 'fr')}` : ticketFrom === 0 ? 'billets gratuits' : 'billetterie') : contest.voteType === 'free' ? 'Vote gratuit' : `${formatXaf(contest.votePriceXaf, 'fr')} le vote`;
  const resultsPublic = contest.resultsDisplay !== 'hidden';
  // Un lien « Billets » n'est proposé que si le site a réellement une section Billets où acheter (sinon : bouton sans effet).
  const canBuyTickets = data.ticketTypes.length > 0 && (preview || ticketSalesOpen(contest)) && site.sections.some((s) => s.kind === 'tickets');
  const wantedCta = site.nav.ctaTarget ?? (canBuyTickets && (ticketingOnly || !site.sections.some((s) => s.kind === 'participants')) ? 'tickets' : ticketingOnly ? 'none' : 'vote');
  // Le bouton suit l'état de l'événement : plus de « Voter » une fois les votes clos, plus de « Billets » une fois la vente fermée.
  const ctaTarget = wantedCta === 'vote' && closed && resultsPublic ? 'ranking' : wantedCta === 'tickets' && !canBuyTickets ? 'none' : wantedCta;
  const NAV_PARTICIPANTS = data.eventType?.participantLabelPlural ?? 'Participants';
  const ctaLabel = (ctaTarget === wantedCta && site.nav.ctaLabel) || (ctaTarget === 'tickets' ? 'Billets' : ctaTarget === 'ranking' ? (closed ? 'Résultats' : 'Classement') : live ? 'Voter' : NAV_PARTICIPANTS);

  // Sections affichées selon la page (les anciennes adresses /candidats, /classement, /reglement, /a-propos restent valides)
  const body = site.sections.filter((s) => s.kind !== 'header' && s.kind !== 'footer');
  const header = site.sections.find((s) => s.kind === 'header');
  const footer = site.sections.find((s) => s.kind === 'footer');
  const pick = (kind: Section['kind'], fallback: Section): Section[] => { const f = body.filter((s) => s.kind === kind); return f.length ? f.slice(0, 1) : [fallback]; };
  const shown: Section[] = page === 'home' ? body
    : page === 'candidates' ? pick('participants', { key: 'participants', kind: 'participants', isVisible: true, layout: 'grid', content: {} }).map((s) => ({ ...s, content: s.content.categoryId || (s.content.filterKind && s.content.filterKind !== 'all')
      // Une section limitée à une catégorie (ou à un genre) ne doit pas cacher les autres participants sur leur page complète.
      ? { show: s.content.show, limit: 200 } : { ...s.content, limit: 200 } }))
    : page === 'ranking' ? [{ key: 'classement', kind: 'ranking', isVisible: true, layout: 'podium', content: { ...(body.find((s) => s.kind === 'ranking')?.content ?? {}), limit: 200 } }]
    : page === 'rules' ? [{ key: 'reglement', kind: 'custom', isVisible: true, layout: 'text', content: { eyebrow: 'Informations officielles', title: 'Règlement', body: contest.rules || 'Le règlement n’a pas encore été publié.' } }]
    : [...pick('about', { key: 'presentation', kind: 'about', isVisible: true, layout: 'two-columns', content: {} }), ...body.filter((s) => s.kind === 'contact')];

  // ---------- Ce que chaque section afficherait (le menu ne propose jamais une rubrique vide) ----------
  const aboutMain = (s: Section) => s.content.body || sc.concept || contest.description;
  const aboutCards = (s: Section) => [
    sc.objectives && { icon: 'star', t: 'Notre ambition', p: sc.objectives },
    (sc.location || sc.eligibility) && { icon: 'pin', t: 'Infos pratiques', p: [sc.location && `Lieu : ${sc.location}`, sc.eligibility && `Participation : ${sc.eligibility}`].filter(Boolean).join('\n') },
    (s.content.show ?? {}).rules !== false && contest.rules && { icon: 'help', t: 'Règlement', p: contest.rules.length > 280 ? contest.rules.slice(0, 280) + '…' : contest.rules, link: `${base}/reglement` },
  ].filter(Boolean) as { icon: string; t: string; p: string; link?: string }[];
  const photos = data.media.filter((m) => m.kind === 'photo' && m.uploadKey);
  const vids = data.media.filter((m) => m.kind === 'video' && m.videoUrl);
  const contactRows = (s: Section) => [
    sc.contactEmail && { icon: 'mail', label: 'Email', value: sc.contactEmail, href: `mailto:${sc.contactEmail}` },
    sc.contactPhone && { icon: 'phone', label: 'Téléphone', value: sc.contactPhone, href: `tel:${sc.contactPhone.replace(/\s/g, '')}` },
    sc.location && { icon: 'pin', label: 'Lieu', value: sc.location },
    ...(s.content.items ?? []).map((it) => ({ icon: 'star', label: it.label ?? it.title ?? '', value: it.text ?? it.value ?? '', href: it.href ?? undefined })),
  ].filter(Boolean) as { icon: string; label: string; value: string; href?: string }[];
  const socials = [['Instagram', sc.instagramUrl], ['Facebook', sc.facebookUrl], ['Site officiel', sc.websiteUrl]].filter(([, u]) => u) as [string, string][];
  const hasContent = (s: Section): boolean => {
    switch (s.kind) {
      case 'about': return !!aboutMain(s) || aboutCards(s).length > 0;
      case 'schedule': case 'partners': return (s.content.items ?? []).length > 0;
      case 'faq': return (s.content.items ?? []).some((it) => it.title);
      case 'participants': return candidates.length > 0;
      case 'categories': return categories.length > 0;
      case 'gallery': return photos.length > 0;
      case 'videos': return vids.length > 0;
      case 'ranking': return resultsPublic && candidates.length > 0;
      case 'results': return closed && resultsPublic;
      case 'tickets': return data.ticketingEnabled !== false && data.ticketTypes.length > 0;
      case 'contact': return contactRows(s).length > 0 || socials.length > 0;
      default: return false;
    }
  };
  const NAV_LABEL: Record<string, string> = { about: 'À propos', schedule: 'Programme', participants: data.eventType?.participantLabelPlural ?? 'Participants', categories: 'Catégories', ranking: 'Classement', results: 'Résultats', tickets: 'Billetterie', gallery: 'Album', videos: 'Vidéos', faq: 'Aide', contact: 'Contact', partners: 'Partenaires' };
  const navLabel = (s: Section) => (s.content.eyebrow && s.content.eyebrow.length < 22 ? s.content.eyebrow : s.kind === 'participants' && s.content.title && s.content.title.length < 22 ? s.content.title : NAV_LABEL[s.kind] ?? s.kind);
  const entries: NavEntry[] = [{ href: base || '/', label: 'Accueil', current: page === 'home', icon: 'home' }];
  const pushEntry = (e: NavEntry) => { if (!entries.some((x) => x.href === e.href)) entries.push(e); };
  const participantsPage: NavEntry | null = candidates.length ? { href: `${base}/candidats`, label: NAV_LABEL.participants!, current: page === 'candidates', icon: 'people' } : null;
  const rankingPage: NavEntry | null = resultsPublic && candidates.length ? { href: `${base}/classement`, label: 'Classement', current: page === 'ranking', icon: 'podium' } : null;
  for (const s of body) {
    if (!hasContent(s)) continue;
    if (s.kind === 'participants') { if (participantsPage) pushEntry({ ...participantsPage, label: navLabel(s) }); }
    else if (s.kind === 'ranking') { if (rankingPage) pushEntry(rankingPage); }
    else if (NAV_LABEL[s.kind]) pushEntry({ href: href('#' + s.key), label: navLabel(s), icon: s.kind === 'tickets' ? 'ticket' : 'info' });
  }
  if (participantsPage) pushEntry(participantsPage);
  if (rankingPage) pushEntry(rankingPage);
  if (contest.rules) pushEntry({ href: `${base}/reglement`, label: 'Règlement', current: page === 'rules', icon: 'info' });
  const ticketsEntry = entries.find((e) => e.icon === 'ticket');
  const tabs = [entries[0]!, participantsPage, rankingPage ?? ticketsEntry].filter(Boolean) as NavEntry[];

  const heading = (s: Section, def: { eyebrow?: string; title: string; subtitle?: string | null; icon?: string }) => {
    const eyebrow = s.content.eyebrow ?? def.eyebrow; const title = s.content.title || def.title; const sub = s.content.subtitle ?? def.subtitle;
    return (
      <header className="vs-head">
        {eyebrow && <p className="vs-eyebrow">{def.icon && <Icon name={def.icon} />}{eyebrow}</p>}
        <h2 className="vs-h2"><Title text={title} th={th} /></h2>
        {sub && <p className="vs-sub">{sub}</p>}
      </header>
    );
  };

  const countdownTarget = cancelled ? null : ticketingOnly ? (eventStart && Date.parse(eventStart) > Date.now() ? eventStart : null) : upcoming ? contest.startsAt : !closed ? contest.endsAt : null;
  const countdownLabel = ticketingOnly ? 'L’événement commence dans' : upcoming ? 'Ouverture des votes dans' : 'Clôture des votes dans';

  const renderHero = (s: Section): ReactNode => {
    const c = s.content; const show = c.show ?? {};
    const img = mediaUrl(c.imageKey ?? null) ?? banner;
    const title = c.title || contest.name;
    // Les titres géants (affiche, scène, une) se réduisent pour les noms longs : aucun mot ne déborde.
    const longest = Math.max(...title.split(/\s+/).map((w) => w.length), 1);
    const fit = { '--fit': Math.min(1, 7 / longest, title.length > 24 ? 24 / title.length + .15 : 1).toFixed(3) } as CSSProperties;
    const sub = c.subtitle ?? sc.tagline ?? contest.description;
    const overlay = (c.overlay ?? 50) / 100;
    const primary = ticketingOnly
      ? <a className="vs-btn vs-btn-main lg" href={href(c.ctaHref, canBuyTickets && !closed ? 'tickets' : 'about')}>{c.ctaLabel || (canBuyTickets && !closed ? 'Réserver mes billets' : 'Infos pratiques')}</a>
      : <a className="vs-btn vs-btn-main lg" href={href(c.ctaHref, closed && resultsPublic && !cancelled ? 'ranking' : 'vote')}>{c.ctaLabel || (closed && resultsPublic && !cancelled ? 'Voir les résultats' : live ? 'Voter maintenant' : `Découvrir les ${kindWord}`)}</a>;
    const secondary = show.secondary !== false && (ticketingOnly
      ? <a className="vs-btn vs-btn-ghost lg" href={href(c.secondaryHref, 'about')}>{c.secondaryLabel || 'L’événement'}</a>
      : <a className="vs-btn vs-btn-ghost lg" href={href(c.secondaryHref, canBuyTickets ? 'tickets' : resultsPublic ? 'ranking' : 'about')}>{c.secondaryLabel || (canBuyTickets ? 'Acheter un billet' : resultsPublic ? 'Le classement' : 'L’événement')}</a>);
    const status = <p className="vs-status"><span className={`vs-dot${live ? ' is-live' : ''}`} aria-hidden />{c.eyebrow || statusText}</p>;
    const cd = countdownTarget && show.countdown !== false
      ? <div className="vs-hero-count"><small>{countdownLabel}</small><Countdown target={countdownTarget} label={countdownLabel} compact /></div> : null;
    const stats = show.stats !== false && (ticketingOnly ? (
      <dl className="vs-hero-stats">
        {info?.date && <div><dt>Date</dt><dd>{new Date(`${info.date}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short' })}</dd></div>}
        {info?.startTime && <div><dt>Début</dt><dd>{info.startTime.replace(':', 'h')}</dd></div>}
        {ticketFrom !== null && <div><dt>Billets dès</dt><dd>{formatXaf(ticketFrom, 'fr')}</dd></div>}
      </dl>
    ) :
      <dl className="vs-hero-stats">
        <div><dt>{kindWord}</dt><dd>{String(candidates.length).padStart(2, '0')}</dd></div>
        <div><dt>Vote</dt><dd>{contest.voteType === 'free' ? 'Gratuit' : formatXaf(contest.votePriceXaf, 'fr')}</dd></div>
        {(contest.endsAt || contest.startsAt) && <div><dt>{upcoming ? 'Ouverture' : 'Clôture'}</dt><dd>{fmtDate((upcoming ? contest.startsAt : contest.endsAt) ?? contest.startsAt!)}</dd></div>}
      </dl>);
    const copy = (extra?: ReactNode) => (
      <div className="vs-hero-copy">
        {status}
        <h1 className="vs-h1"><Title text={title} th={th} /></h1>
        {sub && <p className="vs-lead">{sub}</p>}
        <div className="vs-actions">{primary}{secondary}</div>
        {extra}
      </div>
    );
    const media = (cls = 'vs-hero-media') => (
      <figure className={cls}>{img ? <img src={img} alt="" fetchPriority="high" /> : logo ? <img className="is-logo" src={logo} alt="" /> : <span className="vs-mono" aria-hidden>{initials(contest.name)}</span>}</figure>
    );
    const wrapHero = (inner: ReactNode, extra = '', style?: CSSProperties) => (
      <section key={s.key} id={s.key} data-section-key={s.key} className={`vs-sec vs-hero vs-hero-${th.hero} vs-l-${s.layout}${img ? ' has-img' : ''} ${extra}`} style={style}>{inner}</section>
    );
    const faces = candidates.filter((x) => x.imageKey).slice(0, 6);
    switch (th.hero) {
      case 'cover':
        return wrapHero(<>
          {img && <img className="vs-hero-bg" src={img} alt="" fetchPriority="high" />}
          <div className="vs-wrap vs-hero-in">{logo && <img className="vs-hero-logo" src={logo} alt="" />}{copy(<>{cd}{stats}</>)}</div>
        </>, '', { '--vs-overlay': String(overlay) } as CSSProperties);
      case 'arch':
        return wrapHero(<div className="vs-wrap vs-hero-in">
          {copy(<>{cd}</>)}
          <div className="vs-arch-col">{media('vs-arch-frame')}{stats}</div>
        </div>);
      case 'masthead':
        return wrapHero(<div className="vs-wrap">
          <div className="vs-mast-top"><span>{contest.organizerName ?? siteName}</span><span>{status}</span><span>{contest.endsAt ? fmtDate(contest.endsAt) : sc.location ?? ''}</span></div>
          <h1 className="vs-h1 vs-mast-title" style={fit}><Title text={title} th={th} /></h1>
          <div className="vs-mast-grid">
            {media()}
            <div className="vs-mast-side">{sub && <p className="vs-lead">{sub}</p>}<div className="vs-actions">{primary}{secondary}</div>{cd}{stats}</div>
          </div>
        </div>);
      case 'poster':
        return wrapHero(<>
          <span className="vs-poster-band" aria-hidden />
          <div className="vs-wrap vs-hero-in">
            <div className="vs-hero-copy">
              {status}
              <h1 className="vs-h1 vs-poster-title" style={fit}>{title.split(/\s+/).map((w, i) => <span key={i}>{w} </span>)}</h1>
              {sub && <p className="vs-lead">{sub}</p>}
              <div className="vs-actions">{primary}{secondary}</div>
            </div>
            <div className="vs-poster-side">{media()}{cd}{stats}</div>
          </div>
        </>);
      case 'mosaic':
        return wrapHero(<div className="vs-wrap vs-hero-in">
          {copy(<>{cd}{stats}</>)}
          <div className={`vs-mosaic n-${Math.max(faces.length, img ? 1 : 0)}`} aria-hidden="true">
            {faces.length >= 3 ? faces.map((f) => <img key={f.id} src={mediaUrl(f.imageKey)!} alt="" />) : media('vs-mosaic-one')}
          </div>
          {candidates.length > 0 && <div className="vs-ticker" aria-hidden="true"><div>{[0, 1].map((k) => <span key={k}>{candidates.map((x) => <b key={x.id}>{x.name}</b>)}</span>)}</div></div>}
        </div>);
      case 'stage':
        return wrapHero(<>
          {img && <img className="vs-hero-bg" src={img} alt="" fetchPriority="high" />}
          <div className="vs-wrap vs-hero-in">
            {copy(<>{cd}</>)}
            {candidates.length > 0 && <ol className="vs-lineup" aria-label="Programmation">{candidates.slice(0, 8).map((x) => <li key={x.id}><span>{String(x.number).padStart(2, '0')}</span>{x.name}</li>)}</ol>}
          </div>
        </>, '', { '--vs-overlay': String(Math.max(overlay, 0.55)) } as CSSProperties);
      case 'seal':
        return wrapHero(<div className="vs-wrap vs-hero-in">
          <div className="vs-seal" aria-hidden="true">{logo ? <img src={logo} alt="" /> : <span>{initials(siteName)}</span>}</div>
          {copy(<>{cd}{stats}</>)}
          {img && <figure className="vs-seal-banner"><img src={img} alt="" /></figure>}
        </div>);
      case 'offset':   // Signature : texte décalé à gauche, grande photo à droite, repères sous un filet
        return wrapHero(<div className="vs-wrap vs-hero-in">
          {copy(<>{cd}</>)}
          {media()}
          {stats}
        </div>);
      case 'cinema':   // Spotlight : photo plein écran sous un voile, texte en bas
        return wrapHero(<>
          {img ? <img className="vs-hero-bg" src={img} alt="" fetchPriority="high" /> : <span className="vs-cinema-mono" aria-hidden="true">{initials(contest.name)}</span>}
          <div className="vs-wrap vs-hero-in">
            <div className="vs-hero-copy">
              {status}
              <h1 className="vs-h1" style={{ '--fit': Math.min(1, title.length > 26 ? Math.max(.62, 26 / title.length) : 1).toFixed(3) } as CSSProperties}>{title}</h1>
              {sub && <p className="vs-lead">{sub}</p>}
              <div className="vs-actions">{primary}{secondary}</div>
            </div>
            {(cd || stats) && <div className="vs-cinema-foot">{cd}{stats}</div>}
          </div>
        </>, '', { '--vs-overlay': String(overlay) } as CSSProperties);
      case 'grid':   // Horizon : l'essentiel, la photo, puis les chiffres clés dans une même grille
        return wrapHero(<div className="vs-wrap vs-hero-in">
          {copy()}
          {media()}
          {(cd || stats) && <div className="vs-grid-facts">{stats}{cd}</div>}
        </div>);
      case 'split':
      default:
        return wrapHero(<div className="vs-wrap vs-hero-in">{copy(<>{cd}{stats}</>)}{media()}</div>);
    }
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
      case 'hero': return renderHero(s);
      case 'countdown': {
        const target = c.targetDate || countdownTarget;
        if (!target) return preview ? wrap(<p className="vs-empty">Ajoutez des dates à l’événement pour afficher le compte à rebours.</p>) : null;
        const label = c.title || countdownLabel;
        return wrap(<div className="vs-countdown-box"><p className="vs-eyebrow"><Icon name="clock" />{label}</p><Countdown target={target} label={label} /><p className="vs-sub">{fmtDateTime(target)}</p></div>);
      }
      case 'about': {
        const main = aboutMain(s); const cards = aboutCards(s);
        if (!main && !cards.length) return preview ? wrap(<>{heading(s, { eyebrow: 'À propos', title: contest.name })}<p className="vs-empty">Ajoutez une description à l’événement : elle s’affichera ici automatiquement.</p></>) : null;
        return wrap(<>
          {heading(s, { eyebrow: 'À propos', title: s.layout === 'two-columns' ? contest.name : `À propos de ${contest.name}` })}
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
        const w = c.filterKind && c.filterKind !== 'all' && page === 'home' ? participantWords([c.filterKind], data.eventType) : words;
        const word = w.many;
        // Mini-site (choix de Dorcas, 18/12) : bloc « Comment voter » en 3 étapes avant les participants, tant que les votes ne sont pas clos.
        const howto = page === 'home' && !ticketingOnly && !closed && !cancelled && show.howto !== false && (
          <ol className="vs-howto" aria-label="Comment voter">
            <li className="vs-card"><b aria-hidden="true">1</b><span><strong>Choisis ton favori</strong><small>Ouvre sa fiche ou sélectionne-le dans la liste.</small></span></li>
            <li className="vs-card"><b aria-hidden="true">2</b><span><strong>{contest.voteType === 'free' ? 'Vote avec ton numéro' : 'Paie ton vote'}</strong><small>{contest.voteType === 'free' ? 'Gratuit, sans inscription.' : `${formatXaf(contest.votePriceXaf, 'fr')} le vote, par Mobile Money.`}</small></span></li>
            <li className="vs-card"><b aria-hidden="true">3</b><span><strong>Suis le classement</strong><small>{contest.resultsDisplay === 'realtime' ? 'Mis à jour en direct.' : contest.resultsDisplay === 'hidden' ? 'Annoncé par l’organisateur.' : 'Dévoilé à la clôture.'}</small></span></li>
          </ol>);
        return wrap(<>
          {howto}
          {heading(s, { eyebrow: `${String(list.length).padStart(2, '0')} ${word}`, title: page === 'candidates' ? `${w.all} les ${word}` : `Les ${word}`, subtitle: live ? 'Choisissez vos favoris et soutenez-les.' : null })}
          <ParticipantsBlock candidates={list} categories={categories} card={th.card} kindLabel={word} allLabel={w.all} maxChoices={contest.maxChoicesPerVote}
            show={{ number: show.number !== false, description: show.description !== false, search: show.search !== false && list.length > 6, categories: show.categories !== false, vote: show.vote !== false, votes: show.votes !== false && contest.resultsDisplay === 'realtime' }} />
        </>);
      }
      case 'categories': {
        if (!categories.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Catégories', title: 'Les catégories' })}
          {categories.length ? <ul className="vs-cats">{categories.map((k, i) => {
            const n = candidates.filter((x) => x.categoryId === k.id).length;
            const inner = <><span className="vs-cat-num">{String(i + 1).padStart(2, '0')}</span><h3>{k.name}</h3>{k.description && <p>{k.description}</p>}<small>{n} {n > 1 ? kindWord : words.one}</small></>;
            // Une catégorie avec des participants ouvre leur liste filtrée ; une catégorie vide reste une simple information.
            const pk = site.sections.find((x) => x.kind === 'participants')?.key;
            const to = pk && page === 'home' ? `#${pk}` : `${base}/candidats?categorie=${encodeURIComponent(k.id)}`;
            return <li key={k.id}>{n > 0
              ? <CategoryLink categoryId={k.id} href={to} className="vs-card vs-cat-link">{inner}<span className="vs-cat-go">Voir les {kindWord}<span aria-hidden="true"> →</span></span></CategoryLink>
              : <div className="vs-card vs-cat-empty">{inner}</div>}</li>;
          })}</ul>
            : <p className="vs-empty">Créez des catégories dans l’onglet Votes : elles apparaîtront ici.</p>}
        </>);
      }
      case 'gallery': {
        const list = photos.slice(0, c.limit ?? 60);
        if (!list.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Album', title: 'En images' })}
          {list.length ? <ul className={`vs-gallery${list.length < 5 ? ' is-few' : ''}`}>{list.map((m) => { const src = mediaUrl(m.uploadKey)!; return <li key={m.id}><a href={src} target="_blank" rel="noopener"><img src={src} alt={m.caption ?? ''} loading="lazy" /></a>{m.caption && <span>{m.caption}</span>}</li>; })}</ul>
            : <p className="vs-empty">Ajoutez des photos dans la médiathèque de l’éditeur.</p>}
        </>);
      }
      case 'videos': {
        const list = vids.slice(0, c.limit ?? 24);
        if (!list.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Vidéos', title: 'À regarder' })}
          {list.length ? <ul className="vs-videos">{list.map((m) => { const e = videoEmbed(m.videoUrl!); return <li key={m.id} className="vs-card">{e ? <div className="vs-embed"><iframe src={e} title={m.caption ?? 'Vidéo'} loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" /></div> : <a className="vs-video-link" href={m.videoUrl!} target="_blank" rel="noopener noreferrer"><Icon name="play" />Voir sur {platformOf(m.videoUrl!)}</a>}{m.caption && <p>{m.caption}</p>}</li>; })}</ul>
            : <p className="vs-empty">Ajoutez des liens YouTube, Vimeo, TikTok… dans la médiathèque.</p>}
        </>);
      }
      case 'ranking': {
        if (!resultsPublic && !preview && page !== 'ranking') return null;
        const full = page === 'ranking';
        return wrap(<>
          {heading(s, { eyebrow: !resultsPublic || (!closed && contest.resultsDisplay !== 'realtime') ? 'Classement' : closed ? 'Classement final' : 'En temps réel', title: 'Le classement',
            subtitle: closed || !resultsPublic ? null : contest.resultsDisplay === 'realtime' ? 'Mis à jour avec les votes validés.' : 'Dévoilé à la clôture des votes.' })}
          <RankingBlock podium={th.podium} limit={c.limit ?? 10} closed={closed} full={full} />
          {!full && <p className="vs-more"><a className="vs-btn vs-btn-ghost" href={`${base}/classement`}>Voir le classement complet</a></p>}
        </>, full ? 'is-page' : '');
      }
      case 'results':
        return wrap(<>{heading(s, { eyebrow: 'Résultats', title: closed ? 'Les lauréats' : 'Résultats officiels' })}<RankingBlock podium={th.podium} limit={c.limit ?? 3} closed={closed} final /></>);
      case 'tickets': {
        const types = data.ticketTypes;
        // Billetterie désactivée : section absente du site public (aperçu : simple rappel pour l'organisateur).
        if (data.ticketingEnabled === false) {
          return preview ? wrap(<>{heading(s, { eyebrow: 'Billetterie', title: 'Réservez votre place' })}<p className="vs-empty">Billetterie désactivée : cette section est masquée sur le site public. Active-la dans l’onglet Billetterie du tableau de bord.</p></>) : null;
        }
        if (!types.length && !preview) return null;
        const from = types.length ? Math.min(...types.map((t) => t.priceXaf)) : null;
        const soon = (t: { salesStartAt?: string | null }) => !!t.salesStartAt && new Date(t.salesStartAt).getTime() > Date.now();
        return wrap(<>
          {heading(s, { eyebrow: 'Billetterie', title: cancelled ? 'Les billets' : 'Réservez votre place', subtitle: cancelled ? 'Événement annulé : la vente est fermée.' : null })}
          {types.length ? <ul className="vs-tickets">{types.map((t) => <li key={t.id} className="vs-card vs-ticket"><h3>{t.name}</h3><p className="vs-price">{t.priceXaf === 0 ? 'Gratuit' : formatXaf(t.priceXaf, 'fr')}</p>{t.description && <p>{t.description}</p>}{t.accessConditions && <p className="vs-ticket-conditions">{t.accessConditions}</p>}{soon(t) && <p className="vs-ticket-soon">Bientôt en vente</p>}</li>)}</ul>
            : <p className="vs-empty">Créez des tarifs dans l’onglet Billetterie : ils apparaîtront ici.</p>}
          {types.length > 0 && ticketSalesOpen(contest) && <TicketButton priceFrom={from} />}
        </>);
      }
      case 'partners': {
        const items = c.items ?? [];
        if (!items.length && !preview) return null;
        const logos = items.map((it, i) => { const img = mediaUrl(it.imageKey ?? null); const inner = <>{img ? <img src={img} alt={it.title ?? 'Partenaire'} loading="lazy" /> : <span className="vs-partner-name">{it.title}</span>}{s.layout === 'cards' && it.text && <p>{it.text}</p>}</>; return <li key={i} className={s.layout === 'cards' ? 'vs-card' : ''}>{it.href ? <a href={href(it.href)} target="_blank" rel="noopener noreferrer sponsored">{inner}</a> : inner}</li>; });
        return wrap(<>
          {heading(s, { eyebrow: 'Partenaires', title: 'Ils nous accompagnent' })}
          {items.length ? (s.layout === 'marquee' ? <div className="vs-marquee"><ul>{logos}</ul><ul aria-hidden="true">{logos}</ul></div> : <ul className="vs-partners">{logos}</ul>)
            : <p className="vs-empty">Ajoutez les logos de vos partenaires dans le panneau de la section.</p>}
        </>);
      }
      case 'faq': {
        const items = (c.items ?? []).filter((it) => it.title);
        if (!items.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Aide', title: 'Questions fréquentes' })}
          <div className="vs-faq">{items.map((it, i) => <details key={i} className="vs-card"><summary>{it.title}</summary><p>{it.text}</p></details>)}</div>
        </>);
      }
      case 'contact': {
        const rows = contactRows(s);
        if (!rows.length && !socials.length && !preview) return null;
        return wrap(<>
          {heading(s, { eyebrow: 'Contact', title: 'Restons en contact', subtitle: contest.organizerName ? `Organisé par ${contest.organizerName}` : null })}
          <div className="vs-contact">{rows.map((r) => <div key={r.label + r.value} className="vs-card"><Icon name={r.icon} /><small>{r.label}</small>{r.href ? <a href={href(r.href)}>{r.value}</a> : <b>{r.value}</b>}</div>)}
            {socials.length > 0 && <div className="vs-card vs-socials"><Icon name="spark" /><small>Réseaux</small>{socials.map(([l, u]) => <a key={l} href={u} target="_blank" rel="noopener noreferrer">{l} ↗</a>)}</div>}
            {!rows.length && !socials.length && <p className="vs-empty">Renseignez email, téléphone et réseaux dans la configuration de l’événement.</p>}</div>
        </>);
      }
      case 'stats': {
        const items = c.items?.length ? c.items : [
          ticketingOnly ? null : { value: String(candidates.length), label: kindWord },
          !ticketingOnly && categories.length ? { value: String(categories.length), label: 'catégories' } : null,
          ticketingOnly ? (ticketFrom !== null ? { value: formatXaf(ticketFrom, 'fr'), label: 'billets dès' } : null)
            : { value: contest.voteType === 'free' ? 'Gratuit' : formatXaf(contest.votePriceXaf, 'fr'), label: 'le vote' },
          data.ticketTypes.length ? { value: String(data.ticketTypes.length), label: 'types de billets' } : null,
        ].filter(Boolean) as { value: string; label: string }[];
        return wrap(<>{(c.title || c.eyebrow) && heading(s, { title: c.title ?? '' })}<dl className="vs-stats">{items.map((it, i) => <div key={i}><dd>{it.value}</dd><dt>{it.label}</dt></div>)}</dl></>);
      }
      case 'cta':
        return wrap(<div className="vs-cta">
          <div>{heading(s, { eyebrow: 'Faites passer le mot', title: c.title || (ticketingOnly ? 'Venez accompagnés' : 'Votre soutien peut tout changer'), subtitle: c.subtitle ?? 'Partagez l’événement avec votre communauté.' })}</div>
          <div className="vs-cta-actions">{c.ctaLabel ? <a className="vs-btn vs-btn-main" href={href(c.ctaHref, ticketingOnly ? 'tickets' : 'vote')}>{c.ctaLabel}</a> : <ShareBlock text={`${contest.name} — ${priceText}`} />}</div>
        </div>, 'vs-band');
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
  const vars = lookVars(th, d);
  const brand = (
    <a className="vs-brand" href={base || '/'}>
      {logo ? <img src={logo} alt="" width={48} height={48} /> : <span className="vs-brand-mark" aria-hidden>{initials(siteName)}</span>}
      <span className="vs-brand-name">{siteName}</span>
    </a>
  );
  const hasBg = !!d.backgroundImageKey;
  return (
    <div className={`${designClasses(site.themeCode, d)} ${thematiqueClasses(th)} vs-mode-${d.mode}${th.nav === 'tabs' ? ' has-tabs' : ''}`} style={vars as CSSProperties} data-preview={preview ? '1' : undefined} data-thematique={th.id}>
      {fonts && <><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" /><link rel="stylesheet" href={fonts} precedence="default" /></>}
      <SiteProvider data={data} base={base} preview={preview} closed={closed} accent={d.colors.primary} sheetSkin={sheetSkin(th, d)}>
        <div className={`vs${hasBg ? ' has-bg-img' : ''}`} style={hasBg ? ({ '--vs-page-img': `url("${mediaUrl(d.backgroundImageKey!)}")` } as CSSProperties) : undefined}>
          <a className="vs-skip" href="#contenu">Aller au contenu</a>
          {header && (
            <div data-section-key={header.key} className="vs-header-slot">
              <SiteNav kind={th.nav} brand={brand} entries={entries} tabs={tabs} showLang={!!site.nav.showLang} sticky={site.nav.sticky !== false} over={th.nav === 'clear' && page === 'home' && !preview && shown[0]?.kind === 'hero'}
                cta={ctaTarget !== 'none' ? { href: href(ctaTarget), label: ctaLabel } : null}
                footer={{ title: siteName, status: statusText, socials: socials.filter(([l]) => l !== 'Site officiel') }} />
            </div>
          )}
          {th.deco === 'pattern' && <div className="vs-motif" aria-hidden="true" />}
          <main id="contenu" className={`vs-main vs-page-${page}`}>{shown.map(renderSection)}</main>
          {footer && (
            <footer data-section-key={footer.key} className={`vs-footer vs-l-${footer.layout}`}>
              <div className="vs-wrap">
                <p className="vs-footer-word" aria-hidden>{siteName}</p>
                <div className="vs-footer-grid">
                  <div>{brand}{(footer.content.body || contest.organizerName) && <p>{footer.content.body || `Organisé par ${contest.organizerName}`}</p>}</div>
                  {entries.length > 1 && <nav aria-label="Liens du pied de page"><ul>{entries.slice(1, 8).map((e) => <li key={e.href}><a href={e.href}>{e.label}</a></li>)}</ul></nav>}
                  {(socials.length > 0 || sc.contactEmail) && <ul className="vs-footer-social">{socials.map(([l, u]) => <li key={l}><a href={u} target="_blank" rel="noopener noreferrer">{l}</a></li>)}{sc.contactEmail && <li><a href={`mailto:${sc.contactEmail}`}>{sc.contactEmail}</a></li>}</ul>}
                </div>
                <p className="vs-footer-legal"><span>© {new Date().getFullYear()} {siteName}</span><span className="vs-footer-links"><a href={platformHref('/legal/conditions')}>Conditions</a><a href={platformHref('/legal/confidentialite')}>Confidentialité</a><a href="https://votally.com" rel="noopener">Propulsé par VOTALLY</a></span></p>
              </div>
            </footer>
          )}
        </div>
      </SiteProvider>
    </div>
  );
}
