'use client';
import { useEffect, useState } from 'react';
import { mediaUrl } from '../../lib/format';
import type { ContestPublic, Lang } from '../../lib/types';

export type EventNavKey = 'home' | 'candidates' | 'ranking' | 'rules' | 'about' | 'profile' | 'tickets';

/** Phase 7 — en-tête commun des pages d'un événement (accueil, participants, classement, règlement, profil). */
export function EventHeader({ contest, base, current, participantsLabel, lang, setLang, shareHref }:
  { contest: ContestPublic; base: string; current: EventNavKey; participantsLabel: string; lang: Lang; setLang: (l: Lang) => void; shareHref: string }) {
  const [open, setOpen] = useState(false);
  const route = (path: string) => `${base}${path}` || '/';
  const logoKey = typeof contest.theme?.logoKey === 'string' ? contest.theme.logoKey : null;
  const logoUrl = logoKey ? mediaUrl(logoKey) : null;
  // Billetterie seule : ni participants ni classement ; un accès direct aux billets.
  const links: [EventNavKey, string, string][] = contest.eventMode === 'ticketing_only' ? [
    ['home', '', lang === 'fr' ? 'Accueil' : 'Home'],
    ['tickets', '/#billets', lang === 'fr' ? 'Billets' : 'Tickets'],
    ['about', '/a-propos', lang === 'fr' ? 'Infos pratiques' : 'Practical info'],
    ['rules', '/reglement', lang === 'fr' ? 'Conditions' : 'Terms'],
  ] : [
    ['home', '', lang === 'fr' ? 'Accueil' : 'Home'],
    ['candidates', '/candidats', participantsLabel],
    // Résultats masqués ou règlement absent : pas de lien vers une page vide.
    ...(contest.resultsDisplay !== 'hidden' ? [['ranking', '/classement', lang === 'fr' ? 'Classement' : 'Ranking']] as [EventNavKey, string, string][] : []),
    ...(contest.rules ? [['rules', '/reglement', lang === 'fr' ? 'Règlement' : 'Rules']] as [EventNavKey, string, string][] : []),
    ['about', '/a-propos', lang === 'fr' ? 'À propos' : 'About'],
  ];
  return (
    <header className="ev-header">
      <div className="ev-header-inner">
        <a className="ev-identity" href={route('')}>
          {logoUrl ? <img src={logoUrl} alt="" /> : <span className="ev-identity-mark" aria-hidden="true">{contest.name.trim().charAt(0).toUpperCase()}</span>}
          <span className="ev-identity-text"><strong>{contest.name}</strong>{contest.organizerName && <small>{contest.organizerName}</small>}</span>
        </a>
        <nav id="ev-menu" className={`ev-nav${open ? ' is-open' : ''}`} aria-label={lang === 'fr' ? 'Navigation de l’événement' : 'Event navigation'}>
          {links.map(([key, path, label]) => <a key={key} href={route(path)} aria-current={current === key ? 'page' : undefined}>{label}</a>)}
        </nav>
        <div className="ev-header-actions">
          <div className="ev-lang" role="group" aria-label="Langue / Language">
            <button type="button" aria-pressed={lang === 'fr'} onClick={() => setLang('fr')}>FR</button>
            <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
          </div>
          <a className="ev-share-link" href={shareHref}>{lang === 'fr' ? 'Partager' : 'Share'}</a>
          <button className="ev-menu-toggle" type="button" aria-expanded={open} aria-controls="ev-menu" onClick={() => setOpen((v) => !v)}>
            <span className="vt-sr">{open ? 'Fermer le menu' : 'Ouvrir le menu'}</span><i aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}

/** Adresse de VOTALLY : sur un sous-domaine ou un domaine personnalisé, « / » renverrait à l'événement lui-même. */
function usePlatformHome() {
  const [href, setHref] = useState('/');
  useEffect(() => {
    const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? 'localhost:3001').toLowerCase();
    const host = window.location.host.toLowerCase();
    if (host !== root && host !== `www.${root}`) setHref(`${window.location.protocol}//${root}/`);
  }, []);
  return href;
}

export function EventFooter({ contest, lang }: { contest: ContestPublic; lang: Lang }) {
  const home = usePlatformHome();
  return (
    <footer className="ev-footer">
      <div className="ev-footer-inner">
        <div><strong>{contest.name}</strong>{contest.organizerName && <span>{lang === 'fr' ? 'Organisé par' : 'Organised by'} {contest.organizerName}</span>}</div>
        <a href={home} className="ev-powered"><span className="vt-brand-mark" aria-hidden="true">V</span>{lang === 'fr' ? 'Propulsé par VOTALLY' : 'Powered by VOTALLY'}</a>
      </div>
    </footer>
  );
}
