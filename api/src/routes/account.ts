import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ah, HttpError, toCamel } from '../http.js';
import { q, withTx } from '../db.js';
import { OTP_RESEND_SECONDS, consumeOtp, issueOtp, normalizePhone, requireAuth } from '../security.js';
import { defaultPayoutProvider, email, sms } from '../providers.js';
import { PASSWORD_CONFIRM_ATTEMPTS, countAttempt } from '../attempts.js';
import { dispatchPayout } from '../payouts.js';
import { config, isProd } from '../config.js';
import { sniffDocument } from '../images.js';
import { bodyBuffer, checkQuota, rawFile, storeFile } from './media.js';

export const accountRouter = Router();
accountRouter.use(['/me', '/payouts'], requireAuth);

// ---------- Profil du compte ----------
accountRouter.get('/me/profile', ah(async (req, res) => {
  const r = (await q(
    'SELECT id, email, phone, full_name, locale, role, account_status, email_verified_at, phone_verified_at, created_at FROM users WHERE id = $1 AND deleted_at IS NULL',
    [req.user!.id])).rows[0];
  if (!r) throw new HttpError(401, 'Session invalide', 'unauthenticated');
  res.json({ profile: toCamel(r) });
}));

accountRouter.patch('/me/profile', ah(async (req, res) => {
  const body = z.object({
    fullName: z.string().trim().min(2).max(120).optional(),
    locale: z.enum(['fr', 'en']).optional(),
  }).strict().refine((v) => Object.keys(v).length > 0, 'Au moins un champ doit être fourni').parse(req.body);
  const r = (await q(
    `UPDATE users
        SET full_name = COALESCE($2, full_name),
            locale = COALESCE($3, locale)
      WHERE id = $1 AND deleted_at IS NULL AND account_status = 'active'
      RETURNING id, email, phone, full_name, locale, role, account_status, email_verified_at, phone_verified_at, created_at`,
    [req.user!.id, body.fullName ?? null, body.locale ?? null])).rows[0];
  if (!r) throw new HttpError(401, 'Session invalide', 'unauthenticated');
  res.json({ profile: toCamel(r) });
}));

const kycPublic = (r: any) => r && toCamel({
  id: r.id, type: r.type, legal_name: r.legal_name, id_document_type: r.id_document_type, niu: r.niu, payout_method: r.payout_method,
  payout_phone_masked: r.payout_phone.slice(0, 4) + '** *** *' + r.payout_phone.slice(-2), payout_account_name: r.payout_account_name,
  status: r.status, rejection_reason: r.rejection_reason, submitted_at: r.submitted_at, reviewed_at: r.reviewed_at });

// ---------- Coordonnées secondaires (email / téléphone) ----------
function maskContactPhone(phone: string) { return phone.replace(/^(\+\d{3})\d+(\d{2})$/, '$1•••••••$2'); }
accountRouter.get('/me/contacts', ah(async (req, res) => {
  const u = (await q('SELECT email, phone, email_verified_at, phone_verified_at FROM users WHERE id = $1 AND deleted_at IS NULL', [req.user!.id])).rows[0];
  if (!u) throw new HttpError(401, 'Session invalide', 'unauthenticated');
  res.json({ contacts: { email: u.email, emailVerified: !!u.email_verified_at, phone: u.phone ? maskContactPhone(u.phone) : null, phoneVerified: !!u.phone_verified_at } });
}));
accountRouter.post('/me/contacts/challenge', ah(async (req, res) => {
  const b = z.object({ channel: z.enum(['email', 'sms']), target: z.string().min(3).max(254), currentPassword: z.string().max(200).optional() }).strict().parse(req.body);
  const target = b.channel === 'email' ? z.string().email().parse(b.target).toLowerCase() : normalizePhone(b.target);
  // Une session ouverte (téléphone emprunté, cookie volé) ne suffit pas : ces coordonnées reçoivent les codes de
  // connexion, de réinitialisation du mot de passe et de retrait.
  if (!b.currentPassword) throw new HttpError(403, 'Saisis ton mot de passe actuel pour modifier tes coordonnées', 'password_confirmation_required');
  const release = await countAttempt('contact-password', req.user!.id, PASSWORD_CONFIRM_ATTEMPTS);
  const me = (await q('SELECT password_hash FROM users WHERE id = $1 AND deleted_at IS NULL', [req.user!.id])).rows[0];
  if (!me || !(await bcrypt.compare(b.currentPassword, me.password_hash))) throw new HttpError(403, 'Mot de passe actuel incorrect', 'password_confirmation_invalid');
  await release();
  const col = b.channel === 'email' ? 'email' : 'phone';
  const duplicate = (await q(`SELECT id FROM users WHERE ${col} = $1 AND id <> $2 AND deleted_at IS NULL`, [target, req.user!.id])).rows[0];
  if (duplicate) throw new HttpError(409, 'Cette coordonnée est déjà utilisée par un autre compte', 'contact_in_use');
  const token = jwt.sign({ sub: req.user!.id, purpose: 'contact', channel: b.channel, target }, config.JWT_SECRET, { algorithm: 'HS256', expiresIn: '10m' });
  const code = await withTx(null, (c) => issueOtp(c, 'contact', b.channel, target, req.ip));
  const message = `Votre code VOTALLY est : ${code}. Il expire dans 10 minutes. Ne le communiquez à personne.`;
  if (b.channel === 'email') await email.send({ to: target, subject: 'VOTALLY — Vérification du contact', text: message });
  else await sms.send(target, message);
  res.json({ message: 'Code envoyé', challenge: token, retryAfter: OTP_RESEND_SECONDS, ...(isProd ? {} : { devCode: code }) });
}));
accountRouter.post('/me/contacts/verify', ah(async (req, res) => {
  const b = z.object({ challenge: z.string(), code: z.string().regex(/^\d{6}$/) }).strict().parse(req.body);
  let p: jwt.JwtPayload;
  try { p = jwt.verify(b.challenge, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload; }
  catch { throw new HttpError(400, 'Demande de vérification expirée', 'contact_challenge_expired'); }
  if (p.purpose !== 'contact' || p.sub !== req.user!.id || !['email', 'sms'].includes(String(p.channel)) || typeof p.target !== 'string')
    throw new HttpError(400, 'Demande de vérification invalide', 'contact_challenge_invalid');
  const channel = p.channel as 'email' | 'sms', target = p.target;
  if (!(await consumeOtp('contact', target, b.code))) throw new HttpError(400, 'Code invalide ou expiré', 'invalid_code');
  const col = channel === 'email' ? 'email' : 'phone', verifiedCol = channel === 'email' ? 'email_verified_at' : 'phone_verified_at';
  const duplicate = (await q(`SELECT id FROM users WHERE ${col} = $1 AND id <> $2 AND deleted_at IS NULL`, [target, req.user!.id])).rows[0];
  if (duplicate) throw new HttpError(409, 'Cette coordonnée est déjà utilisée par un autre compte', 'contact_in_use');
  const before = (await q('SELECT email, phone, email_verified_at, phone_verified_at FROM users WHERE id = $1', [req.user!.id])).rows[0];
  await q(`UPDATE users SET ${col} = $2, ${verifiedCol} = now() WHERE id = $1`, [req.user!.id, target]);
  q('SELECT audit($1, $2, $3, $4, $5)', [req.user!.id, 'user', `account.${col}_changed`, 'auth_account', req.user!.id])
    .catch((error) => console.error('[auth-audit]', error?.code ?? 'failed'));
  // Prévenir l'ancienne coordonnée : le vrai titulaire du compte voit un changement qu'il n'a pas fait.
  if (before?.[col] !== target) {
    const notice = `VOTALLY : ${channel === 'email' ? 'l’adresse email' : 'le numéro'} de votre compte vient d’être modifié. Si ce n’est pas vous, réinitialisez votre mot de passe et contactez-nous.`;
    const alert = before?.email && before.email_verified_at ? email.send({ to: before.email, subject: 'VOTALLY — Coordonnées modifiées', text: notice })
      : before?.phone && before.phone_verified_at ? sms.send(before.phone, notice) : null;
    alert?.catch(() => console.error('[contact] alerte de changement non envoyée'));
  }
  res.json({ message: 'Coordonnée vérifiée et enregistrée' });
}));

// ---------- Vérification d'identité (KYC) ----------
/** Envoi d'une pièce justificative (privée : seul un administrateur peut la consulter). */
accountRouter.post('/me/kyc/documents', rawFile, ah(async (req, res) => {
  const kind = z.enum(['id', 'org']).parse(req.query.kind);
  await checkQuota(req.user!.id, ['kyc_id', 'kyc_org'], 12);
  const data = bodyBuffer(req);
  const doc = await sniffDocument(data);
  const key = await storeFile({ userId: req.user!.id, data, ext: doc.ext, contentType: doc.contentType, purpose: kind === 'id' ? 'kyc_id' : 'kyc_org', visibility: 'private' });
  res.status(201).json({ key });
}));

accountRouter.get('/me/kyc', ah(async (req, res) => {
  const r = (await q('SELECT * FROM creator_kyc WHERE user_id = $1 ORDER BY submitted_at DESC LIMIT 1', [req.user!.id])).rows[0];
  res.json({ kyc: kycPublic(r) ?? null });
}));

const kycBody = z.object({
  type: z.enum(['individual', 'organization']),
  legalName: z.string().trim().min(3).max(160),
  idDocumentType: z.enum(['cni', 'passport']),
  idDocumentKey: z.string(),
  organizationDocKeys: z.record(z.string().max(40), z.string()).default({}),     // ex. { recepisse: clé, rccm: clé }
  niu: z.string().trim().max(40).nullish(),
  payoutMethod: z.enum(['mtn_momo', 'orange_money']),
  payoutPhone: z.string(),
  payoutAccountName: z.string().trim().min(3).max(160),
});

accountRouter.post('/me/kyc', ah(async (req, res) => {
  const b = kycBody.parse(req.body);
  const keys = [b.idDocumentKey, ...Object.values(b.organizationDocKeys)];
  // Chaque pièce doit avoir été envoyée par CET utilisateur, avec le bon usage
  const owned = (await q(`SELECT key, purpose FROM uploads WHERE owner_user_id = $1 AND key = ANY($2)`, [req.user!.id, keys])).rows;
  const purposeOf = new Map(owned.map((o) => [o.key, o.purpose]));
  if (purposeOf.get(b.idDocumentKey) !== 'kyc_id') throw new HttpError(400, 'Pièce d\'identité manquante ou invalide', 'invalid_document');
  for (const k of Object.values(b.organizationDocKeys)) if (purposeOf.get(k) !== 'kyc_org') throw new HttpError(400, 'Document de l\'organisation invalide', 'invalid_document');
  if (b.type === 'organization' && Object.keys(b.organizationDocKeys).length === 0) throw new HttpError(400, 'Les documents de l\'organisation sont obligatoires', 'invalid_document');
  const phone = normalizePhone(b.payoutPhone);
  try {
    const r = await withTx(req.user!.id, (c) => c.query(
      `INSERT INTO creator_kyc (user_id, type, legal_name, id_document_type, id_document_key, organization_docs, niu, payout_method, payout_phone, payout_account_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [req.user!.id, b.type, b.legalName, b.idDocumentType, b.idDocumentKey, JSON.stringify(b.organizationDocKeys), b.niu ?? null, b.payoutMethod, phone, b.payoutAccountName]));
    // Le numéro du dossier devient le numéro principal de retrait (à vérifier par code), sauf s'il existe déjà.
    await upsertDestination(req.user!.id, 'primary', { method: b.payoutMethod, phone, accountName: b.payoutAccountName }, { onlyIfMissing: true });
    res.status(201).json({ kyc: kycPublic(r.rows[0]) });
  } catch (e: any) {
    if (e.code === '23505') throw new HttpError(409, 'Un dossier est déjà en cours d\'examen ou validé', 'kyc_exists');
    throw e;
  }
}));


// ---------- Numéros de retrait (principal et secondaire), vérifiés par code ----------
type Slot = 'primary' | 'secondary';
const maskPayoutPhone = (p: string) => p.slice(0, 4) + '** *** *' + p.slice(-2);
const destinationPublic = (d: any) => d && {
  id: d.id, slot: d.slot as Slot, method: d.method, phoneMasked: maskPayoutPhone(d.payout_phone), accountName: d.account_name,
  verified: !!d.verified_at, verifiedAt: d.verified_at, updatedAt: d.updated_at };

async function activeDestinations(userId: string) {
  return (await q(`SELECT * FROM payout_destinations WHERE user_id = $1 AND deleted_at IS NULL ORDER BY slot = 'secondary', created_at`, [userId])).rows;
}

/** Crée ou modifie le numéro d'un emplacement. La base remet la vérification à zéro si le numéro ou l'opérateur change. */
async function upsertDestination(userId: string, slot: Slot, v: { method: string; phone: string; accountName: string }, opts: { onlyIfMissing?: boolean } = {}) {
  return withTx(userId, async (c) => {
    const cur = (await c.query(`SELECT * FROM payout_destinations WHERE user_id = $1 AND slot = $2 AND deleted_at IS NULL FOR UPDATE`, [userId, slot])).rows[0];
    if (cur && opts.onlyIfMissing) return cur;
    if (cur) return (await c.query(`UPDATE payout_destinations SET method = $2, payout_phone = $3, account_name = $4 WHERE id = $1 RETURNING *`,
      [cur.id, v.method, v.phone, v.accountName])).rows[0];
    return (await c.query(`INSERT INTO payout_destinations (user_id, slot, method, payout_phone, account_name) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [userId, slot, v.method, v.phone, v.accountName])).rows[0];
  });
}

accountRouter.get('/me/payout-destinations', ah(async (req, res) => {
  res.json({ destinations: (await activeDestinations(req.user!.id)).map(destinationPublic) });
}));

const destinationBody = z.object({
  method: z.enum(['mtn_momo', 'orange_money']),
  phone: z.string().min(6).max(25),
  accountName: z.string().trim().min(2).max(160).optional(),
}).strict();

accountRouter.put('/me/payout-destinations/:slot', ah(async (req, res) => {
  const slot = z.enum(['primary', 'secondary']).parse(req.params.slot) as Slot;
  const b = destinationBody.parse(req.body);
  const phone = normalizePhone(b.phone);
  const mine = await activeDestinations(req.user!.id);
  const other = mine.find((d) => d.slot !== slot);
  if (other && other.payout_phone === phone && other.method === b.method) throw new HttpError(409, 'Ce numéro est déjà enregistré comme ' + (other.slot === 'primary' ? 'numéro principal' : 'numéro secondaire'), 'destination_duplicate');
  if (slot === 'secondary' && !mine.some((d) => d.slot === 'primary')) throw new HttpError(400, 'Enregistre d’abord ton numéro principal', 'primary_required');
  // Nom du titulaire : celui fourni, sinon le nom légal du dossier KYC, sinon le nom du compte.
  const fallback = (await q(`SELECT COALESCE((SELECT legal_name FROM creator_kyc WHERE user_id = $1 AND status IN ('pending','approved') ORDER BY submitted_at DESC LIMIT 1), full_name) AS n FROM users WHERE id = $1`, [req.user!.id])).rows[0]?.n;
  const d = await upsertDestination(req.user!.id, slot, { method: b.method, phone, accountName: b.accountName ?? fallback ?? 'Titulaire' });
  res.json({ destination: destinationPublic(d) });
}));

accountRouter.delete('/me/payout-destinations/secondary', ah(async (req, res) => {
  const r = await withTx(req.user!.id, (c) => c.query(`UPDATE payout_destinations SET deleted_at = now() WHERE user_id = $1 AND slot = 'secondary' AND deleted_at IS NULL RETURNING id`, [req.user!.id]));
  if (!r.rowCount) throw new HttpError(404, 'Aucun numéro secondaire', 'not_found');
  res.json({ ok: true });
}));

/** Envoie un code par SMS AU NUMÉRO DE RETRAIT lui-même : il prouve que l'organisateur reçoit bien les messages de ce numéro. */
accountRouter.post('/me/payout-destinations/:slot/challenge', ah(async (req, res) => {
  const slot = z.enum(['primary', 'secondary']).parse(req.params.slot) as Slot;
  const d = (await activeDestinations(req.user!.id)).find((x) => x.slot === slot);
  if (!d) throw new HttpError(404, 'Numéro de retrait introuvable', 'not_found');
  if (d.verified_at) throw new HttpError(409, 'Ce numéro est déjà vérifié', 'already_verified');
  const challenge = jwt.sign({ sub: req.user!.id, purpose: 'payout_destination', destinationId: d.id, phone: d.payout_phone, method: d.method },
    config.JWT_SECRET, { algorithm: 'HS256', expiresIn: '10m' });
  const code = await withTx(null, (c) => issueOtp(c, 'payout_destination', 'sms', d.payout_phone, req.ip));
  await sms.send(d.payout_phone, `VOTALLY : code de vérification de ton numéro de retrait : ${code}. Valable 10 min. Ne le communique à personne.`);
  res.json({ message: 'Code envoyé par SMS au numéro de retrait', challenge, phoneMasked: maskPayoutPhone(d.payout_phone), retryAfter: OTP_RESEND_SECONDS, ...(isProd ? {} : { devCode: code }) });
}));

accountRouter.post('/me/payout-destinations/:slot/verify', ah(async (req, res) => {
  const slot = z.enum(['primary', 'secondary']).parse(req.params.slot) as Slot;
  const b = z.object({ challenge: z.string(), code: z.string().regex(/^\d{6}$/) }).strict().parse(req.body);
  let p: jwt.JwtPayload;
  try { p = jwt.verify(b.challenge, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload; }
  catch { throw new HttpError(400, 'Code expiré. Demande un nouveau code.', 'destination_challenge_expired'); }
  if (p.purpose !== 'payout_destination' || p.sub !== req.user!.id || typeof p.phone !== 'string' || typeof p.destinationId !== 'string')
    throw new HttpError(400, 'Demande de vérification invalide', 'destination_challenge_invalid');
  const d = (await activeDestinations(req.user!.id)).find((x) => x.slot === slot);
  if (!d || d.id !== p.destinationId || d.payout_phone !== p.phone || d.method !== p.method)
    throw new HttpError(409, 'Le numéro a changé depuis l’envoi du code. Demande un nouveau code.', 'destination_changed');
  if (!(await consumeOtp('payout_destination', p.phone, b.code))) throw new HttpError(400, 'Code invalide ou expiré', 'invalid_code');
  // Condition sur le numéro : si une modification a eu lieu entre-temps, rien n'est marqué vérifié.
  const r = await withTx(req.user!.id, (c) => c.query(
    `UPDATE payout_destinations SET verified_at = now() WHERE id = $1 AND payout_phone = $2 AND method = $3 AND deleted_at IS NULL RETURNING *`, [d.id, p.phone, p.method]));
  if (!r.rowCount) throw new HttpError(409, 'Le numéro a changé depuis l’envoi du code. Demande un nouveau code.', 'destination_changed');
  res.json({ destination: destinationPublic(r.rows[0]) });
}));

// ---------- Solde et retraits ----------
async function approvedKyc(userId: string) {
  const k = (await q(`SELECT * FROM creator_kyc WHERE user_id = $1 AND status = 'approved' ORDER BY reviewed_at DESC LIMIT 1`, [userId])).rows[0];
  if (!k) throw new HttpError(403, 'Vérification d\'identité requise avant un retrait', 'kyc_required');
  return k;
}

/** Numéro de retrait à utiliser : celui demandé, sinon le principal, sinon le secondaire. Il doit être vérifié. */
async function payoutDestination(userId: string, destinationId?: string) {
  const all = await activeDestinations(userId);
  const d = destinationId ? all.find((x) => x.id === destinationId) : (all.find((x) => x.slot === 'primary' && x.verified_at) ?? all.find((x) => x.verified_at));
  if (!d) throw new HttpError(400, destinationId ? 'Numéro de retrait introuvable' : 'Enregistre et vérifie un numéro de retrait avant de retirer', 'destination_required');
  if (!d.verified_at) throw new HttpError(400, 'Ce numéro de retrait doit d’abord être vérifié par code', 'destination_unverified');
  return d;
}

accountRouter.get('/me/balance', ah(async (req, res) => {
  const uid = req.user!.id;
  const r = (await q(
    `SELECT
       COALESCE((SELECT sum(CASE e.direction WHEN 'credit' THEN e.amount_xaf ELSE -e.amount_xaf END)
                   FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id WHERE a.owner_user_id = $1 AND a.kind = 'liability'), 0) AS total_xaf,
       creator_withdrawable_xaf($1) AS withdrawable_xaf,
       COALESCE((SELECT sum(amount_xaf) FROM payouts WHERE user_id = $1 AND status IN ('requested','processing')), 0) AS in_flight_xaf,
       COALESCE(setting_int('min_payout_xaf'), 5000) AS min_payout_xaf, 0 AS delay_hours,
       (SELECT kyc_status FROM users WHERE id = $1) AS kyc_status`, [uid])).rows[0];
  res.json({ balance: toCamel({ ...r, locked_xaf: Math.max(0, r.total_xaf - r.withdrawable_xaf - r.in_flight_xaf) }) });
}));

accountRouter.get('/payouts', ah(async (req, res) => {
  const r = await q(`SELECT id, amount_xaf, fee_xaf, net_xaf, provider_net_xaf, provider_status, method, destination_phone_masked, status, failure_reason, requested_at, completed_at
                       FROM payouts WHERE user_id = $1 ORDER BY requested_at DESC LIMIT 50`, [req.user!.id]);
  res.json({ payouts: r.rows.map((x) => toCamel(x)) });
}));

const amountSchema = z.coerce.number().int().min(1).max(100_000_000);
accountRouter.get('/payouts/quote', ah(async (req, res) => {
  const amountXaf = amountSchema.parse(req.query.amountXaf);
  const feeXaf = defaultPayoutProvider().estimatePayoutFee(amountXaf);
  res.json({ amountXaf, feeXaf, netXaf: amountXaf - feeXaf });
}));

// Code de confirmation lié à un retrait précis (montant, frais, destination et méthode).
accountRouter.post('/payouts/otp', ah(async (req, res) => {
  const b = z.object({ amountXaf: z.number().int().min(1).max(100_000_000), channel: z.enum(['email', 'sms']), destinationId: z.string().uuid().optional() }).strict().parse(req.body);
  const k = await approvedKyc(req.user!.id);
  const dest = await payoutDestination(req.user!.id, b.destinationId);
  const u = (await q('SELECT email, phone, email_verified_at, phone_verified_at FROM users WHERE id = $1', [req.user!.id])).rows[0];
  const target = b.channel === 'email' ? u?.email : u?.phone;
  const verified = b.channel === 'email' ? u?.email_verified_at : u?.phone_verified_at;
  if (!target || !verified) throw new HttpError(400, 'Ce canal doit être ajouté et vérifié dans les paramètres du compte', 'channel_not_verified');
  const fee = defaultPayoutProvider().estimatePayoutFee(b.amountXaf);
  if (b.amountXaf - fee <= 0) throw new HttpError(400, 'Montant trop faible', 'amount_too_low');
  const challenge = jwt.sign({ sub: req.user!.id, purpose: 'payout', kycId: k.id, amountXaf: b.amountXaf, feeXaf: fee,
    method: dest.method, destinationId: dest.id, destination: dest.payout_phone, channel: b.channel, target }, config.JWT_SECRET, { algorithm: 'HS256', expiresIn: '10m' });
  const code = await withTx(null, (c) => issueOtp(c, 'payout', b.channel, target, req.ip));
  const message = `VOTALLY : code de confirmation du retrait de ${b.amountXaf} FCFA vers ${maskPayoutPhone(dest.payout_phone)} : ${code}. Valable 10 min. Ne le communiquez à personne.`;
  if (b.channel === 'email') await email.send({ to: target, subject: 'VOTALLY — Confirmation de retrait', text: message });
  else await sms.send(target, message);
  res.json({ message: 'Code envoyé', challenge, retryAfter: OTP_RESEND_SECONDS, ...(isProd ? {} : { devCode: code }) });
}));

accountRouter.post('/payouts', ah(async (req, res) => {
  const b = z.object({ amountXaf: z.number().int().min(1), code: z.string().regex(/^\d{6}$/), challenge: z.string() }).strict().parse(req.body);
  let p: jwt.JwtPayload;
  try { p = jwt.verify(b.challenge, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload; }
  catch { throw new HttpError(400, 'Demande de retrait expirée. Recommence.', 'payout_challenge_expired'); }
  if (p.purpose !== 'payout' || p.sub !== req.user!.id || p.amountXaf !== b.amountXaf || typeof p.target !== 'string' ||
      !['email', 'sms'].includes(String(p.channel)) || typeof p.kycId !== 'string' || typeof p.destination !== 'string' || typeof p.destinationId !== 'string')
    throw new HttpError(400, 'Les détails du retrait ne correspondent plus à la confirmation', 'payout_challenge_invalid');
  const k = await approvedKyc(req.user!.id);
  const dest = await payoutDestination(req.user!.id, p.destinationId).catch(() => null);
  if (k.id !== p.kycId || !dest || dest.payout_phone !== p.destination || dest.method !== p.method)
    throw new HttpError(409, 'Les coordonnées de retrait ont changé. Demande un nouveau code.', 'payout_details_changed');
  const channel = p.channel as 'email' | 'sms';
  const u = (await q('SELECT email, phone, email_verified_at, phone_verified_at FROM users WHERE id = $1', [req.user!.id])).rows[0];
  const currentTarget = channel === 'email' ? u.email : u.phone;
  const currentVerified = channel === 'email' ? u.email_verified_at : u.phone_verified_at;
  if (currentTarget !== p.target || !currentVerified) throw new HttpError(409, 'Le canal de confirmation a changé. Demande un nouveau code.', 'payout_channel_changed');
  const provider = defaultPayoutProvider();
  const fee = provider.estimatePayoutFee(b.amountXaf);
  if (fee !== p.feeXaf || b.amountXaf - fee <= 0) throw new HttpError(409, 'Les frais du retrait ont changé. Demande un nouveau code.', 'payout_quote_changed');
  if (!(await consumeOtp('payout', p.target, b.code))) throw new HttpError(400, 'Code invalide ou expiré', 'invalid_code');
  const po = await withTx(req.user!.id, async (c) => (await c.query(
    `INSERT INTO payouts (user_id, kyc_id, amount_xaf, fee_xaf, net_xaf, method, destination_phone_masked, twofa_verified_at, destination_id, payout_phone, payout_account_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7, now(), $8, $9, $10) RETURNING id`,
    [req.user!.id, k.id, b.amountXaf, fee, b.amountXaf - fee, dest.method, maskPayoutPhone(dest.payout_phone), dest.id, dest.payout_phone, dest.account_name])).rows[0]);
  const status = await dispatchPayout(po.id);
  const after = (await q(`SELECT failure_reason, provider_fee_xaf, provider_net_xaf FROM payouts WHERE id = $1`, [po.id])).rows[0];
  res.status(201).json({ payout: { id: po.id, status, amountXaf: b.amountXaf,
    // Montants réellement appliqués par l'agrégateur s'il les a communiqués (arrondi possible d'1 FCFA), sinon ceux annoncés.
    feeXaf: after?.provider_fee_xaf ?? fee, netXaf: after?.provider_net_xaf ?? b.amountXaf - fee,
    failureReason: status === 'failed' ? after?.failure_reason ?? null : null } });
}));
