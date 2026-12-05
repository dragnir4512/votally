/**
 * Adresse de l'API pour les appels faits par le serveur Next (pages, middleware). Même règle que next.config.mjs :
 * API_URL si renseignée, sinon l'adresse interne Render (API_HOSTPORT), sinon l'API locale.
 */
export function apiBaseUrl(): string {
  return process.env.API_URL || (process.env.API_HOSTPORT ? `http://${process.env.API_HOSTPORT}` : 'http://localhost:3000');
}
