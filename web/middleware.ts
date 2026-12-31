import { NextResponse, type NextRequest } from 'next/server';
import { apiBaseUrl } from './lib/api-url';

// slug.votally.com  ->  /slug   (le navigateur garde l'adresse du sous-domaine)
// monevenement.cm   ->  /slug   (domaine personnalisé, seulement après vérification DNS côté API)
const RESERVED = new Set(['www', 'app', 'api', 'admin', 'mail', 'cdn', 'static', 'assets', 'docs', 'help', 'status', 'connexion', 'inscription', 'espace', 'invitation', 'sites']);
const domainCache = new Map<string, { slug: string | null; at: number }>();
const TTL = 5 * 60_000;

async function slugForDomain(host: string): Promise<string | null> {
  const hit = domainCache.get(host);
  if (hit && Date.now() - hit.at < TTL) return hit.slug;
  let slug: string | null = null;
  try {
    const res = await fetch(`${apiBaseUrl()}/public/domains/${encodeURIComponent(host)}`, { cache: 'no-store' });
    if (res.ok) slug = ((await res.json()) as { slug?: string }).slug ?? null;
  } catch { /* API injoignable : on laisse passer */ }
  if (domainCache.size > 5000) domainCache.clear();
  domainCache.set(host, { slug, at: Date.now() });
  return slug;
}

// L'application installable est VOTALLY : un mini-site ouvert sur sa propre adresse n'en propose pas une autre.
const PLATFORM_FILES = new Set(['/sw.js', '/manifest.webmanifest', '/offline.html']);

const rewriteTo = (req: NextRequest, slug: string) => {
  if (PLATFORM_FILES.has(req.nextUrl.pathname)) return new NextResponse(null, { status: 404 });
  const url = req.nextUrl.clone();
  url.pathname = `/${slug}${req.nextUrl.pathname === '/' ? '' : req.nextUrl.pathname}`;
  return NextResponse.rewrite(url);
};

export async function middleware(req: NextRequest) {
  // Sans nom de domaine à soi (ex. adresse .onrender.com) : ni sous-domaines ni domaines personnalisés.
  if (process.env.NEXT_PUBLIC_SUBDOMAINS === '0') return NextResponse.next();
  const host = (req.headers.get('host') ?? '').toLowerCase().replace(/\.$/, '');
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? 'localhost:3001').toLowerCase();
  if (host.endsWith('.' + root)) {
    const sub = host.slice(0, -(root.length + 1));
    if (RESERVED.has(sub) || !/^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/.test(sub)) return NextResponse.next();
    return rewriteTo(req, sub);
  }
  // Domaine personnalisé : tout hôte qui n'est ni le domaine racine, ni une adresse locale ou IP
  const bare = host.replace(/:\d+$/, '');
  const isLocal = bare === 'localhost' || bare.endsWith('.localhost') || /^[\d.]+$/.test(bare) || bare.startsWith('[');
  if (host === root || host === `www.${root}` || isLocal || !/^([a-z0-9-]+\.)+[a-z]{2,24}$/.test(bare)) return NextResponse.next();
  const slug = await slugForDomain(bare);
  return slug ? rewriteTo(req, slug) : NextResponse.next();
}

export const config = { matcher: ['/((?!_next/|api/|icons/|favicon.ico).*)'] };
