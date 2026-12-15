'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { formatXaf, initials, mediaUrl, sanitizeColor } from '../lib/format';
import type { Candidate, ContestPage } from '../lib/types';
import ShareBar from './ShareBar';
import VoteSheet from './VoteSheet';
import { useLang } from './useLang';
import { EventFooter, EventHeader } from './event/EventChrome';

export default function CandidateProfileView({ contest, candidates, packs, base, candidateNumber, eventType }:
  ContestPage & { base: string; candidateNumber: number }) {
  const { lang, setLang, t, err } = useLang(contest.defaultLocale);
  const candidate = candidates.find((c) => c.number === candidateNumber) as Candidate;
  const [now, setNow] = useState<number | null>(null);
  const [origin, setOrigin] = useState('');
  const [sheet, setSheet] = useState(false);
  useEffect(() => { setNow(Date.now()); setOrigin(window.location.origin); }, []);

  const color = sanitizeColor(contest.theme?.primaryColor, '#D71920');
  const image = mediaUrl(candidate.imageKey);
  const starts = contest.startsAt ? new Date(contest.startsAt).getTime() : null;
  const ends = contest.endsAt ? new Date(contest.endsAt).getTime() : null;
  const notStarted = now !== null && starts !== null && now < starts;
  const over = contest.status === 'closed' || (now !== null && ends !== null && now > ends);
  const canVote = contest.status === 'active' && !notStarted && !over;
  const status = over ? (lang === 'fr' ? 'Concours terminé' : 'Contest ended')
    : contest.status === 'paused' ? (lang === 'fr' ? 'Votes suspendus' : 'Voting paused')
    : notStarted ? (lang === 'fr' ? 'Ouverture prochaine' : 'Coming soon')
    : canVote ? (lang === 'fr' ? 'Votes ouverts' : 'Voting open')
    : (lang === 'fr' ? 'Indisponible' : 'Unavailable');
  const shareUrl = origin ? `${origin}${base}/c/${candidate.number}` : '';
  const shareText = lang === 'fr'
    ? `Découvrez ${candidate.name}, candidat(e) au concours ${contest.name}.`
    : `Meet ${candidate.name}, a candidate in ${contest.name}.`;
  const style = { '--primary': color, '--contest-accent': color } as CSSProperties;
  const selected = useMemo(() => [candidate], [candidate]);

  const pLabel = lang === 'fr' ? (eventType?.participantLabelPlural ?? 'Participants') : 'Participants';
  const others = candidates.filter((c) => c.id !== candidate.id).slice(0, 4);

  return (
    <div className="ev-page ev-profile-page" style={style}>
      <EventHeader contest={contest} base={base} current="profile" participantsLabel={pLabel} lang={lang} setLang={setLang} shareHref="#profil-partager" />
      <main id="ev-main" className="ev-wrap ev-profile">
        <a className="ev-back" href={`${base}/candidats`}>← {lang === 'fr' ? `Tous les ${pLabel.toLowerCase()}` : 'All participants'}</a>
        <section className="ev-profile-card">
          <div className="ev-profile-photo">
            {image ? <img src={image} alt={candidate.name} width={900} height={1100} /> : <div className="ev-profile-placeholder" aria-hidden="true">{initials(candidate.name)}</div>}
            <span className="ev-profile-number">N° {String(candidate.number).padStart(2, '0')}</span>
          </div>
          <div className="ev-profile-info">
            <p className="ev-meta-line"><span className={`ev-pill ev-pill-${canVote ? 'live' : over ? 'ended' : notStarted ? 'upcoming' : 'paused'}`}><i aria-hidden="true" />{status}</span><span>{contest.name}</span></p>
            <h1>{candidate.name}</h1>
            {candidate.kindLabel && <p className="ev-muted">{candidate.kindLabel}</p>}
            {candidate.description
              ? <p className="ev-prose">{candidate.description}</p>
              : <p className="ev-prose ev-muted">{lang === 'fr' ? 'Aucune présentation n’a encore été publiée.' : 'No biography has been published yet.'}</p>}
            <dl className="ev-profile-facts">
              <div><dt>{lang === 'fr' ? 'Numéro' : 'Number'}</dt><dd>#{candidate.number}</dd></div>
              <div><dt>{pLabel}</dt><dd>{candidates.length}</dd></div>
              {contest.voteType !== 'free' && <div><dt>{lang === 'fr' ? 'Prix par vote' : 'Price per vote'}</dt><dd>{formatXaf(contest.votePriceXaf, lang)}</dd></div>}
            </dl>
            {canVote ? <button type="button" className="vt-btn vt-btn-primary vt-btn-lg ev-profile-vote" onClick={() => setSheet(true)}>
              {lang === 'fr' ? `Voter pour ${candidate.name}` : `Vote for ${candidate.name}`}</button>
              : <p className="vt-notice"><span className="vt-notice-icon" aria-hidden="true">i</span><span className="vt-notice-body">{lang === 'fr' ? 'Le vote n’est pas disponible actuellement.' : 'Voting is not currently available.'}</span></p>}
            <div id="profil-partager" className="ev-profile-share">
              <p className="vt-kicker">{lang === 'fr' ? 'Partager ce profil' : 'Share this profile'}</p>
              {shareUrl && <ShareBar url={shareUrl} text={shareText} t={t} />}
            </div>
          </div>
        </section>
        {others.length > 0 && <section className="ev-profile-others">
          <h2>{lang === 'fr' ? `Autres ${pLabel.toLowerCase()}` : 'Other participants'}</h2>
          <ul>{others.map((c) => <li key={c.id}><a href={`${base}/c/${c.number}`}>
            {mediaUrl(c.imageKey) ? <img src={mediaUrl(c.imageKey)!} alt="" width={56} height={56} loading="lazy" /> : <span aria-hidden="true">{initials(c.name)}</span>}
            <strong>{c.name}</strong><small>N° {c.number}</small></a></li>)}</ul>
        </section>}
      </main>
      <EventFooter contest={contest} lang={lang} />

      {sheet && <VoteSheet contest={contest} packs={packs} selected={selected} lang={lang} tt={{ t, err }}
        shareUrl={shareUrl || ''} rankingHref={`${base}/classement`} onClose={() => setSheet(false)} />}
    </div>
  );
}
