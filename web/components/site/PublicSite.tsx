import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ContestView, { type PublicSection } from '../ContestView';
import TicketingView from '../TicketingView';
import PrivateNotice from '../PrivateNotice';
import SiteRenderer, { type SitePage } from './SiteRenderer';
import { linkBase, loadContest, loadSite, siteOrigin } from '../../lib/server-api';
import { mediaUrl } from '../../lib/format';

const PAGE_OF: Record<PublicSection, SitePage> = { home: 'home', candidates: 'candidates', ranking: 'ranking', rules: 'rules', about: 'about' };
const PAGE_TITLE: Record<PublicSection, string> = { home: '', candidates: 'Participants', ranking: 'Classement', rules: 'Règlement', about: 'À propos' };
const PAGE_PATH: Record<PublicSection, string> = { home: '', candidates: '/candidats', ranking: '/classement', rules: '/reglement', about: '/a-propos' };

/** Métadonnées SEO : titre, description, aperçu de partage, adresse canonique, indexation. */
export async function siteMetadata(slug: string, section: PublicSection = 'home'): Promise<Metadata> {
  const r = await loadContest(slug);
  if (r.kind === 'private') return { title: 'Événement privé — VOTALLY', robots: { index: false, follow: false } };
  if (r.kind !== 'ok') return { title: 'VOTALLY' };
  const { contest } = r.data;
  const { site } = await loadSite(slug);
  const sc = (contest.siteContent ?? {}) as Record<string, string | undefined>;
  const name = site?.seo.title || contest.name;
  const title = section === 'home' ? name : `${PAGE_TITLE[section]} — ${name}`;
  const fallback = contest.eventMode === 'ticketing_only' ? `${contest.name} : billets en vente sur VOTALLY.` : `${contest.name} : votez en ligne sur VOTALLY.`;
  const description = (site?.seo.description || sc.tagline || contest.description || fallback).slice(0, 170);
  const origin = await siteOrigin();
  const base = await linkBase(slug);
  const imageKey = site?.seo.imageKey ?? contest.bannerKey;
  const image = imageKey ? new URL(mediaUrl(imageKey)!, origin).toString() : undefined;
  return {
    title, description, metadataBase: new URL(origin),
    alternates: { canonical: `${base}${PAGE_PATH[section]}` || '/' },
    // Mini-site sur sa propre adresse : ajouté à l'écran d'accueil, il porte son nom et non celui de VOTALLY.
    ...(base ? {} : { appleWebApp: { capable: true, title: contest.name, statusBarStyle: 'default' as const } }),
    robots: site?.seo.noIndex ? { index: false, follow: false } : undefined,
    openGraph: { title, description, type: 'website', siteName: name, locale: contest.defaultLocale === 'fr' ? 'fr_CM' : 'en_CM', images: image ? [{ url: image }] : undefined },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
  };
}

/** Page publique : le mini-site publié s'il existe, sinon la page historique (aucun site existant ne change). */
export default async function PublicSite({ slug, section = 'home' }: { slug: string; section?: PublicSection }) {
  const r = await loadContest(slug);
  if (r.kind === 'notfound') notFound();
  if (r.kind === 'private') return <PrivateNotice slug={slug} />;
  const ticketingOnly = r.data.contest.eventMode === 'ticketing_only';
  // Billetterie seule : ni participants ni classement (aucune page morte).
  if (ticketingOnly && (section === 'candidates' || section === 'ranking')) notFound();
  const base = await linkBase(slug);
  const extra = await loadSite(slug);
  if (!extra.site) return ticketingOnly ? <TicketingView {...r.data} base={base} section={section} /> : <ContestView {...r.data} base={base} section={section} />;
  const { contest } = r.data;
  const info = r.data.eventInfo;
  const day = ticketingOnly && info?.date ? `${info.date}${info.startTime ? `T${info.startTime}:00` : ''}` : null;
  const origin = await siteOrigin();
  const sc = (contest.siteContent ?? {}) as Record<string, string | undefined>;
  // Données structurées (schema.org/Event) pour les moteurs de recherche
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'Event', name: contest.name, description: contest.description ?? sc.tagline ?? undefined,
    startDate: day ?? contest.startsAt ?? undefined, endDate: ticketingOnly ? undefined : contest.endsAt ?? undefined, url: `${origin}${base || '/'}`,
    eventStatus: contest.cancelledAt ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled', eventAttendanceMode: sc.location ? 'https://schema.org/MixedEventAttendanceMode' : 'https://schema.org/OnlineEventAttendanceMode',
    location: sc.location ? { '@type': 'Place', name: sc.location, address: sc.location } : { '@type': 'VirtualLocation', url: `${origin}${base || '/'}` },
    organizer: contest.organizerName ? { '@type': 'Organization', name: contest.organizerName } : undefined,
    image: contest.bannerKey ? [new URL(mediaUrl(contest.bannerKey)!, origin).toString()] : undefined,
    offers: extra.ticketTypes.length ? extra.ticketTypes.map((t) => ({ '@type': 'Offer', name: t.name, price: t.priceXaf, priceCurrency: 'XAF', url: `${origin}${base || '/'}` })) : undefined,
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <SiteRenderer site={extra.site} data={{ ...r.data, media: extra.media, ticketTypes: extra.ticketTypes, ticketingEnabled: extra.ticketingEnabled }} base={base} page={PAGE_OF[section]} />
    </>
  );
}
