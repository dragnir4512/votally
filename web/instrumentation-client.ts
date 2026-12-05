import { sentryOptions } from './lib/sentry';

// Navigateur : erreurs JavaScript seulement (voir lib/sentry.ts). Aucun envoi sans NEXT_PUBLIC_SENTRY_DSN.
// Sentry est chargé APRÈS l'affichage, en arrière-plan : il pèse ~70 ko et beaucoup de visiteurs votent en données
// mobiles. Les erreurs survenues avant son arrivée sont rattrapées par app/error.tsx (qui le charge à la demande).
if (sentryOptions.enabled && typeof window !== 'undefined') {
  const start = () => { void import('@sentry/nextjs').then((Sentry) => Sentry.init({
    ...sentryOptions,
    // Pas de suivi de sessions : une requête de moins par page vue, pour les données mobiles.
    integrations: (defaults) => defaults.filter((i) => i.name !== 'BrowserSession'),
  })); };
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 5000 }); else setTimeout(start, 2000);
}
