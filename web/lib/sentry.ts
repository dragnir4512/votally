import type { ErrorEvent, EventHint } from '@sentry/nextjs';

/**
 * Réglages Sentry communs au navigateur, au serveur Next et au middleware. Inactif tant que NEXT_PUBLIC_SENTRY_DSN
 * est vide (local, tests, CI). Le DSN est public par nature : il permet seulement d'ENVOYER des erreurs.
 *
 * Aucune donnée personnelle : pas de relecture de session (Replay), pas de bouton de retour d'expérience, pas de
 * suivi de performance, pas d'IP ni de cookies ; emails et numéros sont masqués dans les messages ; les adresses sont
 * envoyées sans paramètres (une référence de billet ou un code peuvent s'y trouver).
 */
export const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN || undefined;

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const PHONE = /\+?\d[\d\s]{7,}\d/g;
export const scrubText = (text: string) => text.replace(EMAIL, '[email]').replace(PHONE, '[numéro]');
const stripQuery = (url: string) => url.split(/[?#]/)[0];

export function scrubEvent(event: ErrorEvent, _hint?: EventHint): ErrorEvent {
  if (event.request) event.request = { method: event.request.method, url: event.request.url ? stripQuery(event.request.url) : undefined };
  delete event.user;
  delete event.server_name;
  if (event.message) event.message = scrubText(event.message);
  for (const ex of event.exception?.values ?? []) if (ex.value) ex.value = scrubText(ex.value);
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .filter((b) => b.category !== 'console' && b.category !== 'ui.input')
      .map((b) => ({
        ...b,
        message: b.message ? scrubText(b.message) : b.message,
        data: b.data ? Object.fromEntries(Object.entries(b.data).map(([k, v]) => [k, typeof v === 'string' ? scrubText(stripQuery(v)) : v])) : b.data,
      }));
  }
  return event;
}

export const sentryOptions = {
  dsn: sentryDsn,
  enabled: !!sentryDsn,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  tracesSampleRate: 0,
  dataCollection: {
    userInfo: false, cookies: false, httpHeaders: false, httpBodies: [] as never[], urlQueryParams: false,
    databaseQueryData: false, stackFrameVariables: false,
  },
  beforeSend: scrubEvent,
};
