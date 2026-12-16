'use client';
import Link from 'next/link';
import { initials, mediaUrl } from '../lib/format';
import type { Candidate } from '../lib/types';
import type { T } from '../lib/i18n';

export default function CandidateCard({ c, selected, canVote, onToggle, href, t, highlight, category, facts, media, mediaLabel }:
  { c: Candidate; selected: boolean; canVote: boolean; onToggle: () => void; href: string; t: T['t']; highlight: boolean;
    /** 036 : catégorie, détails de la fiche (« 22 ans · Douala ») et lien d'écoute ou de vidéo, selon le type d'événement. */
    category?: string | null; facts?: string; media?: string | null; mediaLabel?: string }) {
  const img = mediaUrl(c.imageKey);
  return (
    <article className={`card${selected ? ' is-selected' : ''}${highlight ? ' is-focus' : ''}`} id={`c${c.number}`}>
      <Link href={href} className="card-media" aria-label={c.name} prefetch={false}>
        {img ? <img src={img} alt="" loading="lazy" width={400} height={400} /> : <span className="ph" aria-hidden>{initials(c.name)}</span>}
        <span className="num">{c.number}</span>
      </Link>
      <div className="card-body">
        {category && <span className="card-cat">{category}</span>}
        <h3>{c.name}</h3>
        {facts && <p className="card-facts">{facts}</p>}
        {c.description && <p className="muted clamp">{c.description}</p>}
        {media && <a className="card-media-link" href={media} target="_blank" rel="noreferrer">▶ {mediaLabel ?? 'Écouter'}</a>}
        {canVote && (
          <button type="button" className={`btn ${selected ? 'btn-primary' : 'btn-outline'} block`} aria-pressed={selected} onClick={onToggle}>
            {selected ? `✓ ${t('selected')}` : t('select')}
          </button>
        )}
      </div>
    </article>
  );
}
