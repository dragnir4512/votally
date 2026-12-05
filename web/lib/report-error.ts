import { sentryOptions } from './sentry';

/** Signale une erreur d'affichage à Sentry, en chargeant le SDK seulement si nécessaire. */
export function reportClientError(error: unknown): void {
  if (!sentryOptions.enabled) return;
  void import('@sentry/nextjs').then((Sentry) => {
    if (!Sentry.getClient()) Sentry.init(sentryOptions);
    Sentry.captureException(error);
  }).catch(() => undefined);
}
