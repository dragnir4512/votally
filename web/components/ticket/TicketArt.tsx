import './ticket.css';
import type { CSSProperties } from 'react';
import { mediaUrl } from '../../lib/format';
import { eventPlace, eventWhen, hm, ticketFont, type TicketEventInfo, type TicketLook } from '../../lib/ticket-look';
import TicketQr from '../TicketQr';

export interface TicketArtData {
  contestName: string; ticketType: string; buyerName: string; ticketCode: string; orderReference: string;
  ticketId?: string | null; purchasedAt?: string | null; qrPayload: string | null;
  accessConditions?: string | null; index: number; total: number;
  /** Billet non utilisable (déjà utilisé, annulé…) : le QR est remplacé par ce libellé. */
  voidLabel?: string | null;
}

const purchased = (v: string) => new Date(v).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'long', timeStyle: 'short' });

/**
 * Billet à l'écran, même composition que le PDF : partie haute aux couleurs de l'événement
 * (affiche, éditorial ou classique), talon blanc avec un grand QR code noir sur blanc.
 * `specimen` : billet de démonstration, QR barré et mention « non valable ».
 */
export default function TicketArt({ look, event, data, specimen = false }: {
  look: TicketLook; event: TicketEventInfo | null; data: TicketArtData; specimen?: boolean;
}) {
  const c = look.colors;
  const style = {
    '--tk-primary': c.primary, '--tk-accent': c.accent, '--tk-bg': c.background, '--tk-surface': c.surface,
    '--tk-text': c.text, '--tk-on-primary': c.onPrimary,
    '--tk-head': ticketFont(look.headingFont), '--tk-body': ticketFont(look.bodyFont),
  } as CSSProperties;
  const title = look.upper ? data.contestName.toUpperCase() : data.contestName;
  const when = eventWhen(event);
  const place = eventPlace(event);
  const doors = event?.doorsTime ? `Ouverture des portes ${hm(event.doorsTime)}` : null;
  const logo = mediaUrl(look.logoKey);
  const art = mediaUrl(look.artImageKey);
  const bg = look.layout === 'affiche' ? mediaUrl(look.backgroundImageKey) : null;
  const kicker = specimen ? 'Billet d’accès · exemple' : 'Billet d’accès';
  const notes = [event?.instructions, data.accessConditions].filter(Boolean).join(' — ');

  return (
    <article className={`tk tk-${look.layout} tk-${look.mode}${look.italic ? ' is-italic' : ''}${look.upper ? ' is-upper' : ''}${specimen ? ' is-specimen' : ''}`} style={style}
      aria-label={`Billet ${data.index + 1} sur ${data.total} — ${data.contestName}`}>
      <div className="tk-top" style={bg ? { backgroundImage: `linear-gradient(rgba(0,0,0,.45), rgba(0,0,0,.45)), url(${bg})` } : undefined}>
        <div className="tk-brand">
          {logo && <img className="tk-logo" src={logo} alt="" />}
          <span className="tk-kicker">{kicker}</span>
          {art && <img className="tk-art" src={art} alt="" />}
        </div>
        <h2 className="tk-title">{title}</h2>
        {when && <p className="tk-when">{when}</p>}
        {(place || doors) && <p className="tk-place">{[place, doors].filter(Boolean).join(' · ')}</p>}
        {look.customText && <p className="tk-custom">{look.customText}</p>}
      </div>

      <div className="tk-details">
        <dl>
          <div><dt>Type de billet</dt><dd>{data.ticketType}</dd></div>
          <div><dt>Titulaire</dt><dd>{data.buyerName}</dd></div>
        </dl>
        {data.purchasedAt && <p>Acheté le {purchased(data.purchasedAt)}</p>}
        {notes && <p>{notes}</p>}
        {event?.practicalInfo && <p>{event.practicalInfo}</p>}
      </div>

      <div className="tk-stub">
        <div className="tk-qr">
          {data.voidLabel ? <div className="tk-void">{data.voidLabel}</div>
            : data.qrPayload ? <TicketQr value={data.qrPayload} size={230} label={specimen ? 'QR code de démonstration, non valable' : `QR code du billet ${data.ticketCode}`} /> : null}
          {specimen && <span className="tk-specimen-mark" aria-hidden="true">Exemple · non valable</span>}
        </div>
        <p className="tk-hint">Présentez ce QR code à l’entrée · un seul passage</p>
        <dl className="tk-codes">
          <div className="is-main"><dt>N° du billet</dt><dd>{data.ticketCode}</dd></div>
          <div><dt>Billet</dt><dd>{data.index + 1} / {data.total}</dd></div>
          <div className="is-wide"><dt>Commande</dt><dd>{data.orderReference}</dd></div>
          {data.ticketId && <div className="is-wide"><dt>Identifiant</dt><dd className="tk-mono">{data.ticketId}</dd></div>}
        </dl>
      </div>
    </article>
  );
}
