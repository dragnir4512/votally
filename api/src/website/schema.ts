import { z } from 'zod';

// Phase 3 — Mini-sites : schéma du document (thème + réglages + sections), validé avant chaque enregistrement.
// Le site web (web/lib/site/*) reprend les mêmes listes ; toute valeur inconnue est refusée ici.

export const SECTION_KINDS = [
  'header', 'hero', 'about', 'schedule', 'participants', 'categories', 'gallery', 'videos', 'ranking', 'results',
  'tickets', 'partners', 'faq', 'contact', 'countdown', 'stats', 'cta', 'custom', 'footer',
] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

/** Dispositions possibles par section ('default' = celle du thème). */
export const LAYOUTS: Record<SectionKind, readonly string[]> = {
  header: ['classic', 'centered', 'minimal', 'split'],
  hero: ['split', 'centered', 'fullscreen', 'editorial', 'poster'],
  about: ['text', 'two-columns', 'highlights'],
  schedule: ['timeline', 'list', 'cards'],
  participants: ['grid', 'list', 'carousel', 'magazine', 'cards-large'],
  categories: ['cards', 'list', 'tiles'],
  gallery: ['grid', 'masonry', 'carousel'],
  videos: ['grid', 'featured', 'list'],
  ranking: ['table', 'podium', 'bars'],
  results: ['podium', 'table'],
  tickets: ['cards', 'list'],
  partners: ['logos', 'cards', 'marquee'],
  faq: ['accordion', 'two-columns'],
  contact: ['cards', 'split'],
  countdown: ['banner', 'boxed'],
  stats: ['row', 'cards'],
  cta: ['banner', 'split'],
  custom: ['text', 'image-left', 'image-right', 'image-top'],
  footer: ['simple', 'columns', 'big'],
};

export const FONTS = [
  'system', 'Inter', 'Poppins', 'Montserrat', 'Manrope', 'Outfit', 'Sora', 'Work Sans', 'Nunito', 'IBM Plex Sans', 'Space Grotesk',
  'Barlow', 'Barlow Condensed', 'Oswald', 'Bebas Neue', 'Anton', 'Archivo Black', 'Unbounded', 'Syne',
  'Playfair Display', 'Fraunces', 'DM Serif Display', 'Cormorant Garamond', 'Lora', 'Libre Baskerville', 'Abril Fatface', 'IBM Plex Mono',
] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Couleur hexadécimale attendue (#RRGGBB)');
const uploadKey = z.string().regex(/^[a-f0-9]{32}\.(webp|jpg|png)$/, 'Image invalide');
const text = (max: number) => z.string().max(max).nullish();
/** Liens : http(s), ancre de section (#cle) ou cible interne connue. */
const href = z.string().max(500).refine(
  (v) => /^https?:\/\/[^\s]+$/i.test(v) || /^#[a-z0-9][a-z0-9-]{0,39}$/.test(v) || /^(vote|tickets|ranking|candidates|rules|about)$/.test(v) || /^mailto:[^\s]+$/.test(v) || /^tel:\+?[0-9 ]{4,20}$/.test(v),
  'Lien non autorisé (http, https, mailto, tel ou ancre #section)',
).nullish();

export const designSchema = z.object({
  colors: z.object({ primary: hex, accent: hex, background: hex, surface: hex, text: hex }).partial().strict(),
  fonts: z.object({ heading: z.enum(FONTS), body: z.enum(FONTS) }).partial().strict(),
  textScale: z.enum(['compact', 'normal', 'large', 'xl']),
  headingCase: z.enum(['normal', 'upper']),
  radius: z.enum(['none', 'sm', 'md', 'lg', 'full']),
  borderWidth: z.number().int().min(0).max(4),
  shadow: z.enum(['none', 'soft', 'medium', 'strong', 'hard']),
  spacing: z.enum(['compact', 'normal', 'airy']),
  buttonStyle: z.enum(['solid', 'outline', 'pill', 'sharp', 'gradient']),
  cardStyle: z.enum(['flat', 'bordered', 'elevated', 'glass']),
  iconStyle: z.enum(['none', 'line', 'solid']),
  animation: z.enum(['none', 'subtle', 'lively']),
  effects: z.object({ grain: z.boolean(), glow: z.boolean(), pattern: z.enum(['none', 'dots', 'grid', 'diagonal', 'waves']) }).partial().strict(),
  width: z.enum(['narrow', 'normal', 'wide', 'full']),
  backgroundImageKey: uploadKey.nullish(),
}).partial().strict();

export const settingsSchema = z.object({
  design: designSchema.default({}),
  // Apparence des thèmes quittés : retrouvée telle quelle si l'organisateur revient à l'un d'eux.
  looks: z.record(z.string().regex(/^[a-z][a-z0-9_]{1,30}$/), designSchema).refine((o) => Object.keys(o).length <= 16, 'Trop d’apparences enregistrées').optional(),
  identity: z.object({ siteName: text(80), logoKey: uploadKey.nullish(), bannerKey: uploadKey.nullish() }).partial().strict().default({}),
  seo: z.object({ title: text(70), description: text(170), imageKey: uploadKey.nullish(), noIndex: z.boolean() }).partial().strict().default({}),
  nav: z.object({ sticky: z.boolean(), showLang: z.boolean(), ctaLabel: text(40), ctaTarget: z.enum(['vote', 'tickets', 'ranking', 'none']) }).partial().strict().default({}),
}).strict();

const itemSchema = z.object({
  title: text(160), text: text(2000), imageKey: uploadKey.nullish(), href,
  date: text(60), time: text(60), location: text(160), label: text(80), value: text(40),
}).strict();

export const contentSchema = z.object({
  eyebrow: text(80), title: text(160), subtitle: text(400), body: text(8000),
  align: z.enum(['left', 'center']).optional(),
  background: z.enum(['default', 'surface', 'primary', 'accent', 'dark', 'image']).optional(),
  imageKey: uploadKey.nullish(),
  overlay: z.number().int().min(0).max(90).optional(),
  ctaLabel: text(60), ctaHref: href,
  secondaryLabel: text(60), secondaryHref: href,
  items: z.array(itemSchema).max(60).optional(),
  show: z.record(z.string().regex(/^[a-zA-Z]{1,30}$/), z.boolean()).refine((o) => Object.keys(o).length <= 20).optional(),
  filterKind: z.enum(['all', 'person', 'candidate', 'team', 'group', 'artist', 'project', 'artwork', 'participant', 'list', 'other']).optional(),
  categoryId: z.string().uuid().nullish(),
  limit: z.number().int().min(1).max(200).optional(),
  columns: z.number().int().min(1).max(6).optional(),
  targetDate: z.string().datetime({ offset: true }).nullish(),
}).strict();

export const sectionSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'Identifiant de section invalide'),
  kind: z.enum(SECTION_KINDS),
  isVisible: z.boolean().default(true),
  layout: z.string().default('default'),
  content: contentSchema.default({}),
}).strict().superRefine((s, ctx) => {
  if (s.layout !== 'default' && !LAYOUTS[s.kind].includes(s.layout)) {
    ctx.addIssue({ code: 'custom', path: ['layout'], message: `Disposition « ${s.layout} » inconnue pour la section ${s.kind}` });
  }
});

export const documentSchema = z.object({
  version: z.number().int().min(1),
  themeCode: z.string().regex(/^[a-z][a-z0-9_]{1,30}$/),
  settings: settingsSchema,
  sections: z.array(sectionSchema).max(40),
}).strict().superRefine((d, ctx) => {
  const keys = new Set<string>();
  d.sections.forEach((s, i) => {
    if (keys.has(s.key)) ctx.addIssue({ code: 'custom', path: ['sections', i, 'key'], message: 'Deux sections ont le même identifiant' });
    keys.add(s.key);
  });
  for (const unique of ['header', 'footer'] as const) {
    if (d.sections.filter((s) => s.kind === unique).length > 1) ctx.addIssue({ code: 'custom', path: ['sections'], message: `Une seule section ${unique} est permise` });
  }
});

export type WebsiteDocument = z.infer<typeof documentSchema>;
export type WebsiteSettings = z.infer<typeof settingsSchema>;
export type SectionInput = z.infer<typeof sectionSchema>;

/** Toutes les images référencées par un document (vérifiées en base avant l'enregistrement). */
export function referencedKeys(d: { settings: WebsiteSettings; sections: SectionInput[] }): string[] {
  const keys = new Set<string>();
  const add = (k: unknown) => { if (typeof k === 'string' && k) keys.add(k); };
  add(d.settings.design?.backgroundImageKey); add(d.settings.identity?.logoKey); add(d.settings.identity?.bannerKey); add(d.settings.seo?.imageKey);
  for (const look of Object.values(d.settings.looks ?? {})) add(look.backgroundImageKey);
  for (const s of d.sections) { add(s.content.imageKey); for (const it of s.content.items ?? []) add(it.imageKey); }
  return [...keys];
}

/** Vidéos : liens externes uniquement, vers une liste blanche de plateformes. */
const VIDEO_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'vimeo.com', 'www.vimeo.com', 'player.vimeo.com',
  'facebook.com', 'www.facebook.com', 'fb.watch', 'tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'instagram.com', 'www.instagram.com']);
export function isAllowedVideoUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && VIDEO_HOSTS.has(u.hostname.toLowerCase()) && v.length <= 500;
  } catch { return false; }
}

/** Fusion profonde simple (objets uniquement) : les réglages de l'organisateur l'emportent sur ceux du thème. */
export function deepMerge<T>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    if (v === undefined) continue;
    const b = out[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && b && typeof b === 'object' && !Array.isArray(b) ? deepMerge(b, v) : v;
  }
  return out as T;
}
