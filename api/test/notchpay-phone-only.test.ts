import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../src/config.js', () => ({
  config: {
    NOTCHPAY_PUBLIC_KEY: 'public-test-key',
    NOTCHPAY_CALLBACK_URL: 'https://votally.test/paiement/retour',
    FEE_RATE_BPS: 250,
  },
}));

const { notchPayProvider } = await import('../src/providers/notchpay.js');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('NotchPay — accepte Mobile Money avec téléphone seul, sans adresse e-mail', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
    status: 'Accepted',
    transaction: { reference: 'trx-phone-only-001' },
    authorization_url: 'https://pay.notchpay.co/test-checkout',
  }), { status: 201 }));
  vi.stubGlobal('fetch', fetchMock);

  await expect(notchPayProvider.initiate({
    reference: 'TK-PHONE-ONLY-001',
    amountXaf: 1000,
    method: 'mtn_momo',
    phone: '237699000000',
    name: 'Acheteur Test',
  })).resolves.toEqual({
    providerReference: 'trx-phone-only-001',
    authorizationUrl: 'https://pay.notchpay.co/test-checkout',
  });

  const call = fetchMock.mock.calls[0] as unknown as [unknown, { body?: unknown }];
  const request = JSON.parse(String(call[1].body));
  expect(request.customer).toEqual({ phone: '237699000000', name: 'Acheteur Test' });
  expect(request.customer.email).toBeUndefined();
});
