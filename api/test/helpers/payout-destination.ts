import { expect } from 'vitest';
import type request from 'supertest';

/** Vérifie par code le numéro principal de retrait (créé à partir du dossier KYC) : condition d'un retrait depuis la migration 037. */
export async function verifyPrimaryDestination(agent: request.Agent, q: (sql: string) => Promise<unknown>) {
  // Les tests réutilisent le même numéro : on vieillit les codes précédents pour éviter le délai entre deux envois.
  await q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE purpose = 'payout_destination'`);
  const ch = await agent.post('/me/payout-destinations/primary/challenge').send({});
  expect(ch.status, JSON.stringify(ch.body)).toBe(200);
  const v = await agent.post('/me/payout-destinations/primary/verify').send({ challenge: ch.body.challenge, code: ch.body.devCode });
  expect(v.status, JSON.stringify(v.body)).toBe(200);
  return v.body.destination as { id: string; verified: boolean };
}
