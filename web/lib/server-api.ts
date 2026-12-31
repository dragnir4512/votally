import 'server-only';
import { cookies, headers } from 'next/headers';
import type { ContestPage } from './types';
import { apiBaseUrl } from './api-url';

const API = apiBaseUrl();

export type Loaded = { kind: 'ok'; data: ContestPage } | { kind: 'notfound' } | { kind: 'private' };

/**
 * Lecture publique d'un événement. L'invité qui a saisi le mot de passe d'un événement privé porte un cookie d'accès :
 * il est transmis à l'API et la réponse n'est alors JAMAIS mise en cache (sinon elle serait servie à tout le monde).
 */
async function eventFetch(slug: string, path = ''): Promise<Response> {
  const url = `${API}/public/contests/${encodeURIComponent(slug)}${path}`;
  const access = (await cookies()).get(`votally_event_${slug.toLowerCase()}`);
  return access ? fetch(url, { cache: 'no-store', headers: { cookie: `${access.name}=${encodeURIComponent(access.value)}` } }) : fetch(url, { next: { revalidate: 10 } });
}

export async function loadContest(slug: string): Promise<Loaded> {
  const res = await eventFetch(slug);
  if (res.status === 404) return { kind: 'notfound' };
  if (res.status === 401) return { kind: 'private' };
  if (!res.ok) throw new Error(`API ${res.status}`);
  return { kind: 'ok', data: (await res.json()) as ContestPage };
}

/** Préfixe des liens : vide sur slug.domaine (sous-domaine), /slug sinon (accès direct par chemin). */
export async function linkBase(slug: string): Promise<string> {
  const host = ((await headers()).get('host') ?? '').toLowerCase();
  return host.startsWith(`${slug.toLowerCase()}.`) ? '' : `/${slug}`;
}

export type SiteExtra = { site: import('./site/model').ResolvedSite | null; media: import('./site/model').Media[]; ticketTypes: import('./site/model').TicketTypeSummary[]; ticketingEnabled?: boolean };

/** Mini-site publié (null = l'organisateur n'a rien publié : la page historique s'affiche). Ne bloque jamais la page. */
export async function loadSite(slug: string): Promise<SiteExtra> {
  try {
    const res = await eventFetch(slug, '/site');
    if (!res.ok) return { site: null, media: [], ticketTypes: [], ticketingEnabled: false };
    return (await res.json()) as SiteExtra;
  } catch {
    return { site: null, media: [], ticketTypes: [], ticketingEnabled: false };
  }
}

/** Adresse publique canonique : domaine personnalisé ou sous-domaine, sinon l'hôte courant. */
export async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3001';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') || host.includes('.localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
