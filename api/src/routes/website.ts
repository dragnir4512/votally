import { randomBytes } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import { Router } from 'express';
import { z } from 'zod';
import { ah, HttpError, toCamel, uuidParam } from '../http.js';
import { q, withTx } from '../db.js';
import { requireAuth } from '../security.js';
import { processImage } from '../images.js';
import { bodyBuffer, checkQuota, rawFile, storeFile } from './media.js';
import { needRole } from './contests.js';
import { publicContestPayload } from './public.js';
import { documentSchema, FONTS, isAllowedVideoUrl, LAYOUTS, referencedKeys, SECTION_KINDS } from '../website/schema.js';
import { draftDocument, ensureWebsite, listMedia, listThemes, publicSitePayload, publishDraft, saveDraft, unpublish } from '../website/service.js';

// Phase 3 — Éditeur de mini-site (espace organisateur). Brouillon : propriétaire et gestionnaires ; publication : propriétaire.
export const websiteRouter = Router();
websiteRouter.use(requireAuth);

const EDIT = ['owner', 'manager'] as const;

async function contestRow(id: string) {
  const c = (await q('SELECT * FROM contests WHERE id = $1', [id])).rows[0];
  if (!c) throw new HttpError(404, 'Concours introuvable', 'not_found');
  return c;
}

// Tout ce dont l'éditeur a besoin : brouillon, catalogue des thèmes, données réelles de l'événement pour l'aperçu.
websiteRouter.get('/:id/website', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  const role = await needRole(req, id, ['owner', 'manager', 'viewer']);
  await ensureWebsite(id);
  const c = await contestRow(id);
  const [website, themes, data, extra] = await Promise.all([draftDocument(id), listThemes(), publicContestPayload(c), publicSitePayload(id, 'draft')]);
  res.json({ website, themes, catalog: { kinds: SECTION_KINDS, layouts: LAYOUTS, fonts: FONTS }, data: { ...data, media: extra.media, ticketTypes: extra.ticketTypes, ticketingEnabled: extra.ticketingEnabled }, myRole: role });
}));

websiteRouter.put('/:id/website', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, [...EDIT]);
  const doc = documentSchema.parse(req.body);
  const keys = referencedKeys(doc);
  if (keys.length) {
    const found = await q(`SELECT key FROM uploads WHERE key = ANY($1) AND visibility = 'public'`, [keys]);
    if (found.rows.length !== keys.length) throw new HttpError(422, 'Une image utilisée par le site est introuvable', 'unknown_image');
  }
  await ensureWebsite(id);
  const version = await withTx(req.user!.id, (cx) => saveDraft(cx, id, doc));
  res.json({ version });
}));

websiteRouter.post('/:id/website/publish', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  await ensureWebsite(id);
  const out = await withTx(req.user!.id, (cx) => publishDraft(cx, id, req.user!.id));
  res.json(out);
}));

// Revenir à la page historique (le brouillon est conservé)
websiteRouter.post('/:id/website/unpublish', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  await withTx(req.user!.id, (cx) => unpublish(cx, id));
  res.json({ ok: true });
}));

// Images du site (fond, hero, logos de partenaires…) : traitées côté serveur, sans recadrage.
websiteRouter.post('/:id/website/assets', rawFile, ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, [...EDIT]);
  await checkQuota(req.user!.id, ['site_asset', 'event_media'], 300);
  const data = await processImage(bodyBuffer(req), 'asset');
  const key = await storeFile({ userId: req.user!.id, data, ext: 'webp', contentType: 'image/webp', purpose: 'site_asset', visibility: 'public' });
  res.status(201).json({ key });
}));

// ---------- Médias : galerie photos et vidéos (liens externes) ----------
websiteRouter.get('/:id/media', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner', 'manager', 'viewer']);
  res.json({ media: await listMedia(id) });
}));

const nextOrder = async (id: string) => (await q('SELECT COALESCE(max(sort_order), 0) + 1 AS n FROM event_media WHERE contest_id = $1', [id])).rows[0].n;

websiteRouter.post('/:id/media/photos', rawFile, ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, [...EDIT]);
  await checkQuota(req.user!.id, ['site_asset', 'event_media'], 300);
  const caption = typeof req.query.caption === 'string' ? req.query.caption.slice(0, 300) : null;
  const data = await processImage(bodyBuffer(req), 'gallery');
  const key = await storeFile({ userId: req.user!.id, data, ext: 'webp', contentType: 'image/webp', purpose: 'event_media', visibility: 'public' });
  const r = await q(`INSERT INTO event_media (contest_id, kind, upload_key, caption, sort_order) VALUES ($1,'photo',$2,$3,$4)
                     RETURNING id, kind, upload_key, video_url, caption, participant_id, sort_order`, [id, key, caption, await nextOrder(id)]);
  res.status(201).json({ media: toCamel(r.rows[0]) });
}));

websiteRouter.post('/:id/media/videos', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, [...EDIT]);
  const b = z.object({ url: z.string().max(500), caption: z.string().max(300).nullish() }).parse(req.body);
  if (!isAllowedVideoUrl(b.url)) throw new HttpError(422, 'Lien vidéo non accepté : YouTube, Vimeo, Facebook, TikTok ou Instagram (https) uniquement', 'bad_video_url');
  const r = await q(`INSERT INTO event_media (contest_id, kind, video_url, caption, sort_order) VALUES ($1,'video',$2,$3,$4)
                     RETURNING id, kind, upload_key, video_url, caption, participant_id, sort_order`, [id, b.url, b.caption ?? null, await nextOrder(id)]);
  res.status(201).json({ media: toCamel(r.rows[0]) });
}));

websiteRouter.patch('/:id/media/:mid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const mid = uuidParam(req, 'mid');
  await needRole(req, id, [...EDIT]);
  const b = z.object({ caption: z.string().max(300).nullish(), sortOrder: z.number().int().min(0).max(100000).optional() }).strict().parse(req.body);
  const r = await q(`UPDATE event_media SET caption = CASE WHEN $3 THEN $4 ELSE caption END, sort_order = COALESCE($5, sort_order)
                      WHERE id = $2 AND contest_id = $1 AND is_active RETURNING id, kind, upload_key, video_url, caption, participant_id, sort_order`,
    [id, mid, 'caption' in b, b.caption ?? null, b.sortOrder ?? null]);
  if (!r.rows[0]) throw new HttpError(404, 'Média introuvable', 'not_found');
  res.json({ media: toCamel(r.rows[0]) });
}));

websiteRouter.delete('/:id/media/:mid', ah(async (req, res) => {
  const id = uuidParam(req, 'id'); const mid = uuidParam(req, 'mid');
  await needRole(req, id, [...EDIT]);
  await q('DELETE FROM event_media WHERE id = $2 AND contest_id = $1', [id, mid]);
  res.status(204).end();
}));

// ---------- Domaine personnalisé ----------
// 1) l'organisateur déclare son domaine ; 2) il ajoute un enregistrement TXT _votally.<domaine> = jeton, et un CNAME vers VOTALLY ;
// 3) « Vérifier » lit le TXT. Le domaine ne sert le site qu'après vérification.
const domainSchema = z.object({ domain: z.string().trim().toLowerCase().max(253)
  .regex(/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/, 'Nom de domaine invalide (ex. monevenement.cm)')
  .refine((d) => !d.endsWith('votally.com'), 'Utilise ton propre domaine').nullable() });

websiteRouter.put('/:id/website/domain', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  const { domain } = domainSchema.parse(req.body);
  await ensureWebsite(id);
  const token = domain ? randomBytes(16).toString('hex') : null;
  await q(`UPDATE event_websites SET custom_domain = $2, domain_token = $3, domain_verified_at = NULL WHERE contest_id = $1`, [id, domain, token]);
  res.json({ customDomain: domain, domainToken: token, txtRecord: domain ? { name: `_votally.${domain}`, value: token } : null });
}));

websiteRouter.post('/:id/website/domain/verify', ah(async (req, res) => {
  const id = uuidParam(req, 'id');
  await needRole(req, id, ['owner']);
  const w = (await q('SELECT custom_domain, domain_token FROM event_websites WHERE contest_id = $1', [id])).rows[0];
  if (!w?.custom_domain) throw new HttpError(422, 'Aucun domaine déclaré', 'no_domain');
  let records: string[] = [];
  try { records = (await resolveTxt(`_votally.${w.custom_domain}`)).map((parts) => parts.join('')); } catch { records = []; }
  if (!records.includes(w.domain_token)) throw new HttpError(422, 'Enregistrement TXT introuvable pour le moment (la propagation DNS peut prendre quelques heures)', 'domain_not_verified');
  await q('UPDATE event_websites SET domain_verified_at = now() WHERE contest_id = $1', [id]);
  res.json({ verified: true });
}));
