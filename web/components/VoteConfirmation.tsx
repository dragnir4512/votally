'use client';
import { useState, type CSSProperties } from 'react';
import { BarChart3, Share2 } from 'lucide-react';
import { sanitizeColor } from '../lib/format';
import { contrast, onColor } from '../lib/site/model';
import type { Lang } from '../lib/types';
import type { T } from '../lib/i18n';
import ShareBar from './ShareBar';
import Tally from './ui/Tally';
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
    addedTo: 'ajoutés à', added: 'ajoutés', addedToOne: 'ajouté à', addedOne: 'ajouté', vote: 'vote', votes: 'votes', before: 'Avant', now: 'Maintenant',
    ranking: 'Voir le classement', share: 'Partager', later: 'Le classement sera publié par l’organisateur.', ref: 'Référence',
  },
  en: {
    kicker: 'Vote recorded', thanksFor: 'Thank you for {name}!', thanks: 'Thank you for your votes!',
    addedTo: 'added to', added: 'added', addedToOne: 'added to', addedOne: 'added', vote: 'vote', votes: 'votes', before: 'Before', now: 'Now',
    ranking: 'See the ranking', share: 'Share', later: 'The organizer will publish the ranking later.', ref: 'Reference',
  },
};

const nf = (n: number, lang: Lang) => n.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-US');

/**
 * Écran « Vote enregistré » : affiché seulement quand le paiement est confirmé par le prestataire ET que les
 * votes sont comptés chez VOTALLY (`counted`). Tous les chiffres viennent de l'API, rien n'est calculé ici.
 */
/**
 * Refonte (capture 11) : couleurs de l'événement (mini-site publié ou couleur principale), plus un vert imposé.
 * Texte lisible garanti : sur fond blanc, une couleur trop claire est remplacée par l'encre pour les titres.
 */
export function confirmationVars(accent?: string | null): CSSProperties {
  const a = sanitizeColor(accent, '#17704A');
  return { '--vc-accent': a, '--vc-on-accent': onColor(a), '--vc-ink': contrast(a, '#FFFFFF') >= 3 ? a : '#17171B' } as CSSProperties;
}

export default function VoteConfirmation({ data, lang, reference, rankingHref, shareUrl, shareText, t, extra, accent }: {
  data: VoteConfirmationData; lang: Lang; reference?: string; rankingHref?: string | null;
  /** Lien partagé : le profil exact du candidat quand un seul candidat a reçu les votes (calculé par l'appelant). */
  shareUrl?: string; shareText: string; t: T['t']; extra?: React.ReactNode;
  /** Couleur principale de l'événement. */
  accent?: string | null;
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
    <div className="vc vc-done" role="status" aria-live="polite" style={confirmationVars(accent)}>
      <div className="vc-check" aria-hidden="true"><Tally percent={25} groups={1} height={44} draw /></div>
      <p className="vc-kicker">{x.kicker}</p>
      <h2 className="vc-title">{single ? x.thanksFor.replace('{name}', thanksName(single)) : x.thanks}</h2>

      {single ? (
        <p className="vc-added"><strong>+{nf(single.votesAdded, lang)} {word(single.votesAdded)}</strong> {single.votesAdded === 1 ? x.addedToOne : x.addedTo} {single.name}.</p>
      ) : (
        <p className="vc-added"><strong>+{nf(data.votesAdded, lang)} {word(data.votesAdded)}</strong> {data.votesAdded === 1 ? x.addedOne : x.added}.</p>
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
            <BarChart3 size={18} aria-hidden="true" />{x.ranking}
          </a>
        )}
        {shareUrl && (
          <button type="button" className="vc-btn vc-outline" onClick={share} aria-expanded={showShare}>
            <Share2 size={18} aria-hidden="true" />{x.share}
          </button>
        )}
        {showShare && shareUrl && <ShareBar url={shareUrl} text={shareText} t={t} />}
        {extra}
      </div>
      {reference && <p className="vc-ref">{x.ref} : <span>{reference}</span></p>}
    </div>
  );
}
