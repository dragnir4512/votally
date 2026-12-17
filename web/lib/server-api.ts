import 'server-only';
import { headers } from 'next/headers';
import type { ContestPage } from './types';
import { apiBaseUrl } from './api-url';

const API = apiBaseUrl();

export type Loaded = { kind: 'ok'; data: ContestPage } | { kind: 'notfound' } | { kind: 'private' };

export async function loadContest(slug: string): Promise<Loaded> {
  const res = await fetch(`${API}/public/contests/${encodeURIComponent(slug)}`, { next: { revalidate: 10 } });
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

/** Adresse absolue de la page demandée (métadonnées de partage : WhatsApp, Facebook et X exigent des URL complètes). */
export async function absoluteUrl(path: string): Promise<string> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'votally.com';
  const proto = h.get('x-forwarded-proto') ?? (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? 'http' : 'https');
  return new URL(path, `${proto}://${host}`).toString();
}

export type SiteExtra = { site: import('./site/model').ResolvedSite | null; media: import('./site/model').Media[]; ticketTypes: import('./site/model').TicketTypeSummary[]; ticketingEnabled?: boolean };

/** Mini-site publié (null = l'organisateur n'a rien publié : la page historique s'affiche). Ne bloque jamais la page. */
export async function loadSite(slug: string): Promise<SiteExtra> {
  try {
    const res = await fetch(`${API}/public/contests/${encodeURIComponent(slug)}/site`, { next: { revalidate: 10 } });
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
