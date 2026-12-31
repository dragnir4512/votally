import express, { type RequestHandler } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { config, isProd, isTest } from './config.js';
import { errorHandler, ah, HttpError } from './http.js';
import { q, rateLimitPool } from './db.js';
import { createHmac, randomUUID } from 'node:crypto';
import { mockProvider } from './providers.js';
import { handleProviderEvent } from './routes/webhooks.js';
import { authRouter } from './routes/auth.js';
import { contestsRouter } from './routes/contests.js';
import { publicRouter } from './routes/public.js';
import { webhooksRouter } from './routes/webhooks.js';
import { accountRouter } from './routes/account.js';
import { adminRouter } from './routes/admin.js';
import { adminPlatformRouter } from './routes/admin-platform.js';
import { catalogRouter } from './routes/catalog.js';
import { discoveryRouter } from './routes/discovery.js';
import { financeRouter } from './routes/finance.js';
import { mediaRouter } from './routes/media.js';
import { ticketingRouter } from './routes/ticketing.js';
import { creatorTicketingRouter } from './routes/creator-ticketing.js';
import { votingRouter } from './routes/voting.js';
import { websiteRouter } from './routes/website.js';

const allowedOrigins = new Set(config.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean));
const rootDomain = config.ROOT_DOMAIN?.toLowerCase();
const SUBDOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const customDomainCache = new Map<string, { ok: boolean; at: number }>();

/**
 * Origine autorisée pour une action (POST, PATCH, DELETE…) venant d'un navigateur :
 * 1. une origine exacte de CORS_ORIGINS (le site principal) ;
 * 2. un mini-site <slug>.<ROOT_DOMAIN> (un seul niveau, même schéma que le site : https en production) ;
 * 3. un domaine personnalisé dont la vérification DNS a abouti (résultat gardé 5 minutes).
 */
export async function isAllowedOrigin(origin: string): Promise<boolean> {
  if (allowedOrigins.has(origin)) return true;
  let url: URL;
  try { url = new URL(origin); } catch { return false; }
  if (url.origin !== origin) return false;                                  // pas de chemin, d'identifiants ni de « null »
  if (isProd && url.protocol !== 'https:') return false;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  const host = url.host.toLowerCase();
  if (rootDomain && host.endsWith(`.${rootDomain}`) && SUBDOMAIN_LABEL.test(host.slice(0, -rootDomain.length - 1))) return true;
  if (url.port) return false;                                               // un domaine personnalisé n'a pas de port
  const hit = customDomainCache.get(host);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.ok;
  const r = await q('SELECT 1 FROM event_websites WHERE custom_domain = $1 AND domain_verified_at IS NOT NULL LIMIT 1', [host]);
  if (customDomainCache.size > 5000) customDomainCache.clear();
  customDomainCache.set(host, { ok: r.rowCount! > 0, at: Date.now() });
  return r.rowCount! > 0;
}

/** « 45 s », « 3 min », « 1 h 05 » : délai lisible pour les messages de limite de débit. */
export function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

const limiter = (limit: number, windowMs = 60_000, scope = 'global'): RequestHandler =>
  (req, res, next) => {
    if (isTest) { next(); return; }
    const sourceIp = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const ipKey = createHmac('sha256', config.PHONE_HASH_PEPPER).update(sourceIp).digest('hex');
    const key = `${scope}:${ipKey}`;
    rateLimitPool.query(
      `INSERT INTO api_rate_limits (rate_key, total_hits, reset_at)
       VALUES ($1, 1, now() + ($2 * interval '1 millisecond'))
       ON CONFLICT (rate_key) DO UPDATE SET
         total_hits = CASE WHEN api_rate_limits.reset_at <= now() THEN 1 ELSE api_rate_limits.total_hits + 1 END,
         reset_at = CASE WHEN api_rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE api_rate_limits.reset_at END,
         updated_at = now()
       RETURNING total_hits, reset_at`,
      [key, windowMs],
    ).then((result) => {
      const hits = Number(result.rows[0].total_hits);
      const resetAt = new Date(result.rows[0].reset_at);
      const retryAfter = Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000));
      res.setHeader('RateLimit-Policy', `${limit};w=${Math.ceil(windowMs / 1000)}`);
      res.setHeader('RateLimit-Limit', String(limit));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - hits)));
      res.setHeader('RateLimit-Reset', String(retryAfter));
      if (hits > limit) {
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ error: { code: 'rate_limited', message: `Trop de tentatives. Réessaie dans ${formatWait(retryAfter)}.`, retryAfter } });
        return;
      }
      next();
    }).catch(next);
  };

export function createApp() {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY_HOPS);             // nombre exact de proxies de confiance devant l'API
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGINS.split(',').map((s) => s.trim()), credentials: true }));
  app.use(cookieParser());

  // Alias « événements » (docs/ARCHITECTURE_PHASE1.md §3.1) : /events/... et /public/events/... servent exactement
  // les routes /contests/... (même code, mêmes limites de débit, mêmes droits).
  app.use((req, _res, next) => {
    if (req.url === '/events' || req.url.startsWith('/events/') || req.url.startsWith('/events?')) req.url = '/contests' + req.url.slice(7);
    else if (req.url.startsWith('/public/events/')) req.url = '/public/contests/' + req.url.slice(15);
    next();
  });

  // Défense CSRF complémentaire : les navigateurs envoient Origin sur les mutations.
  // Les clients serveur-à-serveur sans Origin (webhooks, applications natives) restent acceptés.
  // Les mini-sites (<slug>.<ROOT_DOMAIN>) et les domaines personnalisés vérifiés appellent aussi /api via le site :
  // leurs votes, achats et connexions doivent être acceptés (voir isAllowedOrigin).
  app.use((req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (!origin) return next();
    isAllowedOrigin(origin).then((ok) => next(ok ? undefined : new HttpError(403, 'Origine non autorisée', 'origin_not_allowed')), next);
  });

  app.use('/webhooks', limiter(300, 60_000, 'webhooks'), express.raw({ type: '*/*', limit: '200kb' }), webhooksRouter);   // corps brut AVANT express.json
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', ah(async (_req, res) => { await q('SELECT 1'); res.json({ ok: true }); }));

  // Les limites sont différenciées selon le coût et le risque de chaque opération.
  app.use('/auth', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  // `app.use` filtre par préfixe : sans ce garde, /auth/login/send-code et /auth/login/verify consommaient aussi
  // le quota du mot de passe (une connexion normale en utilisait 3 sur 5). On ne compte ici que POST /auth/login.
  const loginLimiter = limiter(5, 15 * 60_000, 'auth-login');
  app.use('/auth/login', (req, res, next) => (req.path === '/' ? loginLimiter(req, res, next) : next()));
  app.use('/auth/login/send-code', limiter(3, 15 * 60_000, 'auth-login-send-code'));
  app.use('/auth/login/verify', limiter(8, 15 * 60_000, 'auth-login-verify'));
  app.use('/auth/register', limiter(5, 60 * 60_000, 'auth-register'));
  app.use('/auth/verify', limiter(10, 15 * 60_000, 'auth-verify'));
  app.use('/auth/resend-code', limiter(3, 15 * 60_000, 'auth-resend'));
  app.use('/auth/password/forgot', limiter(3, 15 * 60_000, 'auth-password-forgot'));
  app.use('/auth/password/reset', limiter(5, 15 * 60_000, 'auth-password-reset'));
  // Vérifier sa session a lieu à chaque page de l'espace : ce n'est pas une tentative de connexion. Avec la limite de 20 par
  // minute, un organisateur actif (ou plusieurs derrière la même adresse) se retrouvait renvoyé à la page de connexion.
  const authLimiter = limiter(20, 60_000, 'auth-global'); const sessionLimiter = limiter(300, 60_000, 'auth-session');
  app.use('/auth', (req, res, next) => (/^\/(me|refresh|logout)\/?$/.test(req.path) ? sessionLimiter : authLimiter)(req, res, next), authRouter);
  app.use('/contests/:id/candidates/:cid/image', limiter(30, 60_000, 'contest-media-image'));
  app.use('/contests/:id/banner', limiter(30, 60_000, 'contest-media-banner'));
  app.use('/contests/:contestId/tickets/check-in', limiter(120, 60_000, 'ticket-check-in'));
  app.use('/contests/:id/website/assets', limiter(30, 60_000, 'website-assets'));
  app.use('/contests/:id/media/photos', limiter(30, 60_000, 'website-media'));
  // Une seule limite globale pour l'espace organisateur : chaque routeur ci-dessous laisse passer les requêtes
  // qui ne le concernent pas ; monter une limite devant chacun les cumulait (4 écritures en base par requête et
  // plafond effectif de 120/min sur tout le tableau de bord à cause de la limite billetterie).
  app.use('/contests', limiter(300, 60_000, 'contests-global'));
  app.use('/contests', contestsRouter, creatorTicketingRouter, votingRouter, websiteRouter);
  app.use('/media', limiter(600, 60_000, 'media-global'), mediaRouter);
  app.use('/public/contests/:slug/ticket-quote', limiter(30, 60_000, 'public-ticket-quotes'));
  app.use('/public/contests/:slug/ticket-orders', limiter(20, 60_000, 'public-ticket-orders'));
  app.use('/public/ticket-orders', limiter(60, 60_000, 'public-ticket-order-status'));
  // Limite globale de la billetterie publique sur SES adresses seulement (et non sur tout /public).
  app.use(['/public/ticket-orders', '/public/contests/:slug/ticket-types', '/public/contests/:slug/ticket-quote', '/public/contests/:slug/ticket-orders'],
    limiter(300, 60_000, 'public-ticketing-global'));
  app.use('/public', ticketingRouter);
  app.use('/me/kyc/documents', limiter(20, 60_000, 'kyc-documents'));
  app.use('/payouts/otp', limiter(3, 15 * 60_000, 'payouts-otp'));
  app.use('/payouts', limiter(20, 60_000, 'payouts'));
  app.use('/admin', limiter(300, 60_000, 'admin-global'), adminRouter, adminPlatformRouter);
  app.use('/catalog', limiter(120, 60_000, 'catalog'), catalogRouter);
  app.use('/finance', limiter(120, 60_000, 'finance'), financeRouter);
  app.use('/me/payout-destinations/:slot/challenge', limiter(3, 15 * 60_000, 'payout-destination-challenge'));
  app.use('/me/payout-destinations/:slot/verify', limiter(8, 15 * 60_000, 'payout-destination-verify'));
  app.use('/me/contacts/challenge', limiter(3, 15 * 60_000, 'contact-challenge'));
  app.use('/me/contacts/verify', limiter(8, 15 * 60_000, 'contact-verify'));
  // Limite du compte sur /me et /payouts uniquement : sans chemin, elle s'appliquait à toutes les requêtes suivantes.
  app.use(['/me', '/payouts'], limiter(300, 60_000, 'account-global'));
  app.use(accountRouter);                                                    // /me/kyc, /me/balance, /payouts
  app.use('/public/contests/:slug/otp', limiter(5, 60_000, 'public-otp'));
  app.use('/public/contests/:slug/votes', limiter(20, 60_000, 'public-votes'));
  app.use('/public/contests/:slug/orders', limiter(20, 60_000, 'public-orders'));
  // Phase 7 : découverte publique (limite propre à ces adresses, sans toucher aux pages d'événements)
  app.use(['/public/events', '/public/catalog', '/public/categories'], limiter(120, 60_000, 'public-discovery'));
  app.use('/public', discoveryRouter);
  app.use('/public', limiter(300, 60_000, 'public-global'), publicRouter);

  if (!isProd) {          // Simulateur d'agrégateur pour le développement : jamais exposé en production
    app.post('/dev/mock-pay/:ref', (req, res) => {
      mockProvider.setStatus(req.params.ref as string, req.body?.status ?? 'succeeded');
      res.json({ ok: true });
    });
  }
  if (!isProd) {          // Simule le paiement d'une commande (agrégateur factice) : met à jour le statut puis traite l'événement comme un vrai webhook
    app.post('/dev/mock-pay/orders/:reference', ah(async (req, res) => {
      const r = (await q(`SELECT p.provider_reference FROM payments p JOIN vote_orders o ON o.id = p.order_id
                           WHERE o.reference = $1 AND p.provider = 'mock' AND p.provider_reference IS NOT NULL
                           ORDER BY p.initiated_at DESC LIMIT 1`, [req.params.reference])).rows[0];
      if (!r) throw new HttpError(404, 'Paiement introuvable', 'not_found');
      mockProvider.setStatus(r.provider_reference, req.body?.status ?? 'succeeded');
      res.json(await handleProviderEvent(mockProvider, 'dev-' + randomUUID(), r.provider_reference, { dev: true }));
    }));
  }
  if (!isProd) {
    app.post('/dev/mock-pay/ticket-orders/:reference', ah(async (req, res) => {
      const payment = (await q(
        `SELECT p.provider_reference FROM ticket_payments p
          JOIN ticket_orders o ON o.id = p.order_id
         WHERE o.reference = $1 AND p.provider = 'mock'
           AND p.provider_reference IS NOT NULL
         ORDER BY p.initiated_at DESC LIMIT 1`,
        [req.params.reference],
      )).rows[0];
      if (!payment) throw new HttpError(404, 'Paiement de billet introuvable', 'not_found');
      const status = req.body?.status ?? 'succeeded';
      mockProvider.setStatus(payment.provider_reference, status);
      res.json(await handleProviderEvent(
        mockProvider, 'dev-ticket-' + randomUUID(), payment.provider_reference, { dev: true },
      ));
    }));
  }
  app.use((_req, _res, next) => next(new HttpError(404, 'Route introuvable', 'not_found')));
  app.use(errorHandler);
  return app;
}
