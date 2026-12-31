import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ah, HttpError, toCamel, uuidParam } from '../http.js';
import { q, withTx } from '../db.js';
import { config, isProd } from '../config.js';
import { OTP_RESEND_SECONDS, consumeOtp, clearSessionCookies, issueOtp, listSessions, normalizePhone, hashTarget, refreshSession, requireAuth, revokeAllSessions, revokeSessionById, sha256, startSession } from '../security.js';
import { email, sms } from '../providers.js';
import { LOGIN_ATTEMPTS, clearAttempts, countAttempt } from '../attempts.js';

export const authRouter = Router();

/** Règle unique du mot de passe (inscription et réinitialisation) : la même valeur est utilisée par le site (web/lib/password.ts). */
export const PASSWORD_MIN_LENGTH = 8;
const password = z.string().min(PASSWORD_MIN_LENGTH, `${PASSWORD_MIN_LENGTH} caractères minimum`)
  .regex(/[a-z]/, 'Au moins une minuscule')
  .regex(/[A-Z]/, 'Au moins une majuscule')
  .regex(/[0-9]/, 'Au moins un chiffre');
const identifier = z.object({ email: z.string().trim().email().transform((value) => value.toLowerCase()).optional(), phone: z.string().optional() })
  .refine((v) => !!v.email !== !!v.phone, 'Fournir soit un email, soit un téléphone');
const publicUser = (u: any) => toCamel({
  id: u.id, email: u.email, phone: u.phone, full_name: u.full_name, role: u.role, locale: u.locale,
  kyc_status: u.kyc_status, account_status: u.account_status, account_status_reason: u.account_status_reason,
  email_verified_at: u.email_verified_at, phone_verified_at: u.phone_verified_at });

async function deliverCode(channel: 'email' | 'sms', target: string, code: string, purpose: 'signup' | 'password_reset' | 'login' | 'contact') {
  const label = purpose === 'signup' ? 'validation de votre compte' : purpose === 'login' ? 'connexion à votre compte' : purpose === 'contact' ? 'vérification de ce contact' : 'réinitialisation de votre mot de passe';
  const message = `Votre code VOTALLY pour la ${label} est : ${code}. Il expire dans 10 minutes. Ne le communiquez à personne.`;
  if (channel === 'email') await email.send({ to: target, subject: purpose === 'signup' ? 'VOTALLY — Vérification du compte' : purpose === 'login' ? 'VOTALLY — Code de connexion' : purpose === 'contact' ? 'VOTALLY — Vérification du contact' : 'VOTALLY — Réinitialisation du mot de passe', text: message });
  else await sms.send(target, message);
}
const genericRecoveryMessage = 'Si un compte vérifié correspond à ces informations, un code vient d’être envoyé.';

function recordAuthEvent(actorId: string | null, actorType: 'user' | 'system', action: string, objectId: string) {
  q('SELECT audit($1, $2, $3, $4, $5)', [actorId, actorType, action, 'auth_account', objectId])
    .catch((error) => console.error('[auth-audit]', error?.code ?? 'failed'));
}

authRouter.post('/register', ah(async (req, res) => {
  const body = identifier.safeExtend({
    password, fullName: z.string().min(2).max(120), locale: z.enum(['fr', 'en']).default('fr'),
    acceptTerms: z.literal(true, { error: 'Acceptation des CGU obligatoire' }),
    termsVersion: z.string().default('2026-10'),
  }).parse(req.body);
  const emailAddress = body.email?.toLowerCase(), phone = body.phone ? normalizePhone(body.phone) : undefined;
  const hash = await bcrypt.hash(body.password, config.BCRYPT_COST);
  const target = emailAddress ?? phone!;
  const channel = emailAddress ? 'email' : 'sms';
  const code = await withTx(null, async (c) => {
    await c.query(`INSERT INTO users (email, phone, password_hash, full_name, locale, terms_version, terms_accepted_at)
      VALUES ($1, $2, $3, $4, $5, $6, now())`, [emailAddress ?? null, phone ?? null, hash, body.fullName, body.locale, body.termsVersion]);
    return issueOtp(c, 'signup', channel, target, req.ip);
  });
  await deliverCode(channel, target, code, 'signup');
  res.status(201).json({ message: 'Code de vérification envoyé', retryAfter: OTP_RESEND_SECONDS, ...(isProd ? {} : { devCode: code }) });
}));

authRouter.post('/verify', ah(async (req, res) => {
  const body = identifier.safeExtend({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  const emailAddress = body.email?.toLowerCase(), phone = body.phone ? normalizePhone(body.phone) : undefined;
  const existing = (await q(emailAddress
    ? 'SELECT id, account_status FROM users WHERE email = $1 AND deleted_at IS NULL'
    : 'SELECT id, account_status FROM users WHERE phone = $1 AND deleted_at IS NULL', [emailAddress ?? phone])).rows[0];
  if (!existing) throw new HttpError(400, 'Code invalide ou expiré', 'invalid_code');
  if (existing.account_status !== 'active') throw new HttpError(403, 'Ce compte est suspendu ou désactivé', 'account_unavailable');
  if (!(await consumeOtp('signup', (emailAddress ?? phone)!, body.code))) throw new HttpError(400, 'Code invalide ou expiré', 'invalid_code');
  const r = await q(emailAddress
    ? 'UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE email = $1 AND deleted_at IS NULL RETURNING *'
    : 'UPDATE users SET phone_verified_at = COALESCE(phone_verified_at, now()) WHERE phone = $1 AND deleted_at IS NULL RETURNING *', [emailAddress ?? phone]);
  const user = r.rows[0];
  if (!user) throw new HttpError(404, 'Compte introuvable', 'not_found');
  await startSession(req, res, user);
  recordAuthEvent(user.id, 'user', 'auth.account_verified', user.id);
  res.json({ user: publicUser(user) });
}));

authRouter.post('/resend-code', ah(async (req, res) => {
  const body = identifier.parse(req.body);
  const emailAddress = body.email?.toLowerCase(), phone = body.phone ? normalizePhone(body.phone) : undefined;
  const channel = emailAddress ? 'email' : 'sms', target = emailAddress ?? phone!;
  const user = (await q(emailAddress
    ? 'SELECT email_verified_at AS verified, account_status FROM users WHERE email = $1 AND deleted_at IS NULL'
    : 'SELECT phone_verified_at AS verified, account_status FROM users WHERE phone = $1 AND deleted_at IS NULL', [target])).rows[0];
  if (!user || user.verified || user.account_status !== 'active') return res.json({ message: genericRecoveryMessage, retryAfter: OTP_RESEND_SECONDS });
  let code: string;
  try { code = await withTx(null, (c) => issueOtp(c, 'signup', channel, target, req.ip)); }
  catch (error) { if (error instanceof HttpError && error.code === 'otp_throttled') return res.json({ message: genericRecoveryMessage, retryAfter: OTP_RESEND_SECONDS }); throw error; }
  try { await deliverCode(channel, target, code, 'signup'); }
  catch (error) { console.error('[auth] resend delivery failed', error); return res.json({ message: genericRecoveryMessage, retryAfter: OTP_RESEND_SECONDS }); }
  res.json({ message: genericRecoveryMessage, retryAfter: OTP_RESEND_SECONDS, ...(isProd ? {} : { devCode: code }) });
}));

// Un hachage factice MAIS valide, au même coût que les vrais : sans lui, bcrypt rejetait aussitôt le faux
// hachage (0 ms contre ~250 ms), ce qui révélait par le temps de réponse si un email ou un numéro est inscrit.
let dummyHash: Promise<string> | undefined;
const dummyPasswordHash = () => (dummyHash ??= bcrypt.hash(randomBytes(16).toString('hex'), config.BCRYPT_COST));

authRouter.post('/login', ah(async (req, res) => {
  const body = identifier.safeExtend({ password: z.string().min(1) }).parse(req.body);
  const target = body.email ?? normalizePhone(body.phone!);
  const r = await q(body.email
    ? 'SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL'
    : 'SELECT * FROM users WHERE phone = $1 AND deleted_at IS NULL', [target]);
  const user = r.rows[0];
  // Compté par compte visé, inscrit ou non (la réponse ne révèle donc pas si le compte existe).
  await countAttempt('login-account', target.toLowerCase(), LOGIN_ATTEMPTS);
  const ok = await bcrypt.compare(body.password, user?.password_hash ?? await dummyPasswordHash());
  const targetHash = hashTarget(target).toString('hex');
  if (!user || !ok) {
    recordAuthEvent(null, 'system', 'auth.login_failed', targetHash);
    throw new HttpError(401, 'Identifiants incorrects', 'bad_credentials');
  }
  await clearAttempts('login-account', target.toLowerCase());
  if (user.account_status !== 'active') throw new HttpError(403, 'Ce compte est suspendu ou désactivé', 'account_unavailable');
  const methods = [
    ...(user.email && user.email_verified_at ? [{ channel: 'email', masked: user.email.replace(/^(.).+(@.*)$/, '$1•••$2') }] : []),
    ...(user.phone && user.phone_verified_at ? [{ channel: 'sms', masked: user.phone.replace(/^(\+\d{3})\d+(\d{2})$/, '$1•••••••$2') }] : []),
  ];
  if (!methods.length) throw new HttpError(403, 'Compte non vérifié : termine ton inscription avec le code reçu', 'unverified');
  const challenge = jwt.sign({ sub: user.id, purpose: 'login' }, config.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  res.json({ requiresOtp: true, challenge, methods });
}));

authRouter.post('/login/send-code', ah(async (req, res) => {
  const body = z.object({ challenge: z.string(), channel: z.enum(['email', 'sms']) }).parse(req.body);
  let payload: jwt.JwtPayload;
  try { payload = jwt.verify(body.challenge, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload; }
  catch { throw new HttpError(401, 'Étape de connexion expirée. Recommence.', 'login_challenge_expired'); }
  if (payload.purpose !== 'login' || !payload.sub) throw new HttpError(401, 'Étape de connexion invalide', 'login_challenge_invalid');
  const user = (await q('SELECT id, email, phone, email_verified_at, phone_verified_at, account_status FROM users WHERE id = $1 AND deleted_at IS NULL', [payload.sub])).rows[0];
  if (!user || user.account_status !== 'active') throw new HttpError(401, 'Étape de connexion invalide', 'login_challenge_invalid');
  const target = body.channel === 'email' ? user.email : user.phone;
  const verified = body.channel === 'email' ? user.email_verified_at : user.phone_verified_at;
  if (!target || !verified) throw new HttpError(400, 'Ce canal n’est pas vérifié sur ce compte', 'channel_not_verified');
  const code = await withTx(null, (c) => issueOtp(c, 'login', body.channel, target, req.ip));
  await deliverCode(body.channel, target, code, 'login');
  res.json({ message: 'Code de connexion envoyé', retryAfter: OTP_RESEND_SECONDS, ...(isProd ? {} : { devCode: code }) });
}));

authRouter.post('/login/verify', ah(async (req, res) => {
  const body = z.object({ challenge: z.string(), channel: z.enum(['email', 'sms']), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  let payload: jwt.JwtPayload;
  try { payload = jwt.verify(body.challenge, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload; }
  catch { throw new HttpError(401, 'Étape de connexion expirée. Recommence.', 'login_challenge_expired'); }
  if (payload.purpose !== 'login' || !payload.sub) throw new HttpError(401, 'Étape de connexion invalide', 'login_challenge_invalid');
  const user = (await q('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [payload.sub])).rows[0];
  if (!user || user.account_status !== 'active') throw new HttpError(401, 'Étape de connexion invalide', 'login_challenge_invalid');
  const target = body.channel === 'email' ? user.email : user.phone;
  const verified = body.channel === 'email' ? user.email_verified_at : user.phone_verified_at;
  if (!target || !verified || !(await consumeOtp('login', target, body.code))) throw new HttpError(400, 'Code invalide ou expiré', 'invalid_code');
  await startSession(req, res, user);
  recordAuthEvent(user.id, 'user', 'auth.login_succeeded', user.id);
  res.json({ user: publicUser(user) });
}));

authRouter.post('/password/forgot', ah(async (req, res) => {
  const body = identifier.parse(req.body);
  const channel = body.email ? 'email' as const : 'sms' as const;
  const target = body.email ?? normalizePhone(body.phone!);
  const field = channel === 'email' ? 'email' : 'phone';
  const verifiedColumn = channel === 'email' ? 'email_verified_at' : 'phone_verified_at';
  const user = (await q(`SELECT id, ${verifiedColumn} AS verified, account_status FROM users WHERE ${field} = $1 AND deleted_at IS NULL`, [target])).rows[0];
  if (!user || !user.verified || user.account_status !== 'active') return res.json({ message: genericRecoveryMessage, retryAfter: OTP_RESEND_SECONDS });
  let code: string;
  try { code = await withTx(null, (c) => issueOtp(c, 'password_reset', channel, target, req.ip)); }
  catch (error) { if (error instanceof HttpError && error.code === 'otp_throttled') return res.json({ message: genericRecoveryMessage, retryAfter: OTP_RESEND_SECONDS }); throw error; }
  try { await deliverCode(channel, target, code, 'password_reset'); }
  catch (error) { console.error('[auth] password recovery delivery failed', error instanceof Error ? error.name : 'delivery_failed'); return res.json({ message: genericRecoveryMessage, retryAfter: OTP_RESEND_SECONDS }); }
  res.json({ message: genericRecoveryMessage, retryAfter: OTP_RESEND_SECONDS, ...(isProd ? {} : { devCode: code }) });
}));

authRouter.post('/password/reset', ah(async (req, res) => {
  const body = identifier.safeExtend({ code: z.string().regex(/^\d{6}$/), newPassword: password }).parse(req.body);
  const channel = body.email ? 'email' as const : 'sms' as const;
  const target = body.email ?? normalizePhone(body.phone!);
  const field = channel === 'email' ? 'email' : 'phone';
  const verifiedColumn = channel === 'email' ? 'email_verified_at' : 'phone_verified_at';
  const user = (await q(`SELECT id, account_status, ${verifiedColumn} AS verified FROM users WHERE ${field} = $1 AND deleted_at IS NULL`, [target])).rows[0];
  if (!user || !user.verified || user.account_status !== 'active') throw new HttpError(400, 'Code invalide ou expiré', 'invalid_code');
  if (!(await consumeOtp('password_reset', target, body.code))) throw new HttpError(400, 'Code invalide ou expiré', 'invalid_code');
  const hash = await bcrypt.hash(body.newPassword, config.BCRYPT_COST);
  await withTx(user.id, async (c) => {
    await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, hash]);
    await c.query(`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'password_reset'
      WHERE user_id = $1 AND revoked_at IS NULL`, [user.id]);
  });
  await clearAttempts('login-account', target.toLowerCase());   // un compte bloqué par des essais ratés est débloqué
  clearSessionCookies(res);
  recordAuthEvent(user.id, 'user', 'auth.password_reset', user.id);
  res.json({ message: 'Mot de passe modifié. Connectez-vous avec votre nouveau mot de passe.' });
}));

authRouter.post('/refresh', ah(async (req, res) => { res.json(await refreshSession(req, res)); }));

authRouter.post('/logout', ah(async (req, res) => {
  const refresh = req.cookies?.votally_refresh;
  if (typeof refresh === 'string') {
    const revoked = await q(`UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, now()), revoke_reason = COALESCE(revoke_reason, 'user_logout')
      WHERE refresh_token_hash = $1 AND revoked_at IS NULL RETURNING user_id`, [sha256(refresh)]);
    if (revoked.rows[0]?.user_id) recordAuthEvent(revoked.rows[0].user_id, 'user', 'auth.logout', revoked.rows[0].user_id);
  }
  clearSessionCookies(res);
  res.json({ ok: true });
}));

authRouter.get('/me', requireAuth, ah(async (req, res) => {
  const r = await q('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [req.user!.id]);
  if (!r.rows[0]) throw new HttpError(401, 'Session invalide', 'unauthenticated');
  res.json({ user: publicUser(r.rows[0]) });
}));
authRouter.get('/sessions', requireAuth, ah(async (req, res) => {
  const sessions = await listSessions(req.user!.id, req.user!.sessionId);
  res.json({ sessions: sessions.map((s) => toCamel(s)) });
}));
authRouter.delete('/sessions/:id', requireAuth, ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await revokeSessionById(id, req.user!.id);
  recordAuthEvent(req.user!.id, 'user', 'auth.session_revoked', id);
  if (id === req.user!.sessionId) clearSessionCookies(res);
  res.json({ ok: true });
}));
authRouter.post('/sessions/revoke-others', requireAuth, ah(async (req, res) => {
  await revokeAllSessions(req.user!.id, req.user!.sessionId);
  recordAuthEvent(req.user!.id, 'user', 'auth.other_sessions_revoked', req.user!.id);
  res.json({ ok: true });
}));
authRouter.post('/sessions/revoke-all', requireAuth, ah(async (req, res) => {
  await revokeAllSessions(req.user!.id);
  recordAuthEvent(req.user!.id, 'user', 'auth.all_sessions_revoked', req.user!.id);
  clearSessionCookies(res);
  res.json({ ok: true });
}));
