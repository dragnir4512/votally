'use client';
import { useState } from 'react';
import type { Lang } from '../lib/types';
import type { T } from '../lib/i18n';
import ShareBar from './ShareBar';
import './vote-confirmation.css';

/** Réponse de l'API (`confirmation` de GET /public/orders/:reference), voir api/src/voting/confirmation.ts. */
export interface VoteConfirmationData {
  counted: boolean;
  votesAdded: number;
  showCounts: boolean;
  resultsVisible: boolean;
  items: { candidateId: string; number: number | null; name: string; kind?: string; votesAdded: number; before?: number; after?: number }[];
}

/** Ces types désignent une personne : on la remercie par son prénom (« Merci pour Amba'a ! »). */
const PERSON_KINDS = new Set(['person', 'candidate', 'participant', 'artist']);
export const thanksName = (item: { name: string; kind?: string }) =>
  (!item.kind || PERSON_KINDS.has(item.kind)) ? (item.name.trim().split(/\s+/)[0] ?? item.name) : item.name;

const TXT = {
  fr: {
    kicker: 'Vote enregistré', thanksFor: 'Merci pour {name} !', thanks: 'Merci pour tes votes !',
    addedTo: 'ajoutés à', added: 'ajoutés', vote: 'vote', votes: 'votes', before: 'Avant', now: 'Maintenant',
    ranking: 'Voir le classement', share: 'Partager', later: 'Le classement sera publié par l’organisateur.', ref: 'Référence',
  },
  en: {
    kicker: 'Vote recorded', thanksFor: 'Thank you for {name}!', thanks: 'Thank you for your votes!',
    addedTo: 'added to', added: 'added', vote: 'vote', votes: 'votes', before: 'Before', now: 'Now',
    ranking: 'See the ranking', share: 'Share', later: 'The organizer will publish the ranking later.', ref: 'Reference',
  },
};

const nf = (n: number, lang: Lang) => n.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-US');

/**
 * Écran « Vote enregistré » : affiché seulement quand le paiement est confirmé par le prestataire ET que les
 * votes sont comptés chez VOTALLY (`counted`). Tous les chiffres viennent de l'API, rien n'est calculé ici.
 */
export default function VoteConfirmation({ data, lang, reference, rankingHref, shareUrl, shareText, t, extra }: {
  data: VoteConfirmationData; lang: Lang; reference?: string; rankingHref?: string | null;
  shareUrl?: string; shareText: string; t: T['t']; extra?: React.ReactNode;
}) {
  const x = TXT[lang] ?? TXT.fr;
  const [showShare, setShowShare] = useState(false);
  const single = data.items.length === 1 ? data.items[0]! : null;
  const word = (n: number) => (n > 1 ? x.votes : x.vote);

  const share = async () => {
    if (!shareUrl) return;
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try { await navigator.share({ title: shareText, text: shareText, url: shareUrl }); return; } catch { /* annulé : on propose les liens */ }
    }
    setShowShare((v) => !v);
  };

  return (
    <div className="vc" role="status" aria-live="polite">
      <div className="vc-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" /></svg></div>
      <p className="vc-kicker">{x.kicker}</p>
      <h2 className="vc-title">{single ? x.thanksFor.replace('{name}', thanksName(single)) : x.thanks}</h2>

      {single ? (
        <p className="vc-added"><strong>+{nf(single.votesAdded, lang)} {word(single.votesAdded)}</strong> {x.addedTo} {single.name}.</p>
      ) : (
        <p className="vc-added"><strong>+{nf(data.votesAdded, lang)} {word(data.votesAdded)}</strong> {x.added}.</p>
      )}

      {data.showCounts && (
        <div className="vc-counts">
          {data.items.map((i) => i.before !== undefined && i.after !== undefined && (
            <div className="vc-row" key={i.candidateId}>
              {!single && <p className="vc-row-name">{i.number != null ? `#${i.number} ` : ''}{i.name} <span>+{nf(i.votesAdded, lang)}</span></p>}
              <div className="vc-ba">
                <div><span>{x.before}</span><strong>{nf(i.before, lang)}</strong></div>
                <span className="vc-arrow" aria-hidden="true">→</span>
                <div className="is-now"><span>{x.now}</span><strong>{nf(i.after, lang)}</strong></div>
              </div>
            </div>
          ))}
        </div>
      )}
      {!data.showCounts && single && single.number != null && <p className="vc-muted">#{single.number}</p>}
      {!data.resultsVisible && <p className="vc-muted">{x.later}</p>}

      <div className="vc-actions">
        {data.resultsVisible && rankingHref && (
          <a className="vc-btn vc-primary" href={rankingHref}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16M7 20v-6M12 20V8M17 20v-9" /></svg>{x.ranking}
          </a>
        )}
        {shareUrl && (
          <button type="button" className="vc-btn vc-outline" onClick={share} aria-expanded={showShare}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.2 10.9l7.6-4.3M8.2 13.1l7.6 4.3" /></svg>{x.share}
          </button>
        )}
        {showShare && shareUrl && <ShareBar url={shareUrl} text={shareText} t={t} />}
        {extra}
      </div>
      {reference && <p className="vc-ref">{x.ref} : <span>{reference}</span></p>}
    </div>
  );
}
