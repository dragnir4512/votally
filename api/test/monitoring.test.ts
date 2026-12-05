import type { ErrorEvent } from '@sentry/node';
import { describe, expect, it } from 'vitest';
import { scrubEvent, scrubText } from '../src/monitoring';

/** Suivi des erreurs : rien d'identifiant ni de secret ne doit partir chez Sentry. */
describe('Sentry : nettoyage des événements', () => {
  it('masque emails et numéros dans les messages', () => {
    expect(scrubText('échec pour awa@exemple.cm au +237 675 12 34 56')).toBe('échec pour [email] au [numéro]');
  });

  it('retire cookies, en-têtes, corps, paramètres d’adresse, utilisateur et données sensibles', () => {
    const event = scrubEvent({
      type: undefined,
      message: 'code envoyé à brenda@test.cm',
      request: { method: 'POST', url: 'https://votally.com/api/auth/verify?code=123456', cookies: { votally_session: 'jwt' },
        headers: { authorization: 'Bearer x', cookie: 'votally_session=jwt' }, data: { password: 'Motdepasse1' }, query_string: 'code=123456' },
      user: { id: 'u1', email: 'brenda@test.cm', ip_address: '1.2.3.4' },
      server_name: 'srv-1',
      exception: { values: [{ type: 'Error', value: 'numéro 675123456 inconnu' }] },
      breadcrumbs: [{ category: 'http', message: 'GET /x?token=abc', data: { url: 'https://api.mercy-pay.com/p?phone=675123456', authorization: 'k' } }],
      extra: { otpCode: '123456', contestId: 'c1' },
    } as ErrorEvent);
    expect(event.request).toEqual({ method: 'POST', url: 'https://votally.com/api/auth/verify' });
    expect(event.user).toBeUndefined();
    expect(event.server_name).toBeUndefined();
    expect(event.message).toBe('code envoyé à [email]');
    expect(event.exception!.values![0].value).toBe('numéro [numéro] inconnu');
    expect(event.breadcrumbs![0].data).toEqual({ url: 'https://api.mercy-pay.com/p', authorization: '[masqué]' });
    expect(event.extra).toEqual({ otpCode: '[masqué]', contestId: 'c1' });
    expect(JSON.stringify(event)).not.toMatch(/Motdepasse1|123456|votally_session=|Bearer/);
  });
});
