/** Application installable (PWA) : outils du navigateur. Le service worker est dans public/sw.js. */
export interface InstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
declare global { interface Window { __votallyInstall?: InstallPromptEvent | null } }

const CHANGE = 'votally-install';

/**
 * Exécuté dans l'en-tête de page, avant React : Chrome peut proposer l'installation très tôt et ne le fait qu'une fois.
 * Bloque la bannière automatique du navigateur, pour qu'elle ne gêne jamais un vote ou un paiement.
 */
export const INSTALL_SCRIPT = `addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__votallyInstall=e;dispatchEvent(new Event('${CHANGE}'))});addEventListener('appinstalled',function(){window.__votallyInstall=null;dispatchEvent(new Event('${CHANGE}'))});`;

/** Le site VOTALLY lui-même, et pas un mini-site sur son sous-domaine ou son propre domaine. */
export function isPlatformHost(host: string): boolean {
  if (process.env.NEXT_PUBLIC_SUBDOMAINS === '0') return true;
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'localhost:3001').toLowerCase();
  const h = host.toLowerCase();
  return h === root || h === `www.${root}` || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h);
}

export type InstallMode = 'none' | 'prompt' | 'ios';

/** prompt : le navigateur sait installer ; ios : installation à la main ; none : déjà installée ou impossible ici. */
export function installMode(): InstallMode {
  if (!isPlatformHost(window.location.host)) return 'none';
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone || window.matchMedia?.('(display-mode: standalone)').matches) return 'none';
  if (window.__votallyInstall) return 'prompt';
  // Les iPad récents se présentent comme des Mac : l'écran tactile les distingue.
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  return ios ? 'ios' : 'none';
}

export function onInstallChange(cb: () => void) {
  window.addEventListener(CHANGE, cb);
  return () => window.removeEventListener(CHANGE, cb);
}

export async function promptInstall() {
  const event = window.__votallyInstall;
  if (!event) return;
  window.__votallyInstall = null;   // le navigateur n'accepte qu'un seul appel par proposition
  await event.prompt();
  await event.userChoice.catch(() => undefined);
  window.dispatchEvent(new Event(CHANGE));
}
