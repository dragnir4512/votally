'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { formatXaf, initials, mediaUrl, sanitizeColor } from '../lib/format';
import type { Candidate, ContestPage } from '../lib/types';
import ShareBar from './ShareBar';
import VoteSheet from './VoteSheet';
import { useLang } from './useLang';
import { EventFooter, EventHeader } from './event/EventChrome';
import { mediaLink, profileFacts } from '../lib/setup';
import PosterButton from './CampaignPoster';
import type { SiteSkin } from './site/SiteRenderer';

export default function CandidateProfileView({ contest, candidates, packs, base, candidateNumber, eventType, categories = [], skin }:
  ContestPage & { base: string; candidateNumber: number; skin?: SiteSkin }) {
  const { lang, setLang, t, err } = useLang(contest.defaultLocale);
  const candidate = candidates.find((c) => c.number === candidateNumber) as Candidate;
  const [now, setNow] = useState<number | null>(null);
  const [origin, setOrigin] = useState('');
  const [sheet, setSheet] = useState(false);
  useEffect(() => { setNow(Date.now()); setOrigin(window.location.origin); }, []);

  const color = sanitizeColor(skin?.primary ?? contest.theme?.primaryColor, '#D71920');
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
  // --ev-accent : couleur utilisée par la feuille de style de la page (avant : toujours le rouge VOTALLY).
  const style = { ...(skin?.style ?? {}), '--primary': color, '--contest-accent': color, '--ev-accent': color } as CSSProperties;
  const selected = useMemo(() => [candidate], [candidate]);

  const pLabel = lang === 'fr' ? (eventType?.participantLabelPlural ?? 'Participants') : 'Participants';
  const category = categories.find((k) => k.id === candidate.categoryId)?.name ?? null;
  // Autres participants : de la même catégorie d'abord (Miss avec les Miss…).
  const others = [...candidates.filter((c) => c.id !== candidate.id && c.categoryId === candidate.categoryId), ...candidates.filter((c) => c.id !== candidate.id && c.categoryId !== candidate.categoryId)].slice(0, 4);
  const facts = profileFacts(eventType?.fields, candidate.profile);
  const media = mediaLink(candidate.profile);

  return (
    <div className={`ev-page ev-profile-page${skin ? ` ev-skinned ${skin.dark ? 'ev-skin-dark' : 'ev-skin-light'}${skin.kit ? ` ev-kit ev-kit-${skin.kit}` : ''}` : ''}`} style={style}>
      {skin?.fonts && <><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" /><link rel="stylesheet" href={skin.fonts} precedence="default" /></>}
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
            {(category || candidate.kindLabel) && <p className="ev-profile-cat">{category ?? candidate.kindLabel}</p>}
            {candidate.description
              ? <p className="ev-prose">{candidate.description}</p>
              : <p className="ev-prose ev-muted">{lang === 'fr' ? 'Aucune présentation n’a encore été publiée.' : 'No biography has been published yet.'}</p>}
            <dl className="ev-profile-facts">
              <div><dt>{lang === 'fr' ? 'Numéro' : 'Number'}</dt><dd>#{candidate.number}</dd></div>
              {facts.map((f) => <div key={f.key}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
              {facts.length === 0 && <div><dt>{pLabel}</dt><dd>{candidates.length}</dd></div>}
              {contest.voteType !== 'free' && <div><dt>{lang === 'fr' ? 'Prix par vote' : 'Price per vote'}</dt><dd>{formatXaf(contest.votePriceXaf, lang)}</dd></div>}
            </dl>
            {canVote ? <button type="button" className="vt-btn vt-btn-primary vt-btn-lg ev-profile-vote" onClick={() => setSheet(true)}>
              {lang === 'fr' ? `Voter pour ${candidate.name}` : `Vote for ${candidate.name}`}</button>
              : <p className="vt-notice"><span className="vt-notice-icon" aria-hidden="true">i</span><span className="vt-notice-body">{lang === 'fr' ? 'Le vote n’est pas disponible actuellement.' : 'Voting is not currently available.'}</span></p>}
            {media && <a className="vt-btn vt-btn-outline ev-profile-media" href={media} target="_blank" rel="noreferrer">▶ {lang === 'fr' ? (eventType?.code === 'music' ? 'Écouter' : 'Voir la vidéo') : 'Watch / listen'}</a>}
            <div id="profil-partager" className="ev-profile-share">
              <p className="vt-kicker">{lang === 'fr' ? 'Partager ce profil' : 'Share this profile'}</p>
              {shareUrl && <ShareBar url={shareUrl} text={shareText} t={t} />}
              {shareUrl && <div className="ev-profile-poster">
                <PosterButton className="vt-btn vt-btn-outline" label={lang === 'fr' ? 'Télécharger l’affiche avec QR code' : 'Download poster with QR code'}
                  input={{ eventName: contest.name, candidateName: candidate.name, number: candidate.number, category, imageKey: candidate.imageKey, bannerKey: contest.bannerKey, url: shareUrl, color }} />
                <small className="ev-muted">{lang === 'fr' ? 'À publier en statut WhatsApp : on scanne, on vote.' : 'Post it on WhatsApp status: scan and vote.'}</small>
              </div>}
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
        shareUrl={shareUrl || ''} eventUrl={origin ? `${origin}${base}` : undefined} accent={color} skin={skin?.sheet} rankingHref={`${base}/classement${candidate.categoryId ? `?categorie=${encodeURIComponent(candidate.categoryId)}` : ''}`} onClose={() => setSheet(false)} />}
    </div>
  );
}
