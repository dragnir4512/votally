import { z } from 'zod';

/**
 * Identité visuelle des billets : le thème du mini-site (les quatre thèmes proposés, ou l'une des 18 anciennes thématiques), ses couleurs et son
 * logo, puis la personnalisation facultative de l'organisateur (contests.ticket_settings, migration 033).
 * Les tables ci-dessous sont la copie serveur de web/lib/site/themes et web/lib/site/thematiques.ts ; web/test/ticket-look.test.ts vérifie
 * qu'elles restent identiques.
 */

export interface ThematiqueLook {
  id: string; universe: string; code: string; hero: string; mode: 'light' | 'dark';
  primary: string; accent: string;
  light: { background: string; surface: string; text: string };
  dark: { background: string; surface: string; text: string };
  heading: string; body: string; upper: boolean; italic: boolean;
}

/** Thèmes proposés aux organisateurs, communs à tous les types d'événements. */
export const MAIN_THEME_LOOKS: ThematiqueLook[] = [
  {id: 'signature',universe: 'tous',code: 'signature',hero: 'offset',mode: 'light',primary: '#D71920',accent: '#171717',light: {background: '#FFFFFF',surface: '#F6F5F2',text: '#171717'},dark: {background: '#171717',surface: '#222220',text: '#F6F5F2'},heading: 'Playfair Display',body: 'Inter',upper: false,italic: false},
  {id: 'spotlight',universe: 'tous',code: 'cinematic',hero: 'cinema',mode: 'dark',primary: '#E02028',accent: '#A5A5AE',light: {background: '#101013',surface: '#1A1A20',text: '#FFFFFF'},dark: {background: '#101013',surface: '#1A1A20',text: '#FFFFFF'},heading: 'Sora',body: 'Manrope',upper: false,italic: false},
  {id: 'horizon',universe: 'tous',code: 'horizon',hero: 'grid',mode: 'light',primary: '#D71920',accent: '#2463A6',light: {background: '#F8F9FB',surface: '#FFFFFF',text: '#171C25'},dark: {background: '#171C25',surface: '#212835',text: '#F8F9FB'},heading: 'IBM Plex Sans',body: 'IBM Plex Sans',upper: false,italic: false},
  {id: 'glamour',universe: 'tous',code: 'glamour',hero: 'arch',mode: 'dark',primary: '#D9B26F',accent: '#E8C4B0',light: {background: '#FBF6EF',surface: '#FFFFFF',text: '#2A1A1E'},dark: {background: '#1C1013',surface: '#2A1A1F',text: '#F6ECE3'},heading: 'Playfair Display',body: 'Outfit',upper: false,italic: true},
];

/** Anciennes thématiques, gardées pour les sites qui les utilisent. */
export const THEMATIQUE_LOOKS: ThematiqueLook[] = [
  {id: 'beaute-normal',universe: 'beaute',code: 'minimal',hero: 'split',mode: 'light',primary: '#C2185B',accent: '#E07A5F',light: {background: '#FFFFFF',surface: '#FBF1F2',text: '#1E1416'},dark: {background: '#1A1214',surface: '#271B1E',text: '#F8EEF0'},heading: 'Montserrat',body: 'Inter',upper: false,italic: false},
  {id: 'beaute-chic',universe: 'beaute',code: 'editorial',hero: 'masthead',mode: 'light',primary: '#7A1F2B',accent: '#A9835A',light: {background: '#F7F3EC',surface: '#FFFFFF',text: '#1F1A17'},dark: {background: '#17120F',surface: '#221B17',text: '#F2EBE1'},heading: 'Cormorant Garamond',body: 'Manrope',upper: false,italic: true},
  {id: 'beaute-glamour',universe: 'beaute',code: 'premium',hero: 'arch',mode: 'dark',primary: '#D9B26F',accent: '#E8C4B0',light: {background: '#FBF6EF',surface: '#FFFFFF',text: '#2A1A1E'},dark: {background: '#1C1013',surface: '#2A1A1F',text: '#F6ECE3'},heading: 'Playfair Display',body: 'Outfit',upper: false,italic: true},
  {id: 'sport-classique',universe: 'sport',code: 'institutional',hero: 'split',mode: 'light',primary: '#0B5FA5',accent: '#E63946',light: {background: '#F3F6F9',surface: '#FFFFFF',text: '#0F1E2D'},dark: {background: '#0E1722',surface: '#172433',text: '#EAF1F8'},heading: 'Barlow Condensed',body: 'Barlow',upper: true,italic: false},
  {id: 'sport-competition',universe: 'sport',code: 'sport',hero: 'poster',mode: 'dark',primary: '#FF5A1F',accent: '#F5F5F0',light: {background: '#F2F2EE',surface: '#FFFFFF',text: '#111418'},dark: {background: '#0E1420',surface: '#192132',text: '#F2F5F9'},heading: 'Anton',body: 'Barlow',upper: true,italic: false},
  {id: 'sport-elite',universe: 'sport',code: 'premium',hero: 'cover',mode: 'light',primary: '#0F5132',accent: '#B8892B',light: {background: '#F5F3EE',surface: '#FFFFFF',text: '#12171C'},dark: {background: '#0D1411',surface: '#17211C',text: '#EEF2EF'},heading: 'Oswald',body: 'Inter',upper: true,italic: false},
  {id: 'musique-essentiel',universe: 'musique',code: 'minimal',hero: 'split',mode: 'light',primary: '#E4572E',accent: '#17A398',light: {background: '#FAFAF7',surface: '#FFFFFF',text: '#141414'},dark: {background: '#121212',surface: '#1D1D1D',text: '#F3F3F0'},heading: 'Space Grotesk',body: 'Inter',upper: false,italic: false},
  {id: 'musique-festival',universe: 'musique',code: 'dynamic',hero: 'mosaic',mode: 'light',primary: '#F2542D',accent: '#127475',light: {background: '#FFF4E4',surface: '#FFFFFF',text: '#1F1300'},dark: {background: '#1A1208',surface: '#2A1E10',text: '#FFF2DF'},heading: 'Unbounded',body: 'Outfit',upper: true,italic: false},
  {id: 'musique-scene',universe: 'musique',code: 'spotlight',hero: 'stage',mode: 'dark',primary: '#E76F51',accent: '#F1DCB8',light: {background: '#F6F1EA',surface: '#FFFFFF',text: '#151821'},dark: {background: '#0F1524',surface: '#1A2236',text: '#EEF1F7'},heading: 'DM Serif Display',body: 'Manrope',upper: false,italic: true},
  {id: 'academique-academique',universe: 'academique',code: 'institutional',hero: 'seal',mode: 'light',primary: '#1D4E89',accent: '#B5402A',light: {background: '#F7F7F3',surface: '#FFFFFF',text: '#1B2430'},dark: {background: '#0F1722',surface: '#18222F',text: '#EDF1F5'},heading: 'IBM Plex Sans',body: 'IBM Plex Sans',upper: false,italic: false},
  {id: 'academique-excellence',universe: 'academique',code: 'editorial',hero: 'masthead',mode: 'light',primary: '#0E6B50',accent: '#C89B1E',light: {background: '#FFFFFF',surface: '#F1F5F2',text: '#102A23'},dark: {background: '#0D1A16',surface: '#152621',text: '#EAF2EE'},heading: 'Libre Baskerville',body: 'Work Sans',upper: false,italic: true},
  {id: 'academique-prestige',universe: 'academique',code: 'premium',hero: 'cover',mode: 'light',primary: '#6B1E2E',accent: '#1F3A5F',light: {background: '#F3EEE3',surface: '#FFFDF8',text: '#1B1F2A'},dark: {background: '#13161F',surface: '#1E2230',text: '#F1EDE3'},heading: 'Cormorant Garamond',body: 'Lora',upper: false,italic: true},
  {id: 'culture-traditionnel',universe: 'culture',code: 'artistic',hero: 'split',mode: 'light',primary: '#B5451B',accent: '#2F6B3A',light: {background: '#FBF3E4',surface: '#FFFFFF',text: '#2B1A0F'},dark: {background: '#1D140D',surface: '#2A1E14',text: '#F7ECDC'},heading: 'Fraunces',body: 'Nunito',upper: false,italic: false},
  {id: 'culture-contemporain',universe: 'culture',code: 'minimal',hero: 'poster',mode: 'light',primary: '#2D6CDF',accent: '#F25C54',light: {background: '#EEEEE9',surface: '#FFFFFF',text: '#151515'},dark: {background: '#141414',surface: '#1F1F1F',text: '#F0F0EA'},heading: 'Syne',body: 'Work Sans',upper: false,italic: false},
  {id: 'culture-signature',universe: 'culture',code: 'editorial',hero: 'cover',mode: 'dark',primary: '#D96C3B',accent: '#9CC5A1',light: {background: '#F7F1E8',surface: '#FFFFFF',text: '#231C16'},dark: {background: '#1E1B18',surface: '#2A2622',text: '#F2EBDD'},heading: 'DM Serif Display',body: 'Outfit',upper: false,italic: true},
  {id: 'evenement-classique',universe: 'evenement',code: 'minimal',hero: 'split',mode: 'light',primary: '#D71920',accent: '#1F2937',light: {background: '#FFFFFF',surface: '#F5F5F3',text: '#18181B'},dark: {background: '#131316',surface: '#1E1E23',text: '#F4F4F5'},heading: 'Manrope',body: 'Inter',upper: false,italic: false},
  {id: 'evenement-gala',universe: 'evenement',code: 'premium',hero: 'cover',mode: 'dark',primary: '#C9A45C',accent: '#E8D9B0',light: {background: '#FAF7F1',surface: '#FFFFFF',text: '#1D1A16'},dark: {background: '#15120F',surface: '#221D19',text: '#F5EFE6'},heading: 'Cormorant Garamond',body: 'Manrope',upper: false,italic: true},
  {id: 'evenement-energie',universe: 'evenement',code: 'dynamic',hero: 'poster',mode: 'light',primary: '#EA580C',accent: '#0284C7',light: {background: '#F4F6F8',surface: '#FFFFFF',text: '#0F172A'},dark: {background: '#0D1320',surface: '#172033',text: '#F1F5F9'},heading: 'Sora',body: 'Poppins',upper: false,italic: false},
];

export const UNIVERSES = ['beaute', 'sport', 'musique', 'academique', 'culture', 'evenement'] as const;
export type Universe = (typeof UNIVERSES)[number];

/** Même règle que universeOf() côté web : type d'événement, puis catégorie de la plateforme. */
export function universeOf(eventType?: string | null, category?: string | null): Universe {
  switch (eventType) {
    case 'beauty_pageant': return 'beaute';
    case 'sport': return 'sport';
    case 'music': case 'festival': return 'musique';
    case 'student': case 'election': return 'academique';
    case 'association': return 'culture';
    default: break;
  }
  switch (category) {
    case 'beaute': return 'beaute';
    case 'sport': return 'sport';
    case 'musique': return 'musique';
    case 'education': return 'academique';
    case 'culture': case 'talents': case 'communaute': return 'culture';
    default: return eventType === 'talent_show' ? 'culture' : 'evenement';
  }
}

export function thematiqueLookFor(universe: Universe, themeCode: string | null | undefined): ThematiqueLook {
  const main = MAIN_THEME_LOOKS.find((t) => t.code === themeCode);
  if (main) return main;
  const list = THEMATIQUE_LOOKS.filter((t) => t.universe === universe);
  return list.find((t) => t.code === themeCode) ?? list[0]!;
}

// ---------- Réglages enregistrés (contests.ticket_settings) ----------
export const TICKET_LAYOUTS = ['classique', 'affiche', 'editorial'] as const;
export type TicketLayout = (typeof TICKET_LAYOUTS)[number];

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Couleur hexadécimale attendue (#RRGGBB)');
const imageKey = z.string().regex(/^[a-f0-9]{32}\.(webp|jpg|png)$/, 'Image invalide');
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

export const ticketSettingsSchema = z.object({
  event: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue (AAAA-MM-JJ)')
      .refine((d) => { const t = new Date(`${d}T00:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; }, 'Date inexistante')
      .nullish(),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue (HH:MM)').nullish(),
    doorsTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue (HH:MM)').nullish(),
    venue: text(180),
    city: text(80),
    practicalInfo: text(600),
    instructions: text(600),
  }).strict().prefault({}),
  logoKey: imageKey.nullish(),
  design: z.object({
    layout: z.enum(TICKET_LAYOUTS).nullish(),
    primary: hex.nullish(),
    accent: hex.nullish(),
    backgroundImageKey: imageKey.nullish(),
    artImageKey: imageKey.nullish(),
    customText: text(140),
  }).strict().prefault({}),
}).strict();
export type TicketSettings = z.infer<typeof ticketSettingsSchema>;

/** Lit la valeur enregistrée sans jamais échouer : une valeur ancienne ou invalide retombe sur le billet automatique. */
export function readTicketSettings(raw: unknown): TicketSettings {
  const parsed = ticketSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : ticketSettingsSchema.parse({});
}

// ---------- Couleurs ----------
const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const onColor = (bg: string) => (contrast(bg, '#FFFFFF') >= contrast(bg, '#111111') ? '#FFFFFF' : '#111111');
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

const SERIF = new Set(['Playfair Display', 'Fraunces', 'DM Serif Display', 'Cormorant Garamond', 'Lora', 'Libre Baskerville', 'Abril Fatface']);

export interface TicketLook {
  thematiqueId: string; universe: Universe; layout: TicketLayout; mode: 'light' | 'dark';
  colors: { primary: string; accent: string; background: string; surface: string; text: string; onPrimary: string };
  headingFont: string; bodyFont: string; serif: boolean; upper: boolean; italic: boolean;
  logoKey: string | null; backgroundImageKey: string | null; artImageKey: string | null; customText: string | null;
}

export interface TicketIdentitySource {
  themeCode: string | null;
  /** Design propre à l'organisateur (published_settings.design, sans les valeurs par défaut du thème en base). */
  ownDesign?: { colors?: Record<string, unknown>; fonts?: { heading?: string; body?: string } } | null;
  siteLogoKey?: string | null;
  contestLogoKey?: string | null;
  eventType?: string | null;
  category?: string | null;
}

/** Disposition par défaut : celle qui prolonge le hero de la thématique. */
export function defaultLayout(hero: string): TicketLayout {
  if (hero === 'masthead' || hero === 'seal' || hero === 'offset') return 'editorial';
  if (hero === 'split' || hero === 'grid') return 'classique';
  return 'affiche';
}

export function resolveTicketLook(src: TicketIdentitySource, settings: TicketSettings): TicketLook {
  const universe = universeOf(src.eventType, src.category);
  const th = thematiqueLookFor(universe, src.themeCode);
  const own = src.ownDesign?.colors ?? {};
  const bg = isHex(own.background) ? own.background : null;
  const mode: 'light' | 'dark' = bg ? (contrast(bg, '#000000') < 7 ? 'dark' : 'light') : th.mode;
  const tone = mode === 'dark' ? th.dark : th.light;
  const background = bg ?? tone.background;
  let textColor = isHex(own.text) ? own.text : tone.text;
  if (contrast(textColor, background) < 4.5) textColor = mode === 'dark' ? th.dark.text : th.light.text;
  const d = settings.design;
  const primary = d.primary ?? (isHex(own.primary) ? own.primary : th.primary);
  const accent = d.accent ?? (isHex(own.accent) ? own.accent : th.accent);
  const f = src.ownDesign?.fonts;
  const headingFont = f?.heading && f?.body ? f.heading : th.heading;
  const bodyFont = f?.heading && f?.body ? f.body : th.body;
  return {
    thematiqueId: th.id, universe, layout: d.layout ?? defaultLayout(th.hero), mode,
    colors: { primary, accent, background, surface: isHex(own.surface) ? own.surface : tone.surface, text: textColor, onPrimary: onColor(primary) },
    headingFont, bodyFont, serif: SERIF.has(headingFont), upper: th.upper, italic: th.italic,
    logoKey: settings.logoKey ?? src.siteLogoKey ?? src.contestLogoKey ?? null,
    backgroundImageKey: d.backgroundImageKey ?? null, artImageKey: d.artImageKey ?? null, customText: d.customText ?? null,
  };
}

// ---------- Informations de l'événement ----------
export interface TicketEventInfo {
  date: string | null; startTime: string | null; doorsTime: string | null;
  venue: string | null; city: string | null; practicalInfo: string | null; instructions: string | null;
}

/** Reprend le lieu saisi à la création (site_content.location) tant que la billetterie n'en précise pas d'autre. */
export function resolveEventInfo(siteContent: { location?: string | null } | null | undefined, settings: TicketSettings): TicketEventInfo {
  const e = settings.event;
  return {
    date: e.date ?? null, startTime: e.startTime ?? null, doorsTime: e.doorsTime ?? null,
    venue: e.venue ?? siteContent?.location ?? null, city: e.city ?? null,
    practicalInfo: e.practicalInfo ?? null, instructions: e.instructions ?? null,
  };
}
