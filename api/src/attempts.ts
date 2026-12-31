import { createHmac } from 'node:crypto';
import { config } from './config.js';
import { rateLimitPool } from './db.js';
import { HttpError } from './http.js';

/**
 * Limite d'ESSAIS RATÉS sur une cible précise (un compte, l'accès à un événement), en plus des limites par adresse IP
 * de app.ts : changer d'adresse ne permet plus de deviner un mot de passe sans fin.
 * L'essai est compté AVANT la vérification (des essais simultanés ne passent donc pas entre les mailles) ;
 * appeler la fonction renvoyée quand l'essai est bon pour ne pas le compter.
 */
const keyOf = (scope: string, subject: string) =>
  `${scope}:${createHmac('sha256', config.PHONE_HASH_PEPPER).update(subject).digest('hex')}`;

export async function countAttempt(scope: string, subject: string, limit: number, windowMs = 15 * 60_000): Promise<() => Promise<void>> {
  const key = keyOf(scope, subject);
  const row = (await rateLimitPool.query(
    `INSERT INTO api_rate_limits (rate_key, total_hits, reset_at)
     VALUES ($1, 1, now() + ($2 * interval '1 millisecond'))
     ON CONFLICT (rate_key) DO UPDATE SET
       total_hits = CASE WHEN api_rate_limits.reset_at <= now() THEN 1 ELSE api_rate_limits.total_hits + 1 END,
       reset_at = CASE WHEN api_rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE api_rate_limits.reset_at END,
       updated_at = now()
     RETURNING total_hits, GREATEST(1, ceil(extract(epoch FROM reset_at - now())))::int AS wait`,
    [key, windowMs],
  )).rows[0];
  if (Number(row.total_hits) > limit) {
    const wait = Number(row.wait), minutes = Math.ceil(wait / 60);
    throw new HttpError(429, `Trop de tentatives. Réessaie dans ${minutes} min.`, 'too_many_attempts', wait);
  }
  return async () => {
    await rateLimitPool.query(          // la table refuse un compteur à 0 : le dernier essai rendu supprime la ligne
      `WITH last AS (DELETE FROM api_rate_limits WHERE rate_key = $1 AND total_hits <= 1)
       UPDATE api_rate_limits SET total_hits = total_hits - 1 WHERE rate_key = $1 AND total_hits > 1`, [key]);
  };
}

/** Remet le compteur à zéro (connexion réussie, mot de passe réinitialisé). */
export const clearAttempts = (scope: string, subject: string) =>
  rateLimitPool.query('DELETE FROM api_rate_limits WHERE rate_key = $1', [keyOf(scope, subject)]);

export const LOGIN_ATTEMPTS = 20;          // par compte visé, en 15 min
export const PASSWORD_CONFIRM_ATTEMPTS = 10; // par compte connecté, en 15 min
export const CODES_PER_HOUR = 10;            // codes envoyés à un même destinataire pour un même usage, en 1 h
export const CODE_CHECKS_PER_HOUR = 20;      // codes faux saisis pour un même destinataire et un même usage, en 1 h
export const EVENT_ACCESS_ATTEMPTS = 20;   // par événement et par adresse IP, en 15 min (un réseau mobile partage une adresse)
