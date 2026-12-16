import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Les tests écrivent des données que la base conserve (votes, ledger et audit sont immuables) : ils ne doivent
// JAMAIS tourner sur la base de travail. `npm test` charge ../.env, dont DATABASE_URL vise cette base ; on la
// redirige donc vers la base « <nom>_test » du même serveur, sauf si TEST_DATABASE_URL est fournie.
function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const raw = process.env.DATABASE_URL;
  if (!raw) return 'postgres://votally:votally@localhost:5432/votally_test';
  const url = new URL(raw);
  const name = url.pathname.replace(/^\//, '') || 'votally';
  if (!name.endsWith('_test')) url.pathname = `/${name}_test`;
  return url.toString();
}

export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test',
      PAYMENT_PROVIDER: 'mock',
      JWT_SECRET: 'test-secret-0123456789abcdef',
      PHONE_HASH_PEPPER: 'test-pepper-0123456789abcdef',
      BCRYPT_COST: '4',
      MERCYPAY_RETRY_BASE_MS: '0',
      UPLOAD_DIR: process.env.UPLOAD_DIR ?? path.join(os.tmpdir(), 'votally-test-uploads'),
      DATABASE_URL: testDatabaseUrl(),
    },
    testTimeout: 20_000,
    hookTimeout: 20_000,
    fileParallelism: false,
  },
});
