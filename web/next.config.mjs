import { withSentryConfig } from '@sentry/nextjs/config';

// Adresse de l'API côté serveur. Sur Render, render.yaml fournit API_HOSTPORT (adresse interne « hôte:port » du
// service API sur le réseau privé) ; API_URL, si elle est renseignée, reste prioritaire.
// Les réécritures sont calculées au BUILD : la variable doit donc exister au moment du build.
const API_URL = process.env.API_URL || (process.env.API_HOSTPORT ? `http://${process.env.API_HOSTPORT}` : 'http://localhost:3000');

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
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      // Caméra autorisée pour le site lui-même (scanner des billets) ; micro, localisation et paiement navigateur coupés.
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
      // HTTPS imposé pendant un an une fois le site visité (production uniquement : en local le site est en http).
      ...(process.env.NODE_ENV === 'production' && !/^http:\/\/localhost/.test(process.env.NEXT_PUBLIC_SITE_URL ?? '')
        ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
    ] }];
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
