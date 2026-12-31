import Link from 'next/link';
import type { EventSummary } from '../../lib/discovery';
import { mediaUrl, sanitizeColor } from '../../lib/format';
import { PHASE_LABEL, TICKET_PHASE_LABEL, count, eventDateLabel, fcfa, plural, timingLabel, voteLabel } from '../../lib/events-ui';

/** Carte d'événement (découverte, catégories, accueil). Toutes les valeurs viennent de l'API publique. */
export default function EventCard({ e }: { e: EventSummary }) {
  if (e.mode === 'ticketing_only') return <TicketingEventCard e={e} />;
  const banner = mediaUrl(e.bannerKey);
  const accent = sanitizeColor(e.primaryColor, '#D71920');
  const timing = e.cancelled ? 'Événement annulé' : timingLabel(e.phase, e.voting);
  const vote = voteLabel(e.voting);
  return (
    <article className={`vt-event-card phase-${e.phase}`}>
      <Link href={`/${e.slug}`} className="vt-event-link" aria-label={`${e.name}, ${e.cancelled ? 'Annulé' : PHASE_LABEL[e.phase]}`}>
        <div className="vt-event-media" style={banner ? { backgroundImage: `url("${banner}")` } : { ['--accent' as string]: accent }}>
          {!banner && <span className="vt-event-monogram" aria-hidden="true">{e.name.trim().charAt(0).toUpperCase()}</span>}
          <span className={`vt-phase vt-phase-${e.phase}`}><i aria-hidden="true" />{e.cancelled ? 'Annulé' : PHASE_LABEL[e.phase]}</span>
        </div>
        <div className="vt-event-body">
          <p className="vt-event-kicker">{e.eventType.label}{e.category ? ` · ${e.category.label}` : ''}</p>
          <h3>{e.name}</h3>
          {(e.tagline || e.organizerName) && <p className="vt-event-tagline">{e.tagline || `Par ${e.organizerName}`}</p>}
          <dl className="vt-event-facts">
            <div><dt>{e.eventType.participantLabelPlural}</dt><dd>{count(e.participantsCount)}</dd></div>
            {e.totalVotes !== null && <div><dt>Votes</dt><dd>{count(e.totalVotes)}</dd></div>}
            {vote && <div><dt>Vote</dt><dd>{vote}</dd></div>}
          </dl>
          <p className="vt-event-foot">
            <span>{[timing ?? e.location, e.ticketing && e.ticketing.open !== false ? (e.ticketing.fromXaf ? `Billets dès ${fcfa(e.ticketing.fromXaf)}` : e.ticketing.fromXaf === 0 ? 'Billets gratuits' : 'Billetterie ouverte') : null].filter(Boolean).join(' · ')}</span>
            <span className="vt-event-go" aria-hidden="true">→</span>
          </p>
        </div>
      </Link>
    </article>
  );
}

/** Carte d'un événement en billetterie seule : date, lieu et prix des billets (aucun indicateur de vote). */
function TicketingEventCard({ e }: { e: EventSummary }) {
  const banner = mediaUrl(e.bannerKey);
  const accent = sanitizeColor(e.primaryColor, '#D71920');
  const label = e.cancelled ? 'Annulé' : TICKET_PHASE_LABEL[e.phase];
  const when = eventDateLabel(e.eventDate);
  const price = e.ticketing?.fromXaf ? `Dès ${fcfa(e.ticketing.fromXaf)}` : e.ticketing?.fromXaf === 0 ? 'Gratuit' : null;
  return (
    <article className={`vt-event-card is-ticketing phase-${e.phase}`}>
      <Link href={`/${e.slug}`} className="vt-event-link" aria-label={`${e.name}, ${label}`}>
        <div className="vt-event-media" style={banner ? { backgroundImage: `url("${banner}")` } : { ['--accent' as string]: accent }}>
          {!banner && <span className="vt-event-monogram" aria-hidden="true">{e.name.trim().charAt(0).toUpperCase()}</span>}
          <span className={`vt-phase vt-phase-${e.phase}`}><i aria-hidden="true" />{label}</span>
        </div>
        <div className="vt-event-body">
          <p className="vt-event-kicker">Billetterie · {e.eventType.label}{e.category ? ` · ${e.category.label}` : ''}</p>
          <h3>{e.name}</h3>
          {(e.tagline || e.organizerName) && <p className="vt-event-tagline">{e.tagline || `Par ${e.organizerName}`}</p>}
          <dl className="vt-event-facts">
            {when && <div><dt>Date</dt><dd>{when}</dd></div>}
            {e.location && <div><dt>Lieu</dt><dd>{e.location}</dd></div>}
            {price && <div><dt>Billets</dt><dd>{price}</dd></div>}
          </dl>
          <p className="vt-event-foot">
            <span>{e.phase === 'live' ? 'Réserver mes billets' : label}</span>
            <span className="vt-event-go" aria-hidden="true">→</span>
          </p>
        </div>
      </Link>
    </article>
  );
}

export function EventGrid({ events }: { events: EventSummary[] }) {
  return <div className="vt-event-grid">{events.map((e) => <EventCard key={e.slug} e={e} />)}</div>;
}

export { plural };
