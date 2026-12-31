import { withSentryConfig } from '@sentry/nextjs/config';

// Adresse de l'API côté serveur. Sur Render, render.yaml fournit API_HOSTPORT (adresse interne « hôte:port » du
// service API sur le réseau privé) ; API_URL, si elle est renseignée, reste prioritaire.
// Les réécritures sont calculées au BUILD : la variable doit donc exister au moment du build.
const API_URL = process.env.API_URL || (process.env.API_HOSTPORT ? `http://${process.env.API_HOSTPORT}` : 'http://localhost:3000');

/**
 * Politique de sécurité du contenu : seuls les scripts du site s'exécutent, aucun site tiers ne peut l'encadrer ni
 * recevoir ses formulaires. 'unsafe-inline' reste nécessaire : Next insère de petits scripts dans des pages pré-générées
 * (les bloquer demanderait un rendu serveur à chaque visite). worker-src et manifest-src servent aussi à une version PWA.
 */
const sentryOrigin = (() => { try { return new URL(process.env.NEXT_PUBLIC_SENTRY_DSN ?? '').origin; } catch { return ''; } })();
const dev = process.env.NODE_ENV !== 'production';
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  `connect-src 'self'${sentryOrigin ? ` ${sentryOrigin}` : ''}${dev ? ' ws:' : ''}`,
  "frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com",
  "worker-src 'self' blob:", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Le navigateur appelle toujours /api/... (même origine) : pas de CORS, et l'adresse réelle de l'API reste privée.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/:path*` }];
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Content-Security-Policy', value: CSP },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      // Caméra autorisée pour le site lui-même (scanner des billets) ; micro, localisation et paiement navigateur coupés.
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
      // HTTPS imposé pendant un an une fois le site visité (production uniquement : en local le site est en http).
      ...(process.env.NODE_ENV === 'production' && !/^http:\/\/localhost/.test(process.env.NEXT_PUBLIC_SITE_URL ?? '')
        ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
    ] },
    // Le navigateur doit toujours vérifier s'il existe une version plus récente du service worker (PWA).
    { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] }];
  },
};

// Sentry : sans SENTRY_AUTH_TOKEN, aucun fichier n'est envoyé à Sentry pendant le build (les erreurs restent
// signalées, avec des piles d'appels moins lisibles). Les cartes de code source ne sont jamais servies au public.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN, deleteSourcemapsAfterUpload: true },
});
