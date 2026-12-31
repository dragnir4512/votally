'use client';
import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../lib/client';
import { formatXaf, mediaUrl, sanitizeColor, ticketPrice } from '../lib/format';
import { ticketSalesOpen, type ContestPage } from '../lib/types';
import ShareBar from './ShareBar';
import TicketSheet, { type TicketType } from './TicketSheet';
import { useLang } from './useLang';
import { paperOf } from '../lib/events-ui';
import { contrast, onColor } from '../lib/site/model';
import { EventFooter, EventHeader } from './event/EventChrome';
import type { PublicSection } from './ContestView';

type Offer = TicketType;

/** Date de l'événement (AAAA-MM-JJ) lue sans décalage de fuseau. */
const eventDay = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`) : null);

/**
 * Page publique d'un événement en billetterie seule (sans mini-site publié) : l'achat de billets est au centre.
 * Offres, prix et disponibilités viennent de l'API publique ; l'achat ouvre la même fenêtre de paiement que la
 * billetterie des événements avec vote (Mobile Money / carte, billets numériques avec QR code).
 */
export default function TicketingView({ contest, base, section = 'home', eventType, platformCategory, eventInfo }:
  ContestPage & { base: string; section?: PublicSection }) {
  const { lang, setLang, t } = useLang(contest.defaultLocale);
  const fr = lang === 'fr';
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [origin, setOrigin] = useState('');
  const route = (path: string) => `${base}${path}` || '/';
  const color = sanitizeColor(contest.theme?.primaryColor, '#D71920');
  const banner = mediaUrl(contest.bannerKey);
  const site = (contest.siteContent ?? {}) as Record<string, string | null | undefined>;
  const info = eventInfo ?? null;
  const day = eventDay(info?.date);
  const past = day !== null && day.getTime() + 86_400_000 < Date.now();
  const cancelled = !!contest.cancelledAt || contest.ticketSalesState === 'cancelled';
  const selling = ticketSalesOpen(contest) && !past;
  const phase = cancelled || contest.status === 'closed' || past || contest.ticketSalesState === 'ended' ? 'ended' : selling ? 'live' : 'paused';
  const phaseLabel = cancelled ? (fr ? 'Événement annulé' : 'Event cancelled')
    : { ended: fr ? 'Événement terminé' : 'Event over', paused: fr ? 'Ventes en pause' : 'Sales paused', live: fr ? 'Billets en vente' : 'Tickets on sale' }[phase];
  const locale = fr ? 'fr-FR' : 'en-GB';
  const dayLong = day?.toLocaleDateString(locale, { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) ?? null;
  const time = (v: string | null | undefined) => (v ? (fr ? v.replace(':', 'h') : v) : null);
  const venue = [info?.venue, info?.city].filter(Boolean).join(', ') || site.location || null;
  const contact = site.contactEmail || site.contactPhone || site.websiteUrl || site.instagramUrl || site.facebookUrl;

  useEffect(() => {
    setOrigin(window.location.origin);
    if (!selling) { setOffers([]); return; }
    let alive = true;
    api<{ ticketTypes: Offer[] }>(`/public/contests/${encodeURIComponent(contest.slug)}/ticket-types`)
      .then((r) => { if (alive) setOffers(r.ticketTypes); })
      .catch(() => { if (alive) setOffers([]); });
    return () => { alive = false; };
  }, [contest.slug, selling]);

  const onSale = (offers ?? []).filter((o) => (o.salesState ?? 'on_sale') === 'on_sale');
  const from = onSale.length ? Math.min(...onSale.map((o) => o.priceXaf)) : null;
  const pageUrl = origin ? `${origin}${base}` : '';
  const style = { '--primary': color, '--ev-accent': color, '--ev-on': onColor(color), '--ev-ink': contrast(color, '#FFFFFF') >= 4.5 ? color : '#15151A' } as CSSProperties;
  const offerState = (o: Offer) => {
    if (o.salesState === 'sold_out') return fr ? 'Complet' : 'Sold out';
    if (o.salesState === 'upcoming') {
      return o.salesStartAt ? `${fr ? 'En vente le' : 'On sale'} ${new Date(o.salesStartAt).toLocaleString(locale, { timeZone: 'Africa/Douala', dateStyle: 'medium', timeStyle: 'short' })}` : (fr ? 'Bientôt en vente' : 'Coming soon');
    }
    if (o.remaining !== null && o.remaining <= 20) return fr ? `Plus que ${o.remaining} place${o.remaining > 1 ? 's' : ''}` : `${o.remaining} left`;
    return fr ? 'Disponible' : 'Available';
  };

  return (
    <div className={`ev-page tk-page ev-phase-${phase}`} style={style}>
      <a className="ev-skip" href="#ev-main">{fr ? 'Aller au contenu' : 'Skip to content'}</a>
      <EventHeader contest={contest} base={base} current={section === 'home' ? 'home' : section} participantsLabel="" lang={lang} setLang={setLang} shareHref={route('/#partager')} />

      <main id="ev-main">
        {section === 'home' ? (
          <section className={`ev-hero paper-${paperOf(eventType?.code)}${banner ? ' has-image' : ''}`}>
            <div className="ev-hero-inner">
              <div className="ev-hero-copy">
                <p className="ev-meta-line">
                  <span className={`ev-pill ev-pill-${phase}`}><i aria-hidden="true" />{phaseLabel}</span>
                  {eventType && fr && <span>{eventType.label}</span>}
                  {platformCategory && <span>{platformCategory.label}</span>}
                </p>
                <h1>{contest.name}</h1>
                {site.tagline && <p className="ev-tagline">{site.tagline}</p>}
                <p className="ev-facts-line">
                  {contest.organizerName && <span>{fr ? 'Par' : 'By'} <b>{contest.organizerName}</b></span>}
                  {dayLong && <span>{dayLong}{info?.startTime ? ` · ${time(info.startTime)}` : ''}</span>}
                  {venue && <span>{venue}</span>}
                </p>
                <div className="ev-actions">
                  {selling
                    ? (offers === null ? <span className="vt-btn vt-btn-primary vt-btn-lg" aria-busy="true">{fr ? 'Chargement des billets…' : 'Loading tickets…'}</span>
                      : <TicketSheet slug={contest.slug} lang={lang} accent={color} preloaded={offers} buttonClassName="vt-btn vt-btn-primary vt-btn-lg" label={fr ? 'Réserver mes billets' : 'Get tickets'} />)
                    : <span className="tk-closed">{cancelled ? (fr ? `Cet événement est annulé. Les billets payés sont remboursés sur le numéro Mobile Money utilisé${contest.cancellationReason ? ` (raison : ${contest.cancellationReason})` : ''}.` : 'This event is cancelled. Paid tickets are refunded to the Mobile Money number used.') : phase === 'ended' ? (fr ? 'La vente de billets est terminée.' : 'Ticket sales have ended.') : (fr ? 'La vente de billets est momentanément suspendue.' : 'Ticket sales are paused for now.')}</span>}
                  <a className="vt-btn vt-btn-outline vt-btn-lg" href={route('/a-propos')}>{fr ? 'Infos pratiques' : 'Practical info'}</a>
                </div>
              </div>
              <aside className="ev-hero-panel tk-date-panel" aria-label={fr ? 'En bref' : 'At a glance'}>
                {banner && <img className="ev-hero-photo" src={banner} alt="" width={1600} height={600} />}
                {day ? (
                  <div className="tk-date">
                    <strong>{day.toLocaleDateString(locale, { timeZone: 'UTC', day: 'numeric' })}</strong>
                    <span>{day.toLocaleDateString(locale, { timeZone: 'UTC', month: 'long', year: 'numeric' })}</span>
                    <small>{day.toLocaleDateString(locale, { timeZone: 'UTC', weekday: 'long' })}</small>
                  </div>
                ) : <p className="tk-date-missing">{fr ? 'Date communiquée par l’organisateur' : 'Date to be announced'}</p>}
                <dl className="ev-stats">
                  {info?.startTime && <div><dt>{fr ? 'Début' : 'Starts'}</dt><dd>{time(info.startTime)}</dd></div>}
                  {info?.doorsTime && <div><dt>{fr ? 'Ouverture des portes' : 'Doors open'}</dt><dd>{time(info.doorsTime)}</dd></div>}
                  {from !== null && <div><dt>{from === 0 ? (fr ? 'Billets' : 'Tickets') : fr ? 'Billets dès' : 'Tickets from'}</dt><dd>{ticketPrice(from, lang)}</dd></div>}
                  {venue && <div><dt>{fr ? 'Lieu' : 'Venue'}</dt><dd className="tk-venue">{venue}</dd></div>}
                </dl>
              </aside>
            </div>
          </section>
        ) : (
          <section className={`ev-subhero paper-${paperOf(eventType?.code)}`}>
            <div className="ev-wrap">
              <p className="ev-meta-line"><span className={`ev-pill ev-pill-${phase}`}><i aria-hidden="true" />{phaseLabel}</span><span>{contest.name}</span></p>
              <h1>{section === 'rules' ? (fr ? 'Conditions' : 'Terms') : (fr ? 'Infos pratiques' : 'Practical info')}</h1>
            </div>
          </section>
        )}

        {section === 'home' && (
          <section className="ev-section" id="billets">
            <div className="ev-wrap">
              <div className="ev-section-head"><div><p className="vt-kicker">{fr ? 'Billetterie' : 'Box office'}</p><h2>{fr ? 'Choisissez vos billets' : 'Choose your tickets'}</h2></div></div>
              {!selling ? (
                <div className="vt-empty"><span className="vt-empty-mark" aria-hidden="true">▣</span><h3>{phase === 'ended' ? (fr ? 'Vente terminée' : 'Sales ended') : (fr ? 'Vente suspendue' : 'Sales paused')}</h3>
                  <p className="vt-empty-text">{fr ? 'Les billets déjà achetés restent valables et consultables avec leur référence.' : 'Tickets already purchased remain valid.'}</p></div>
              ) : offers === null ? (
                <div className="tk-offers" aria-busy="true">{[0, 1].map((i) => <div key={i} className="tk-offer is-loading" />)}</div>
              ) : offers.length === 0 ? (
                <div className="vt-empty"><span className="vt-empty-mark" aria-hidden="true">▣</span><h3>{fr ? 'Aucun billet disponible pour le moment' : 'No tickets available right now'}</h3></div>
              ) : (
                <ul className="tk-offers">
                  {offers.map((o) => (
                    <li key={o.id} className={`tk-offer${o.salesState && o.salesState !== 'on_sale' ? ' is-off' : ''}`}>
                      <div className="tk-offer-main">
                        <h3>{o.name}</h3>
                        {o.description && <p>{o.description}</p>}
                        {o.accessConditions && <p className="tk-offer-cond">{o.accessConditions}</p>}
                      </div>
                      <div className="tk-offer-side">
                        <strong>{ticketPrice(o.priceXaf, lang)}</strong>
                        <small>{offerState(o)}</small>
                        <TicketSheet slug={contest.slug} lang={lang} accent={color} preloaded={offers} preselectTypeId={o.id} disabled={(o.salesState ?? 'on_sale') !== 'on_sale'}
                          buttonClassName="vt-btn vt-btn-dark vt-btn-sm" label={fr ? 'Choisir' : 'Select'} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <ol className="tk-steps" aria-label={fr ? 'Comment ça marche' : 'How it works'}>
                <li><b>1</b><span>{fr ? 'Choisissez vos billets et leur nombre.' : 'Pick your tickets.'}</span></li>
                <li><b>2</b><span>{onSale.length > 0 && onSale.every((o) => o.priceXaf === 0) ? (fr ? 'Indiquez votre nom et votre téléphone : c’est gratuit.' : 'Enter your name and phone: it’s free.') : (fr ? 'Payez par Mobile Money (MTN, Orange) ou par carte.' : 'Pay with Mobile Money or card.')}</span></li>
                <li><b>3</b><span>{fr ? 'Recevez vos billets numériques avec QR code, à présenter à l’entrée.' : 'Get your digital tickets with a QR code.'}</span></li>
              </ol>
            </div>
          </section>
        )}

        {(section === 'home' || section === 'about') && (
          <section className={`ev-section${section === 'home' ? ' ev-section-dark' : ' is-tight'}`} id="informations">
            <div className="ev-wrap ev-info">
              <div className="ev-info-main">
                <p className="vt-kicker">{fr ? 'À propos' : 'About'}</p>
                <h2>{fr ? 'L’événement' : 'The event'}</h2>
                {(site.concept || contest.description) ? <p className="ev-prose">{site.concept || contest.description}</p>
                  : <p className="ev-prose ev-muted">{fr ? 'L’organisateur n’a pas encore publié de présentation.' : 'No description has been published yet.'}</p>}
                {info?.practicalInfo && <><h3>{fr ? 'Infos pratiques' : 'Practical info'}</h3><p className="ev-prose">{info.practicalInfo}</p></>}
                {info?.instructions && <><h3>{fr ? 'À l’entrée' : 'At the door'}</h3><p className="ev-prose">{info.instructions}</p></>}
              </div>
              <dl className="ev-info-side">
                {dayLong && <div><dt>{fr ? 'Date' : 'Date'}</dt><dd>{dayLong}</dd></div>}
                {(info?.startTime || info?.doorsTime) && <div><dt>{fr ? 'Horaires' : 'Times'}</dt><dd>
                  {info?.doorsTime && `${fr ? 'Portes' : 'Doors'} ${time(info.doorsTime)}`}{info?.doorsTime && info?.startTime ? ' · ' : ''}{info?.startTime && `${fr ? 'Début' : 'Start'} ${time(info.startTime)}`}</dd></div>}
                {venue && <div><dt>{fr ? 'Lieu' : 'Venue'}</dt><dd>{venue}</dd></div>}
                {contest.organizerName && <div><dt>{fr ? 'Organisateur' : 'Organiser'}</dt><dd>{contest.organizerName}</dd></div>}
                {contact && <div><dt>Contact</dt><dd className="ev-contact">
                  {site.contactEmail && <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>}
                  {site.contactPhone && <a href={`tel:${site.contactPhone}`}>{site.contactPhone}</a>}
                  {site.websiteUrl && <a href={site.websiteUrl} target="_blank" rel="noreferrer">{fr ? 'Site officiel' : 'Website'} ↗</a>}
                  {site.instagramUrl && <a href={site.instagramUrl} target="_blank" rel="noreferrer">Instagram ↗</a>}
                  {site.facebookUrl && <a href={site.facebookUrl} target="_blank" rel="noreferrer">Facebook ↗</a>}
                </dd></div>}
                {contest.rules && <div><dt>{fr ? 'Conditions' : 'Terms'}</dt><dd><a href={route('/reglement')}>{fr ? 'Lire les conditions' : 'Read the terms'} →</a></dd></div>}
              </dl>
            </div>
          </section>
        )}

        {section === 'rules' && (
          <section className="ev-section is-tight">
            <div className="ev-wrap ev-narrow">
              {contest.rules ? <article className="ev-rules">{contest.rules}</article>
                : <div className="vt-empty"><span className="vt-empty-mark" aria-hidden="true">§</span><h3>{fr ? 'Aucune condition particulière publiée' : 'No specific terms published'}</h3></div>}
            </div>
          </section>
        )}

        {section === 'home' && (
          <section className="ev-share" id="partager">
            <div className="ev-wrap ev-share-inner">
              <div><p className="vt-kicker">{fr ? 'Faites passer le mot' : 'Spread the word'}</p><h2>{fr ? 'Invitez vos proches à vous rejoindre.' : 'Invite your friends to join you.'}</h2></div>
              {pageUrl && <ShareBar url={pageUrl} text={`${contest.name} — ${fr ? 'billets en vente sur VOTALLY' : 'tickets on sale on VOTALLY'}`} t={t} />}
            </div>
          </section>
        )}
      </main>

      {/* Mobile : le bouton d'achat reste toujours à portée de pouce (achat en 2-3 gestes, sans compte). */}
      {section === 'home' && selling && onSale.length > 0 && (
        <div className="ev-votebar tk-buybar" role="region" aria-label={fr ? 'Réserver' : 'Book'}>
          <div className="ev-votebar-inner">
            <div><strong>{from !== null ? `${fr ? 'Dès' : 'From'} ${formatXaf(from, lang)}` : contest.name}</strong><small>{dayLong ?? contest.name}{venue ? ` · ${venue}` : ''}</small></div>
            <TicketSheet slug={contest.slug} lang={lang} accent={color} preloaded={offers ?? undefined} buttonClassName="vt-btn vt-btn-primary" label={fr ? 'Réserver' : 'Book'} />
          </div>
        </div>
      )}

      <EventFooter contest={contest} lang={lang} />
    </div>
  );
}
