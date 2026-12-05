import { withTx } from './db.js';

/**
 * Donne le rôle administrateur à un compte existant dont l'email est VÉRIFIÉ. Ne crée jamais de compte et ne fait
 * rien s'il est déjà administrateur. Le rôle d'équipe (super_admin) est posé par la base (migration 029).
 */
export async function promoteBootstrapAdmin(email: string): Promise<string> {
  return withTx(null, async (c) => {
    const u = (await c.query(`SELECT id, role FROM users WHERE email = $1 AND deleted_at IS NULL AND email_verified_at IS NOT NULL
                              FOR UPDATE`, [email.toLowerCase()])).rows[0];
    if (!u) return `aucun compte vérifié pour ${email.replace(/^(.).+(@.*)$/, '$1•••$2')} : inscris-toi d'abord, puis redémarre l'API`;
    if (u.role === 'admin') return 'compte déjà administrateur, rien à faire (tu peux retirer BOOTSTRAP_ADMIN_EMAIL)';
    await c.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [u.id]);
    return 'compte promu administrateur (retire maintenant BOOTSTRAP_ADMIN_EMAIL)';
  });
}
