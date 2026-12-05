import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(20),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(5000),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET : 16 caractères minimum'),
  // Poivre des numéros de téléphone : NE JAMAIS le perdre ni le changer (voir HANDOFF.md)
  PHONE_HASH_PEPPER: z.string().min(16, 'PHONE_HASH_PEPPER : 16 caractères minimum'),
  BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
  // Frais de transaction estimés (points de base) affichés au votant. 250 = 2,5 %. À remplacer par le barème réel de l'agrégateur.
  FEE_RATE_BPS: z.coerce.number().int().min(0).max(1000).default(250),
  PAYMENT_PROVIDER: z.enum(['mock', 'mercypay']).default('mock'),
  // Retraits des organisateurs. Par défaut : Mercy Pay en production quand PAYMENT_PROVIDER=mercypay
  // (clé live obligatoire), simulateur hors production. `mercypay` hors production : tests contre un
  // double de l'API ou essais sandbox (Mercy Pay indique que les retraits demandent une clé live).
  PAYOUT_PROVIDER: z.preprocess((v) => v === '' ? undefined : v, z.enum(['mock', 'mercypay']).optional()),
  SMS_PROVIDER: z.enum(['console', 'smspro']).default('console'),
  SMSPRO_API_BASE_URL: z.string().url().default('https://v2.smspro.cm'),
  SMSPRO_API_KEY: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).optional()),
  SMSPRO_SENDER_ID: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).max(11).optional()),
  MOCK_WEBHOOK_SECRET: z.string().min(8).default('mock-secret-change-me'),
  // --- Mercy Pay : paiements entrants (phase 5). Secrets côté serveur uniquement, jamais dans le frontend. ---
  MERCYPAY_API_KEY: z.preprocess((v) => v === '' ? undefined : v, z.string().regex(/^mp_(sandbox|live)_/, 'MERCYPAY_API_KEY doit commencer par mp_sandbox_ ou mp_live_').optional()),
  MERCYPAY_WEBHOOK_SECRET: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).optional()),
  MERCYPAY_API_BASE_URL: z.string().url().default('https://mercy-pay.com'),
  MERCYPAY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  MERCYPAY_RETRY_BASE_MS: z.coerce.number().int().min(0).max(10000).default(500),
  // Estimation de la commission Mercy Pay sur un retrait, annoncée AVANT confirmation (points de base).
  // La documentation annonce 2 % ; la sandbox applique environ 2,3 % (11 FCFA sur 500, 23 sur 1 000, constaté
  // le 5/12/2026). On annonce donc 2,3 % arrondi au supérieur pour ne jamais promettre plus que reçu ;
  // la commission réellement appliquée est toujours enregistrée et affichée.
  MERCYPAY_PAYOUT_FEE_BPS: z.coerce.number().int().min(0).max(1000).default(230),
  CORS_ORIGINS: z.string().default('http://localhost:3001'),
  // Domaine racine des mini-sites (ex. votally.com ; en local localhost:3001). Les actions venant de <slug>.<ROOT_DOMAIN>
  // et des domaines personnalisés VÉRIFIÉS sont acceptées par la défense CSRF, en plus de CORS_ORIGINS.
  ROOT_DOMAIN: z.preprocess((v) => v === '' ? undefined : v, z.string().regex(/^[a-z0-9.-]+(:\d+)?$/i, 'ROOT_DOMAIN : nom de domaine sans https:// ni chemin (ex. votally.com)').optional()),
  RESEND_API_KEY: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).optional()),
  EMAIL_FROM: z.preprocess((v) => v === '' ? undefined : v, z.string().min(3).optional()),
  // Stockage objet compatible S3. Les secrets ne doivent jamais être versionnés.
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_ENDPOINT: z.preprocess((v) => v === '' ? undefined : v, z.string().url().optional()),
  S3_REGION: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).optional()),
  S3_BUCKET: z.preprocess((v) => v === '' ? undefined : v, z.string().min(3).max(63).optional()),
  S3_ACCESS_KEY_ID: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).optional()),
  S3_SECRET_ACCESS_KEY: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).optional()),
  S3_SESSION_TOKEN: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).optional()),
  // Suivi des erreurs (Sentry). Vide = désactivé. Voir src/monitoring.ts (aucune donnée personnelle envoyée).
  SENTRY_DSN: z.preprocess((v) => v === '' ? undefined : v, z.string().url().optional()),
  SENTRY_ENVIRONMENT: z.preprocess((v) => v === '' ? undefined : v, z.string().min(1).max(64).optional()),
  // Premier administrateur sans console (offre gratuite de Render) : au démarrage, ce compte DÉJÀ inscrit et vérifié
  // devient administrateur. Retirer la variable une fois fait. Voir docs/GUIDE_DEMARRAGE_GRATUIT.md.
  BOOTSTRAP_ADMIN_EMAIL: z.preprocess((v) => v === '' ? undefined : v, z.string().trim().toLowerCase().email().optional()),
  // Dossier des fichiers téléversés (développement / tests uniquement).
  UPLOAD_DIR: z.string().default('./uploads'),
}).superRefine((data, ctx) => {
  if (data.NODE_ENV === 'production') {
    if (data.STORAGE_DRIVER !== 's3') {
      ctx.addIssue({ code: 'custom', path: ['STORAGE_DRIVER'], message: 'STORAGE_DRIVER=s3 est obligatoire en production' });
    }
    const s3Values = [data.S3_ENDPOINT, data.S3_REGION, data.S3_BUCKET, data.S3_ACCESS_KEY_ID, data.S3_SECRET_ACCESS_KEY];
    if (s3Values.some((value) => !value)) {
      ctx.addIssue({ code: 'custom', path: ['S3_ENDPOINT'], message: 'S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID et S3_SECRET_ACCESS_KEY sont obligatoires en production' });
    }
    if (data.S3_ENDPOINT) {
      try {
        if (new URL(data.S3_ENDPOINT).protocol !== 'https:') throw new Error('HTTPS requis');
      } catch {
        ctx.addIssue({ code: 'custom', path: ['S3_ENDPOINT'], message: 'Le endpoint S3 doit être une URL HTTPS valide en production' });
      }
    }
    if (data.JWT_SECRET.length < 32) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: '32 caractères minimum en production' });
    }
    if (data.PHONE_HASH_PEPPER.length < 32) {
      ctx.addIssue({ code: 'custom', path: ['PHONE_HASH_PEPPER'], message: '32 caractères minimum en production' });
    }
    if (data.BCRYPT_COST < 12) {
      ctx.addIssue({ code: 'custom', path: ['BCRYPT_COST'], message: 'BCRYPT_COST doit être au moins égal à 12 en production' });
    }
    const origins = data.CORS_ORIGINS.split(',').map((s) => s.trim());
    const invalidOrigin = origins.length === 0 || origins.some((origin) => {
      try {
        const parsedOrigin = new URL(origin);
        return parsedOrigin.protocol !== 'https:' || parsedOrigin.origin !== origin || origin.includes('*');
      } catch { return true; }
    });
    if (invalidOrigin) {
      ctx.addIssue({ code: 'custom', path: ['CORS_ORIGINS'], message: 'En production, seules des origines HTTPS exactes (sans chemin ni joker) sont autorisées' });
    }
    if (data.JWT_SECRET.startsWith('remplace-moi-') || data.PHONE_HASH_PEPPER.startsWith('remplace-moi-')) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Les valeurs d’exemple doivent être remplacées par des secrets aléatoires' });
    }
    if (!data.ROOT_DOMAIN) {
      ctx.addIssue({ code: 'custom', path: ['ROOT_DOMAIN'], message: 'ROOT_DOMAIN est obligatoire en production (ex. votally.com) : sans lui, les votes depuis les mini-sites sont refusés' });
    }
    if (!data.RESEND_API_KEY || !data.EMAIL_FROM) {
      ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'RESEND_API_KEY et EMAIL_FROM sont obligatoires en production pour la récupération de compte par email' });
    }
  }
  if (!!data.RESEND_API_KEY !== !!data.EMAIL_FROM) {
    ctx.addIssue({ code: 'custom', path: ['EMAIL_FROM'], message: 'RESEND_API_KEY et EMAIL_FROM doivent être configurés ensemble' });
  }
  if (data.SMS_PROVIDER === 'smspro' && (!data.SMSPRO_API_KEY || !data.SMSPRO_SENDER_ID)) {
    ctx.addIssue({ code: 'custom', path: ['SMSPRO_API_KEY'], message: 'SMSPRO_API_KEY et SMSPRO_SENDER_ID sont obligatoires lorsque SMS_PROVIDER=smspro' });
  }
  if (data.NODE_ENV === 'production' && data.SMS_PROVIDER !== 'smspro') {
    ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'En production, SMS_PROVIDER=smspro est obligatoire' });
  }
  if (data.NODE_ENV === 'production' && data.PAYOUT_PROVIDER === 'mock') {
    ctx.addIssue({ code: 'custom', path: ['PAYOUT_PROVIDER'], message: 'PAYOUT_PROVIDER=mock est interdit en production' });
  }
  if (data.PAYMENT_PROVIDER === 'mercypay' || data.PAYOUT_PROVIDER === 'mercypay') {
    for (const key of ['MERCYPAY_API_KEY', 'MERCYPAY_WEBHOOK_SECRET'] as const) {
      if (!data[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} est obligatoire lorsque Mercy Pay est utilisé (paiements ou retraits)` });
    }
    const live = data.MERCYPAY_API_KEY?.startsWith('mp_live_');
    // Garde-fous : jamais d'argent réel hors production, jamais de sandbox en production.
    if (data.NODE_ENV === 'production' && data.MERCYPAY_API_KEY && !live) {
      ctx.addIssue({ code: 'custom', path: ['MERCYPAY_API_KEY'], message: 'En production, la clé Mercy Pay doit être une clé live (mp_live_…)' });
    }
    if (data.NODE_ENV !== 'production' && live) {
      ctx.addIssue({ code: 'custom', path: ['MERCYPAY_API_KEY'], message: 'Hors production, seule une clé sandbox (mp_sandbox_…) est acceptée' });
    }
    if (new URL(data.MERCYPAY_API_BASE_URL).protocol !== 'https:') {
      ctx.addIssue({ code: 'custom', path: ['MERCYPAY_API_BASE_URL'], message: 'MERCYPAY_API_BASE_URL doit être en HTTPS' });
    }
  }
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Configuration invalide :\n' + parsed.error.issues.map((i) => ` - ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}
export const config = parsed.data;
export const isProd = config.NODE_ENV === 'production';
export const isTest = config.NODE_ENV === 'test';

// Garde-fou de production : seul Mercy Pay (clé live) encaisse en production.
// Le simulateur mock ne doit JAMAIS pouvoir être utilisé pour encaisser des votes en production.
if (isProd && config.PAYMENT_PROVIDER === 'mock') {
  console.error('Configuration invalide : PAYMENT_PROVIDER=mock est interdit en production. Configure un agrégateur réel avant le déploiement.');
  process.exit(1);
}
if (isProd && config.MOCK_WEBHOOK_SECRET === 'mock-secret-change-me') {
  console.error('Configuration invalide : MOCK_WEBHOOK_SECRET conserve sa valeur de développement.');
  process.exit(1);
}
