import { q, pool, withTx, type Db } from '../db.js';
import { HttpError, toCamel } from '../http.js';
import { deepMerge, LAYOUTS, type SectionInput, type SectionKind, type WebsiteDocument, type WebsiteSettings } from './schema.js';

type Queryable = Pick<Db, 'query'> | typeof pool;
export type Stage = 'draft' | 'published';

export interface ThemeRow { code: string; label: Record<string, string>; description: Record<string, string>; defaults: { design?: Record<string, unknown>; layouts?: Record<string, string> }; sortOrder: number }

let themeCache: { at: number; rows: ThemeRow[] } | null = null;
export async function listThemes(): Promise<ThemeRow[]> {
  if (themeCache && Date.now() - themeCache.at < 60_000) return themeCache.rows;
  const r = await q('SELECT code, label, description, defaults, sort_order FROM website_themes WHERE is_active ORDER BY sort_order, code');
  themeCache = { at: Date.now(), rows: r.rows.map((x) => toCamel<ThemeRow>(x)) };
  return themeCache.rows;
}

async function themeOrThrow(code: string): Promise<ThemeRow> {
  const t = (await listThemes()).find((x) => x.code === code);
  if (!t) throw new HttpError(422, 'Thème inconnu', 'unknown_theme');
  return t;
}

const short = () => Math.random().toString(36).slice(2, 8);
const sec = (kind: SectionKind, content: SectionInput['content'] = {}, key = `${kind}-${short()}`): SectionInput =>
  ({ key, kind, isVisible: true, layout: 'default', content });

/** Thème proposé par défaut selon la catégorie et l'ancien gabarit du concours. */
function suggestedTheme(c: any): string {
  const legacy = c.theme?.template;
  if (legacy === 'spotlight' || legacy === 'minimal') return legacy;
  const cat = String(c.category ?? '').toLowerCase();
  if (/sport|foot|basket|match|tournoi/.test(cat)) return 'sport';
  if (/élection|election|association|institution/.test(cat)) return 'institutional';
  if (/musique|music|concert|festival|soirée|soiree/.test(cat)) return 'spotlight';
  if (/art|danse|mode|fashion|photo/.test(cat)) return 'artistic';
  if (/miss|beauté|beaute|gala|award/.test(cat)) return 'premium';
  return 'editorial';
}

/**
 * Premier brouillon : construit à partir des données déjà saisies (aucune double saisie). Les contenus des sections
 * restent vides : le site affiche alors automatiquement les données de l'événement (nom, description, logo, candidats…).
 */
async function defaultDocument(c: any, db: Queryable): Promise<{ themeCode: string; settings: WebsiteSettings; sections: SectionInput[] }> {
  const [cats, tickets, media] = await Promise.all([
    db.query('SELECT count(*)::int AS n FROM event_categories WHERE contest_id = $1 AND is_active', [c.id]),
    db.query(`SELECT count(*)::int AS n FROM ticket_types t JOIN contests c ON c.id = t.contest_id
               WHERE t.contest_id = $1 AND (t.is_active OR c.ticketing_enabled)`, [c.id]),
    db.query(`SELECT count(*) FILTER (WHERE kind = 'photo')::int AS photos, count(*) FILTER (WHERE kind = 'video')::int AS videos
                FROM event_media WHERE contest_id = $1 AND is_active`, [c.id]),
  ]);
  const site = c.site_content ?? {};
  const sections: SectionInput[] = [sec('header', {}, 'en-tete'), sec('hero', {}, 'accueil')];
  // Billetterie seule : ni participants, ni classement ; la billetterie est la section principale.
  const ticketingOnly = c.event_mode === 'ticketing_only';
  if (!ticketingOnly && c.starts_at && new Date(c.starts_at).getTime() > Date.now()) sections.push(sec('countdown', {}, 'compte-a-rebours'));
  if (ticketingOnly) sections.push(sec('tickets', {}, 'billetterie'));
  if (!ticketingOnly) {
    if (cats.rows[0].n > 0) sections.push(sec('categories', {}, 'categories'));
    sections.push(sec('participants', {}, 'participants'));
    if (c.results_display === 'realtime') sections.push(sec('ranking', {}, 'classement'));
    if (tickets.rows[0].n > 0) sections.push(sec('tickets', {}, 'billetterie'));
  }
  if (media.rows[0].photos > 0) sections.push(sec('gallery', {}, 'galerie'));
  if (media.rows[0].videos > 0) sections.push(sec('videos', {}, 'videos'));
  // Refonte (capture 15) : la présentation vient après l'essentiel (participants, classement, billets, médias).
  sections.push(sec('about', {}, 'presentation'));
  sections.push(sec('cta', {}, 'partager'));
  if (site.contactEmail || site.contactPhone || site.instagramUrl || site.facebookUrl || site.websiteUrl) sections.push(sec('contact', {}, 'contact'));
  sections.push(sec('footer', {}, 'pied-de-page'));
  const primary = typeof c.theme?.primaryColor === 'string' && /^#[0-9a-f]{6}$/i.test(c.theme.primaryColor) ? c.theme.primaryColor : null;
  return { themeCode: suggestedTheme(c), settings: { design: primary ? { colors: { primary } } : {}, identity: {}, seo: {}, nav: ticketingOnly ? { ctaTarget: 'tickets' } : {} }, sections };
}

/** Crée le site (et son premier brouillon) à la première ouverture de l'éditeur. Idempotent. */
export async function ensureWebsite(contestId: string, db?: Queryable): Promise<void> {
  // Création atomique (ligne + sections) : deux lectures simultanées du premier brouillon ne doivent jamais voir
  // un site à moitié créé (sinon un enregistrement pourrait ne garder que les sections déjà insérées).
  if (!db) return withTx(null, (c) => ensureWebsite(contestId, c));
  const existing = await db.query('SELECT 1 FROM event_websites WHERE contest_id = $1', [contestId]);
  if (existing.rows[0]) return;
  const c = (await db.query('SELECT * FROM contests WHERE id = $1', [contestId])).rows[0];
  if (!c) throw new HttpError(404, 'Concours introuvable', 'not_found');
  const doc = await defaultDocument(c, db);
  const ins = await db.query(`INSERT INTO event_websites (contest_id, theme_code, settings) VALUES ($1,$2,$3)
                                ON CONFLICT (contest_id) DO NOTHING RETURNING contest_id`, [contestId, doc.themeCode, JSON.stringify(doc.settings)]);
  if (!ins.rows[0]) return;   // créé en parallèle par une autre requête
  await insertSections(db, contestId, 'draft', doc.sections);
}

async function insertSections(db: Queryable, contestId: string, stage: Stage, sections: SectionInput[]) {
  for (const [i, s] of sections.entries()) {
    await db.query(`INSERT INTO website_sections (contest_id, stage, key, kind, position, is_visible, layout, content)
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [contestId, stage, s.key, s.kind, i, s.isVisible, s.layout, JSON.stringify(s.content ?? {})]);
  }
}

/**
 * Phase 8 : la billetterie vient d'être ouverte sur un mini-site déjà créé sans section « Billets »
 * (site personnalisé AVANT la création des offres). Sans cette section, le bouton « Acheter un billet »
 * ne menait nulle part et aucun achat n'était possible depuis le site publié.
 * On ajoute une section « Billets » — avant le bloc « Partager » ou le pied de page — dans le brouillon
 * et dans la version publiée, UNIQUEMENT si l'organisateur n'en a aucune (même masquée) : un choix
 * explicite de masquer la billetterie sur son site est respecté. Le brouillon change de version pour
 * qu'un éditeur ouvert dans un autre onglet ne l'écrase pas sans le savoir.
 */
export async function ensureTicketsSection(db: Queryable, contestId: string): Promise<Stage[]> {
  const w = (await db.query('SELECT published_version FROM event_websites WHERE contest_id = $1 FOR UPDATE', [contestId])).rows[0];
  if (!w) return [];                       // pas encore de mini-site : le premier brouillon inclura la billetterie
  const added: Stage[] = [];
  for (const stage of ['draft', 'published'] as Stage[]) {
    if (stage === 'published' && w.published_version == null) continue;
    const rows = (await db.query('SELECT key, kind, position FROM website_sections WHERE contest_id = $1 AND stage = $2 ORDER BY position', [contestId, stage])).rows;
    if (!rows.length || rows.some((r) => r.kind === 'tickets')) continue;
    const before = rows.find((r) => r.kind === 'cta') ?? rows.find((r) => r.kind === 'contact') ?? rows.find((r) => r.kind === 'footer');
    const position = before ? before.position : rows.at(-1).position + 1;
    if (position > 999) continue;
    const keys = new Set(rows.map((r) => r.key));
    let key = 'billetterie';
    for (let i = 2; keys.has(key); i++) key = `billetterie-${i}`;
    await db.query('UPDATE website_sections SET position = position + 1 WHERE contest_id = $1 AND stage = $2 AND position >= $3', [contestId, stage, position]);
    await db.query(`INSERT INTO website_sections (contest_id, stage, key, kind, position, is_visible, layout, content)
                    VALUES ($1,$2,$3,'tickets',$4,true,'default','{}')`, [contestId, stage, key, position]);
    if (stage === 'draft') await db.query('UPDATE event_websites SET draft_version = draft_version + 1 WHERE contest_id = $1', [contestId]);
    added.push(stage);
  }
  return added;
}

export async function loadSections(contestId: string, stage: Stage, db: Queryable = pool): Promise<SectionInput[]> {
  const r = await db.query(`SELECT key, kind, is_visible, layout, content FROM website_sections
                             WHERE contest_id = $1 AND stage = $2 ORDER BY position`, [contestId, stage]);
  return r.rows.map((x) => ({ key: x.key, kind: x.kind, isVisible: x.is_visible, layout: x.layout, content: x.content }));
}

/** Document brouillon tel que l'éditeur le manipule. */
export async function draftDocument(contestId: string) {
  const w = (await q('SELECT * FROM event_websites WHERE contest_id = $1', [contestId])).rows[0];
  if (!w) throw new HttpError(404, 'Site introuvable', 'not_found');
  return {
    version: w.draft_version as number, themeCode: w.theme_code as string, settings: withoutSharedIdentity(w.settings as WebsiteSettings),
    sections: await loadSections(contestId, 'draft'),
    publishedVersion: w.published_version as number | null, publishedAt: w.published_at as string | null,
    customDomain: w.custom_domain as string | null, domainToken: w.domain_token as string | null, domainVerifiedAt: w.domain_verified_at as string | null,
    hasUnpublishedChanges: w.published_version === null || w.published_version !== w.draft_version,
  };
}

/**
 * Refonte (capture 20) : le nom, le logo et la bannière n'ont qu'une source, l'événement (contests.name,
 * contests.theme.logoKey, contests.banner_key). L'éditeur les modifie par les routes de l'événement ; le brouillon
 * du site ne les stocke plus (une ancienne valeur envoyée par un éditeur resté ouvert est ignorée, jamais recopiée).
 */
export function withoutSharedIdentity<T extends { identity?: Record<string, unknown> }>(settings: T): T {
  if (!settings.identity) return settings;
  const { siteName: _n, logoKey: _l, bannerKey: _b, ...rest } = settings.identity;
  return { ...settings, identity: rest };
}

export async function saveDraft(db: Db, contestId: string, doc: WebsiteDocument): Promise<number> {
  await themeOrThrow(doc.themeCode);
  const upd = await db.query(`UPDATE event_websites SET theme_code = $3, settings = $4, draft_version = draft_version + 1
                               WHERE contest_id = $1 AND draft_version = $2 RETURNING draft_version`,
    [contestId, doc.version, doc.themeCode, JSON.stringify(withoutSharedIdentity(doc.settings))]);
  if (!upd.rows[0]) throw new HttpError(409, 'Le site a été modifié ailleurs entre-temps. Recharge l’éditeur pour récupérer la dernière version.', 'version_conflict');
  await db.query(`DELETE FROM website_sections WHERE contest_id = $1 AND stage = 'draft'`, [contestId]);
  await insertSections(db, contestId, 'draft', doc.sections);
  return upd.rows[0].draft_version;
}

export async function publishDraft(db: Db, contestId: string, userId: string) {
  const w = (await db.query('SELECT * FROM event_websites WHERE contest_id = $1 FOR UPDATE', [contestId])).rows[0];
  if (!w) throw new HttpError(404, 'Site introuvable', 'not_found');
  const sections = await loadSections(contestId, 'draft', db);
  if (!sections.some((s) => s.isVisible && s.kind !== 'header' && s.kind !== 'footer')) {
    throw new HttpError(422, 'Le site doit contenir au moins une section visible avant publication', 'empty_site');
  }
  await db.query(`DELETE FROM website_sections WHERE contest_id = $1 AND stage = 'published'`, [contestId]);
  await insertSections(db, contestId, 'published', sections);
  const r = await db.query(`UPDATE event_websites SET published_theme_code = theme_code, published_settings = settings,
                              published_version = draft_version, published_at = now(), published_by = $2
                             WHERE contest_id = $1 RETURNING published_version, published_at`, [contestId, userId]);
  // Couleur principale : celle du mini-site publié devient celle de l'événement (page standard, billets, confirmations,
  // carte dans « Découvrir »). Une seule couleur publique à la fois ; l'éditeur est le seul endroit où la modifier.
  await db.query(`UPDATE contests c SET theme = jsonb_set(c.theme, '{primaryColor}', to_jsonb(x.color), true)
                    FROM (SELECT COALESCE(w.settings #>> '{design,colors,primary}', t.defaults #>> '{design,colors,primary}') AS color
                            FROM event_websites w JOIN website_themes t ON t.code = w.theme_code WHERE w.contest_id = $1) x
                   WHERE c.id = $1 AND x.color ~* '^#[0-9a-f]{6}$' AND c.theme->>'primaryColor' IS DISTINCT FROM x.color`, [contestId]);
  return toCamel(r.rows[0]);
}

export async function unpublish(db: Db, contestId: string) {
  await db.query(`DELETE FROM website_sections WHERE contest_id = $1 AND stage = 'published'`, [contestId]);
  await db.query(`UPDATE event_websites SET published_theme_code = NULL, published_settings = NULL, published_version = NULL,
                    published_at = NULL, published_by = NULL WHERE contest_id = $1`, [contestId]);
}

/** Design final = valeurs du thème + réglages de l'organisateur ; dispositions 'default' remplacées par celles du thème. */
export function resolveSite(theme: ThemeRow, settings: WebsiteSettings, sections: SectionInput[], onlyVisible: boolean) {
  const layouts = theme.defaults.layouts ?? {};
  return {
    themeCode: theme.code,
    design: deepMerge(theme.defaults.design ?? {}, settings.design ?? {}),
    identity: settings.identity ?? {}, seo: settings.seo ?? {}, nav: settings.nav ?? {},
    sections: sections.filter((s) => !onlyVisible || s.isVisible).map((s) => ({
      ...s, layout: s.layout === 'default' ? (layouts[s.kind] ?? LAYOUTS[s.kind][0]) : s.layout,
    })),
  };
}

export async function listMedia(contestId: string, db: Queryable = pool) {
  const r = await db.query(`SELECT id, kind, upload_key, video_url, caption, participant_id, sort_order FROM event_media
                             WHERE contest_id = $1 AND is_active ORDER BY sort_order, created_at`, [contestId]);
  return r.rows.map((x) => toCamel(x));
}

/**
 * Offres publiques affichées par le mini-site. Billetterie désactivée : aucune offre, donc aucune section
 * ni bouton d'achat côté public (4.1). Les offres « sur code » ne sont jamais listées ici.
 */
async function publicTicketing(contestId: string) {
  const r = await q(`SELECT t.id, t.name, t.description, t.price_xaf, t.capacity, t.access_conditions, t.sales_start_at
                       FROM ticket_types t JOIN contests c ON c.id = t.contest_id
                      WHERE t.contest_id = $1 AND c.ticketing_enabled AND t.is_active AND t.visibility = 'public'
                        AND (t.sales_end_at IS NULL OR t.sales_end_at > now())
                      ORDER BY t.sort_order, t.created_at, t.name`, [contestId]);
  const enabled = (await q('SELECT ticketing_enabled FROM contests WHERE id = $1', [contestId])).rows[0]?.ticketing_enabled === true;
  return { ticketingEnabled: enabled, ticketTypes: r.rows.map((x) => toCamel(x)) };
}

/** Ce que le rendu du mini-site reçoit : site résolu (ou null si jamais publié), médias et tarifs de billets. */
export async function publicSitePayload(contestId: string, stage: Stage) {
  const w = (await q('SELECT * FROM event_websites WHERE contest_id = $1', [contestId])).rows[0];
  const [media, { ticketingEnabled, ticketTypes }] = await Promise.all([listMedia(contestId), publicTicketing(contestId)]);
  const themeCode = stage === 'published' ? w?.published_theme_code : w?.theme_code;
  if (!w || !themeCode) return { site: null, media, ticketTypes, ticketingEnabled };
  const theme = await themeOrThrow(themeCode);
  // Nom, logo et bannière : toujours ceux de l'événement (anciens sites publiés compris).
  const settings = withoutSharedIdentity((stage === 'published' ? w.published_settings : w.settings) as WebsiteSettings);
  const sections = await loadSections(contestId, stage);
  return { site: { ...resolveSite(theme, settings, sections, stage === 'published'), version: stage === 'published' ? w.published_version : w.draft_version }, media, ticketTypes, ticketingEnabled };
}
