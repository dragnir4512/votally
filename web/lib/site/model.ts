import type { CSSProperties } from 'react';
import type { ContestPage } from '../types';

// Phase 3 — Modèle du mini-site (miroir de api/src/website/schema.ts : l'API reste l'autorité et valide tout).

export const SECTION_KINDS = [
  'header', 'hero', 'about', 'schedule', 'participants', 'categories', 'gallery', 'videos', 'ranking', 'results',
  'tickets', 'partners', 'faq', 'contact', 'countdown', 'stats', 'cta', 'custom', 'footer',
] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

export interface SectionItem { title?: string | null; text?: string | null; imageKey?: string | null; href?: string | null; date?: string | null; time?: string | null; location?: string | null; label?: string | null; value?: string | null }
export interface SectionContent {
  eyebrow?: string | null; title?: string | null; subtitle?: string | null; body?: string | null;
  align?: 'left' | 'center'; background?: 'default' | 'surface' | 'primary' | 'accent' | 'dark' | 'image';
  imageKey?: string | null; overlay?: number; ctaLabel?: string | null; ctaHref?: string | null; secondaryLabel?: string | null; secondaryHref?: string | null;
  items?: SectionItem[]; show?: Record<string, boolean>; filterKind?: string; categoryId?: string | null; limit?: number; columns?: number; targetDate?: string | null;
}
export interface Section { key: string; kind: SectionKind; isVisible: boolean; layout: string; content: SectionContent }

export interface Design {
  colors: { primary: string; accent: string; background: string; surface: string; text: string };
  fonts: { heading: string; body: string };
  textScale: 'compact' | 'normal' | 'large' | 'xl'; headingCase: 'normal' | 'upper';
  radius: 'none' | 'sm' | 'md' | 'lg' | 'full'; borderWidth: number; shadow: 'none' | 'soft' | 'medium' | 'strong' | 'hard';
  spacing: 'compact' | 'normal' | 'airy'; buttonStyle: 'solid' | 'outline' | 'pill' | 'sharp' | 'gradient';
  cardStyle: 'flat' | 'bordered' | 'elevated' | 'glass'; iconStyle: 'none' | 'line' | 'solid'; animation: 'none' | 'subtle' | 'lively';
  effects: { grain: boolean; glow: boolean; pattern: 'none' | 'dots' | 'grid' | 'diagonal' | 'waves' };
  width: 'narrow' | 'normal' | 'wide' | 'full'; backgroundImageKey?: string | null;
}
type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };
export interface Settings {
  design: DeepPartial<Design>;
  /** Apparence des thèmes quittés, retrouvée si l'organisateur y revient (jamais envoyée au site public). */
  looks?: Record<string, DeepPartial<Design>>;
  identity: { siteName?: string | null; logoKey?: string | null; bannerKey?: string | null };
  seo: { title?: string | null; description?: string | null; imageKey?: string | null; noIndex?: boolean };
  nav: { sticky?: boolean; showLang?: boolean; ctaLabel?: string | null; ctaTarget?: 'vote' | 'tickets' | 'ranking' | 'none' };
}
export interface Theme { code: string; label: { fr: string; en?: string }; description: { fr?: string }; defaults: { design: Design; layouts: Partial<Record<SectionKind, string>> }; sortOrder: number }

/** Site prêt à afficher (thème + réglages fusionnés). */
export interface ResolvedSite { themeCode: string; design: Design; identity: Settings['identity']; seo: Settings['seo']; nav: Settings['nav']; sections: Section[]; version?: number }

export interface Media { id: string; kind: 'photo' | 'video'; uploadKey: string | null; videoUrl: string | null; caption: string | null; participantId: string | null; sortOrder: number }
export interface TicketTypeSummary { id: string; name: string; description: string | null; priceXaf: number; capacity: number | null; accessConditions?: string | null; salesStartAt?: string | null }
export interface Category { id: string; name: string; description: string | null }
export type SiteData = ContestPage & { categories?: Category[]; media: Media[]; ticketTypes: TicketTypeSummary[]; ticketingEnabled?: boolean };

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
const SERIF = new Set(['Playfair Display', 'Fraunces', 'DM Serif Display', 'Cormorant Garamond', 'Lora', 'Libre Baskerville', 'Abril Fatface']);
const SINGLE_WEIGHT = new Set(['Bebas Neue', 'Anton', 'Archivo Black', 'Abril Fatface', 'DM Serif Display']);

export const fontStack = (f: string) => f === 'system' ? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
  : f === 'IBM Plex Mono' ? `"${f}", ui-monospace, monospace` : `"${f}", ${SERIF.has(f) ? 'Georgia, serif' : 'system-ui, sans-serif'}`;

/** Feuille Google Fonts pour les deux polices choisies (null si polices système). */
export function fontsHref(d: Design): string | null {
  const fams = [...new Set([d.fonts.heading, d.fonts.body])].filter((f) => f && f !== 'system' && (FONTS as readonly string[]).includes(f));
  if (!fams.length) return null;
  return 'https://fonts.googleapis.com/css2?' + fams.map((f) => `family=${f.replace(/ /g, '+')}${SINGLE_WEIGHT.has(f) ? '' : ':wght@400;500;600;700;800'}`).join('&') + '&display=swap';
}

export function deepMerge<T>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    if (v === undefined || v === null && typeof out[k] === 'object') continue;
    const b = out[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && b && typeof b === 'object' && !Array.isArray(b) ? deepMerge(b, v) : v;
  }
  return out as T;
}

export function resolveSite(theme: Theme, settings: Settings, sections: Section[]): ResolvedSite {
  return {
    themeCode: theme.code,
    design: deepMerge(theme.defaults.design, settings.design),
    identity: settings.identity ?? {}, seo: settings.seo ?? {}, nav: settings.nav ?? {},
    sections: sections.filter((s) => s.isVisible).map((s) => ({ ...s, layout: s.layout === 'default' ? (theme.defaults.layouts[s.kind] ?? LAYOUTS[s.kind][0]!) : s.layout })),
  };
}

// ---------- Couleurs ----------
const hexOk = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function contrast(a: string, b: string): number {
  if (!hexOk(a) || !hexOk(b)) return 21;
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
/** Texte lisible sur une couleur (noir ou blanc, selon le meilleur contraste). */
export const onColor = (bg: string) => (contrast(bg, '#111111') >= contrast(bg, '#FFFFFF') ? '#111111' : '#FFFFFF');

const SCALE = { compact: 0.94, normal: 1, large: 1.08, xl: 1.18 } as const;
const RADIUS = { none: '0px', sm: '6px', md: '14px', lg: '26px', full: '999px' } as const;
const SPACE = { compact: 0.72, normal: 1, airy: 1.4 } as const;
const WIDTH = { narrow: '860px', normal: '1140px', wide: '1340px', full: '100%' } as const;
const SHADOW = {
  none: 'none', soft: '0 10px 30px -12px rgba(0,0,0,.18)', medium: '0 18px 40px -16px rgba(0,0,0,.28)',
  strong: '0 30px 60px -20px rgba(0,0,0,.45)', hard: '6px 6px 0 0 var(--vs-text)',
} as const;

/** Variables CSS du site : tout le design passe par elles (aucun style libre injecté). */
export function designVars(d: Design): CSSProperties {
  const c = d.colors;
  const safe = (v: string, f: string) => (hexOk(v) ? v : f);
  const primary = safe(c.primary, '#D71920'); const accent = safe(c.accent, '#222222');
  const bg = safe(c.background, '#FFFFFF'); const surface = safe(c.surface, '#F5F5F5'); const text = safe(c.text, '#111111');
  return {
    '--vs-primary': primary, '--vs-accent': accent, '--vs-bg': bg, '--vs-surface': surface, '--vs-text': text,
    '--vs-on-primary': onColor(primary), '--vs-on-accent': onColor(accent), '--vs-on-surface': text,
    '--vs-font-h': fontStack(d.fonts.heading), '--vs-font-b': fontStack(d.fonts.body),
    '--vs-scale': String(SCALE[d.textScale] ?? 1), '--vs-radius': RADIUS[d.radius] ?? '12px',
    '--vs-card-radius': d.radius === 'full' ? '28px' : (RADIUS[d.radius] ?? '12px'),
    '--vs-border-w': `${Math.max(0, Math.min(4, Number(d.borderWidth) || 0))}px`, '--vs-shadow': SHADOW[d.shadow] ?? 'none',
    '--vs-space': String(SPACE[d.spacing] ?? 1), '--vs-width': WIDTH[d.width] ?? '1140px',
  } as CSSProperties;
}

export function designClasses(themeCode: string, d: Design): string {
  return [
    'vs-page', `vs-theme-${themeCode}`, `vs-btn-${d.buttonStyle}`, `vs-card-${d.cardStyle}`, `vs-anim-${d.animation}`,
    `vs-icons-${d.iconStyle}`, `vs-pattern-${d.effects?.pattern ?? 'none'}`, d.effects?.grain ? 'vs-grain' : '', d.effects?.glow ? 'vs-glow' : '',
    d.headingCase === 'upper' ? 'vs-upper' : '', contrast(d.colors.background, '#000000') < 7 ? 'vs-dark' : 'vs-light',
  ].filter(Boolean).join(' ');
}

// ---------- Libellés de l'éditeur ----------
export const KIND_LABEL: Record<SectionKind, string> = {
  header: 'En-tête', hero: 'Hero (accueil)', about: 'Présentation', schedule: 'Programme', participants: 'Participants',
  categories: 'Catégories', gallery: 'Galerie photos', videos: 'Galerie vidéos', ranking: 'Classement', results: 'Résultats',
  tickets: 'Billetterie', partners: 'Partenaires / sponsors', faq: 'FAQ', contact: 'Contact', countdown: 'Compte à rebours',
  stats: 'Chiffres clés', cta: 'Appel à l’action / partage', custom: 'Bloc libre (texte et image)', footer: 'Pied de page',
};
export const LAYOUT_LABEL: Record<string, string> = {
  classic: 'Classique', centered: 'Centré', minimal: 'Minimal', split: 'Partagé', fullscreen: 'Plein écran', editorial: 'Éditorial', poster: 'Affiche',
  text: 'Texte', 'two-columns': 'Deux colonnes', highlights: 'Cartes', timeline: 'Frise', list: 'Liste', cards: 'Cartes', grid: 'Grille',
  carousel: 'Carrousel', magazine: 'Magazine', 'cards-large': 'Grandes cartes', tiles: 'Tuiles', masonry: 'Mosaïque', featured: 'Vidéo à la une',
  table: 'Tableau', podium: 'Podium', bars: 'Barres', logos: 'Logos', marquee: 'Bandeau défilant', accordion: 'Accordéon', banner: 'Bandeau',
  boxed: 'Encadré', row: 'En ligne', 'image-left': 'Image à gauche', 'image-right': 'Image à droite', 'image-top': 'Image au-dessus', simple: 'Simple', columns: 'Colonnes', big: 'Grand',
};

/** Modèles proposés dans « Ajouter une section » (plusieurs modèles peuvent partager un même type). */
export const SECTION_PRESETS: { id: string; kind: SectionKind; label: string; hint: string; content?: SectionContent }[] = [
  { id: 'hero', kind: 'hero', label: 'Hero', hint: 'Grande ouverture avec titre et boutons' },
  { id: 'about', kind: 'about', label: 'Présentation', hint: 'Le concept, l’ambition, les infos pratiques' },
  { id: 'countdown', kind: 'countdown', label: 'Compte à rebours', hint: 'Jusqu’à l’ouverture ou la clôture' },
  { id: 'schedule', kind: 'schedule', label: 'Programme', hint: 'Les temps forts de l’événement', content: { title: 'Programme', items: [{ date: 'Samedi', time: '18:00', title: 'Ouverture des portes' }] } },
  { id: 'participants', kind: 'participants', label: 'Participants', hint: 'Tous les participants, avec le vote' },
  { id: 'candidates', kind: 'participants', label: 'Candidats', hint: 'Uniquement les candidats', content: { title: 'Les candidats', filterKind: 'candidate' } },
  { id: 'teams', kind: 'participants', label: 'Équipes', hint: 'Uniquement les équipes', content: { title: 'Les équipes', filterKind: 'team' } },
  { id: 'categories', kind: 'categories', label: 'Catégories', hint: 'Les catégories de l’événement' },
  { id: 'gallery', kind: 'gallery', label: 'Galerie photos', hint: 'Les photos de la médiathèque' },
  { id: 'videos', kind: 'videos', label: 'Galerie vidéos', hint: 'YouTube, Vimeo, TikTok…' },
  { id: 'ranking', kind: 'ranking', label: 'Classement', hint: 'Classement en direct' },
  { id: 'results', kind: 'results', label: 'Résultats', hint: 'Podium final à la clôture' },
  { id: 'tickets', kind: 'tickets', label: 'Billetterie', hint: 'Tarifs et achat de billets' },
  { id: 'partners', kind: 'partners', label: 'Partenaires', hint: 'Logos et liens', content: { title: 'Nos partenaires', items: [] } },
  { id: 'sponsors', kind: 'partners', label: 'Sponsors', hint: 'Logos des sponsors', content: { title: 'Ils nous soutiennent', items: [] } },
  { id: 'faq', kind: 'faq', label: 'FAQ', hint: 'Questions fréquentes', content: { title: 'Questions fréquentes', items: [{ title: 'Comment voter ?', text: 'Choisissez un participant puis suivez les étapes.' }] } },
  { id: 'contact', kind: 'contact', label: 'Contact', hint: 'Email, téléphone, réseaux' },
  { id: 'stats', kind: 'stats', label: 'Chiffres clés', hint: 'Quelques chiffres marquants' },
  { id: 'cta', kind: 'cta', label: 'Partage', hint: 'Inviter le public à partager' },
  { id: 'custom', kind: 'custom', label: 'Bloc libre', hint: 'Texte et image, à votre guise', content: { title: 'Titre du bloc', body: 'Votre texte ici.' } },
];

export const newKey = (kind: string) => `${kind}-${Math.random().toString(36).slice(2, 7)}`;

/** Une couleur de texte assez contrastée sur le fond ? (avertissement d'accessibilité dans l'éditeur) */
export const readable = (fg: string, bg: string) => contrast(fg, bg) >= 4.5;
