import { config } from '../config.js';
import { notchPayProvider } from '../providers/notchpay.js';

function required(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} est obligatoire pour le test Sandbox.`);
  return value;
}

async function main() {
  const publicKey = required(config.NOTCHPAY_PUBLIC_KEY, 'NOTCHPAY_PUBLIC_KEY');
  const callbackUrl = required(config.NOTCHPAY_CALLBACK_URL, 'NOTCHPAY_CALLBACK_URL');

  if (!publicKey.startsWith('pk_test_') && !publicKey.startsWith('test_')) {
    throw new Error('Refus de test : la clé fournie ne ressemble pas à une clé Notch Pay Sandbox (pk_test_ ou test_).');
  }
  if (new URL(callbackUrl).protocol !== 'https:') {
    throw new Error('Le callback Sandbox doit être une URL HTTPS publique.');
  }

  const method = process.env.NOTCHPAY_SANDBOX_METHOD === 'orange_money'
    ? 'orange_money'
    : 'mtn_momo';
  const phone = process.env.NOTCHPAY_SANDBOX_PHONE
    ?? (method === 'orange_money' ? '+237690000000' : '+237670000000');
  const amountXaf = Number(process.env.NOTCHPAY_SANDBOX_AMOUNT_XAF ?? 1000);

  if (!/^\+237\d{9}$/.test(phone)) {
    throw new Error('Le numéro Sandbox doit être un numéro camerounais au format +237XXXXXXXXX.');
  }
  if (!Number.isSafeInteger(amountXaf) || amountXaf < 100) {
    throw new Error('Le montant Sandbox doit être un entier supérieur ou égal à 100 XAF.');
  }

  const reference = `VOTALLY-SBX-${Date.now()}`;
  const initiated = await notchPayProvider.initiate({
    reference,
    amountXaf,
    method,
    phone,
    name: 'VOTALLY Sandbox',
  });

  const verified = await notchPayProvider.verify(initiated.providerReference);
  if (verified.amountXaf !== amountXaf) {
    throw new Error(`Montant retourné incohérent : ${verified.amountXaf ?? 'absent'} au lieu de ${amountXaf} XAF.`);
  }
  if (verified.status !== 'pending') {
    throw new Error(`Statut initial inattendu : ${verified.status}. Une commande nouvellement créée devrait être en attente.`);
  }

  console.log('NOTCHPAY_SANDBOX_SMOKE_OK');
  console.log(JSON.stringify({
    reference,
    providerReference: initiated.providerReference,
    amountXaf,
    currency: 'XAF',
    method,
    phone,
    status: verified.status,
    authorizationUrlReturned: Boolean(initiated.authorizationUrl),
    emailIncluded: false,
  }, null, 2));
  if (process.env.NOTCHPAY_SANDBOX_PRINT_CHECKOUT_URL === '1' && initiated.authorizationUrl) {
    console.log('Sandbox checkout URL:', initiated.authorizationUrl);
  }
}

main().catch((error: unknown) => {
  console.error('NOTCHPAY_SANDBOX_SMOKE_FAILED');
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
