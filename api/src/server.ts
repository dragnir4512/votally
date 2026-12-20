import { createApp } from './app.js';
import { flushMonitoring, initMonitoring, reportError } from './monitoring.js';
import { config } from './config.js';
import { pool, q, rateLimitPool } from './db.js';
import { promoteBootstrapAdmin } from './bootstrap-admin.js';
import { settlePayouts } from './payouts.js';
import { reconcilePendingPayments } from './payments/reconcile.js';

initMonitoring();
const app = createApp();
// File d'attente des connexions plus large que la valeur par défaut (511) : absorbe les pics d'affluence.
const server = app.listen({ port: config.PORT, backlog: 4096 }, () => console.log(`API VOTALLY sur http://localhost:${config.PORT} (${config.NODE_ENV})`));

// Tâche de fond : expire les commandes en attente dépassées (toutes les minutes)
const timer = setInterval(() => { q('SELECT expire_pending_orders()').catch((e) => { console.error('[expire]', e.message); reportError(e, { task: 'expire_orders' }); }); }, 60_000);

// Rapprochement : paiements Mercy Pay encore en attente revérifiés auprès de l'agrégateur (webhook perdu ou
// connexion lente) chaque minute ; un passage ne démarre pas tant que le précédent n'est pas terminé.
let reconciling = false;
const reconcileTimer = config.PAYMENT_PROVIDER === 'mercypay'
  ? setInterval(() => { if (reconciling) return; reconciling = true; reconcilePendingPayments().catch((e) => { console.error('[rapprochement]', e.message); reportError(e, { task: 'reconcile_payments' }); }).finally(() => { reconciling = false; }); }, 60_000)
  : undefined;

// Audit point 1 : clôture automatique des votes et des événements arrivés à leur date de fin (chaque minute).
const closeTimer = setInterval(() => { q('SELECT close_ended_events()').catch((e) => { console.error('[clôture]', e.message); reportError(e, { task: 'close_ended_events' }); }); }, 60_000);

const payoutTimer = setInterval(() => { settlePayouts().catch((e) => { console.error('[retraits]', e.message); reportError(e, { task: 'settle_payouts' }); }); }, 60_000);

// Nettoyage périodique des clés de limitation de débit expirées.
const rateLimitCleanupTimer = setInterval(() => {
  Promise.all([
    q("DELETE FROM api_rate_limits WHERE reset_at < now() - interval '1 day'"),
    q("DELETE FROM otp_codes WHERE expires_at < now() - interval '7 days'"),
  ]).catch((e) => { console.error('[security-cleanup]', e.message); reportError(e, { task: 'security_cleanup' }); });
}, 60 * 60_000);

// Premier administrateur (offre gratuite de Render : pas de console pour lancer scripts/make-admin.mjs).
if (config.BOOTSTRAP_ADMIN_EMAIL) {
  promoteBootstrapAdmin(config.BOOTSTRAP_ADMIN_EMAIL)
    .then((r) => console.log(`[admin] ${r}`))
    .catch((e) => { console.error('[admin]', e.message); reportError(e, { task: 'bootstrap_admin' }); });
}

const shutdown = () => { clearInterval(timer); clearInterval(closeTimer); clearInterval(reconcileTimer); clearInterval(payoutTimer); clearInterval(rateLimitCleanupTimer); server.close(() => flushMonitoring().then(() => Promise.all([pool.end(), rateLimitPool.end()])).then(() => process.exit(0))); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
