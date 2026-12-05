import type { ErrorEvent } from '@sentry/nextjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiBaseUrl } from '../lib/api-url';
import { scrubEvent } from '../lib/sentry';

describe('Sentry (site) : nettoyage des événements', () => {
  it('retire utilisateur, en-têtes, paramètres d’adresse ; masque emails et numéros ; ignore la saisie et la console', () => {
    const e = scrubEvent({
      type: undefined,
      request: { method: 'GET', url: 'https://votally.com/paiement/billets/TK-abc?code=1', headers: { cookie: 'votally_session=x' } },
      user: { ip_address: '1.2.3.4' },
      exception: { values: [{ type: 'TypeError', value: 'échec pour awa@test.cm' }] },
      breadcrumbs: [
        { category: 'navigation', data: { from: '/connexion?next=%2Fespace', to: '/espace' } },
        { category: 'console', message: 'code 123456' },
        { category: 'ui.input', message: 'input.code' },
      ],
    } as ErrorEvent);
    expect(e.request).toEqual({ method: 'GET', url: 'https://votally.com/paiement/billets/TK-abc' });
    expect(e.user).toBeUndefined();
    expect(e.exception!.values![0].value).toBe('échec pour [email]');
    expect(e.breadcrumbs).toEqual([{ category: 'navigation', message: undefined, data: { from: '/connexion', to: '/espace' } }]);
  });
});

describe('Adresse de l’API côté serveur', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('API_URL prioritaire, puis l’adresse interne Render, puis l’API locale', () => {
    vi.stubEnv('API_URL', ''); vi.stubEnv('API_HOSTPORT', '');
    expect(apiBaseUrl()).toBe('http://localhost:3000');
    vi.stubEnv('API_HOSTPORT', 'votally-api-x1y2:10000');
    expect(apiBaseUrl()).toBe('http://votally-api-x1y2:10000');
    vi.stubEnv('API_URL', 'https://api.votally.com');
    expect(apiBaseUrl()).toBe('https://api.votally.com');
  });
});

describe('Adresses publiques sans nom de domaine', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('NEXT_PUBLIC_SUBDOMAINS=0 : aucun lien <événement>.<domaine>, partage par le lien direct', async () => {
    const { publicUrls } = await import('../lib/creator');
    vi.stubEnv('NEXT_PUBLIC_SUBDOMAINS', '0');
    const u = publicUrls('miss-test');
    expect(u.subdomain).toBeNull();
    expect(u.best).toBe(u.path);
    expect(u.path).toMatch(/\/miss-test$/);
    vi.stubEnv('NEXT_PUBLIC_SUBDOMAINS', '');
    vi.stubEnv('NEXT_PUBLIC_ROOT_DOMAIN', 'votally.com');
    expect(publicUrls('miss-test').subdomain).toMatch(/^https?:\/\/miss-test\.votally\.com$/);
  });
});
