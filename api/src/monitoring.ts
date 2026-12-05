import * as Sentry from '@sentry/node';
import type { Request } from 'express';
import { config } from './config.js';

/**
 * Suivi des erreurs (Sentry). Inactif tant que SENTRY_DSN est vide : en local, en test et en CI rien n'est envoyé.
 *
 * Données personnelles : VOTALLY manipule des numéros de téléphone, des emails, des codes à usage unique et des jetons
 * de session. Rien de tout cela ne doit partir chez Sentry. On n'envoie donc que le type d'erreur, sa pile d'appels,
 * la méthode et le chemin de la requête (sans paramètres), jamais le corps, les cookies, les en-têtes ni l'adresse IP.
 */
let enabled = false;

const SENSITIVE_KEY = /pass|secret|token|code|otp|cookie|authorization|phone|email|iban|pin|signature|dsn|key/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const PHONE = /\+?\d[\d\s]{7,}\d/g;

/** Masque emails et numéros dans un texte libre (message d'erreur, fil d'Ariane). */
export function scrubText(text: string): string {
  return text.replace(EMAIL, '[email]').replace(PHONE, '[numéro]');
}

/** Retire tout ce qui peut identifier une personne ou ouvrir une session. Exporté pour les tests. */
export function scrubEvent<T extends Sentry.ErrorEvent>(event: T): T {
  if (event.request) {
    const url = event.request.url ? event.request.url.split('?')[0] : undefined;
    event.request = { method: event.request.method, url };
  }
  delete event.user;
  delete event.server_name;
  if (event.message) event.message = scrubText(event.message);
  for (const ex of event.exception?.values ?? []) if (ex.value) ex.value = scrubText(ex.value);
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((b) => ({
      ...b,
      message: b.message ? scrubText(b.message) : b.message,
      data: b.data ? Object.fromEntries(Object.entries(b.data).map(([k, v]) => [k, SENSITIVE_KEY.test(k) ? '[masqué]' : typeof v === 'string' ? scrubText(v.split('?')[0]) : v])) : b.data,
    }));
  }
  if (event.extra) for (const k of Object.keys(event.extra)) if (SENSITIVE_KEY.test(k)) event.extra[k] = '[masqué]';
  return event;
}

export function initMonitoring(): void {
  if (!config.SENTRY_DSN || enabled) return;
  Sentry.init({
    dsn: config.SENTRY_DSN,
    environment: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV,
    release: process.env.RENDER_GIT_COMMIT || undefined,     // fourni automatiquement par Render
    // Sentry v11 : aucune donnée de personne, de cookie, d'en-tête, de corps ni de variable locale (qui pourrait
    // contenir un mot de passe ou un code). scrubEvent repasse derrière par sécurité.
    dataCollection: {
      userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
      databaseQueryData: false, stackFrameVariables: false,
    },
    tracesSampleRate: 0,                                     // erreurs seulement : pas de suivi de performance
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (b) => (b.category === 'console' ? null : b),
  });
  enabled = true;
}

/** Signale une erreur inattendue (500, tâche de fond en échec). Ne lève jamais. */
export function reportError(err: unknown, context: { req?: Request; task?: string } = {}): void {
  if (!enabled) return;
  try {
    Sentry.withScope((scope) => {
      if (context.task) scope.setTag('task', context.task);
      if (context.req) {
        scope.setTag('method', context.req.method);
        // Chemin de la route (ex. /contests/:id) plutôt que l'adresse réelle, qui contient des identifiants.
        scope.setTag('route', String((context.req.baseUrl ?? '') + (context.req.route?.path ?? '')) || 'inconnue');
      }
      const pgCode = (err as { code?: unknown } | null)?.code;
      if (typeof pgCode === 'string') scope.setTag('error_code', pgCode);
      Sentry.captureException(err);
    });
  } catch { /* le suivi ne doit jamais casser une requête */ }
}

/** Laisse le temps d'envoyer les dernières erreurs avant l'arrêt du processus. */
export async function flushMonitoring(timeoutMs = 2000): Promise<void> {
  if (enabled) await Sentry.flush(timeoutMs).catch(() => undefined);
}
