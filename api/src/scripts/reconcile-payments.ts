import { pool } from '../db.js';
import { reconcilePendingPayments } from '../payments/reconcile.js';

/** Rapprochement manuel (exploitation) : `npm --prefix api run payments:reconcile`. */
const result = await reconcilePendingPayments({ olderThanSeconds: Number(process.env.RECONCILE_OLDER_THAN_SECONDS ?? 120) });
console.log(JSON.stringify(result, null, 2));
await pool.end();
