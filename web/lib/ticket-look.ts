import { fontStack, FONTS } from './site/model';

/** Apparence d'un billet, calculée par l'API (api/src/ticketing/look.ts) à partir du mini-site et des réglages. */
export type TicketLayout = 'affiche' | 'editorial' | 'classique';
export interface TicketLook {
  thematiqueId: string; universe: string; layout: TicketLayout; mode: 'light' | 'dark';
  colors: { primary: string; accent: string; background: string; surface: string; text: string; onPrimary: string };
  headingFont: string; bodyFont: string; serif: boolean; upper: boolean; italic: boolean;
  logoKey: string | null; backgroundImageKey: string | null; artImageKey: string | null; customText: string | null;
}
export interface TicketEventInfo {
  date: string | null; startTime: string | null; doorsTime: string | null;
  venue: string | null; city: string | null; practicalInfo: string | null; instructions: string | null;
}
export interface TicketSettings {
  event: { date?: string | null; startTime?: string | null; doorsTime?: string | null; venue?: string | null; city?: string | null; practicalInfo?: string | null; instructions?: string | null };
  logoKey?: string | null;
  design: { layout?: TicketLayout | null; primary?: string | null; accent?: string | null; backgroundImageKey?: string | null; artImageKey?: string | null; customText?: string | null };
}

export const LAYOUT_CHOICES: { id: TicketLayout; label: string; hint: string }[] = [
  { id: 'affiche', label: 'Affiche', hint: 'Grand aplat de couleur ou photo, nom de l’événement en très grand.' },
  { id: 'editorial', label: 'Éditorial', hint: 'Sobre : logo centré, filets fins, typographie de la thématique.' },
  { id: 'classique', label: 'Classique', hint: 'Bandeau couleur avec le logo, informations en colonnes.' },
];

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** « samedi 20 décembre 2026 » (même libellé que le PDF). */
export function eventDateLabel(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export const hm = (t: string) => t.replace(':', ' h ');

export function eventWhen(ev: TicketEventInfo | null): string {
  if (!ev) return '';
  return [ev.date ? eventDateLabel(ev.date) : null, ev.startTime ? hm(ev.startTime) : null].filter(Boolean).join(' · ');
}
export function eventPlace(ev: TicketEventInfo | null): string {
  if (!ev) return '';
  return [ev.venue, ev.city].filter(Boolean).join(', ');
}

const SINGLE_WEIGHT = new Set(['Bebas Neue', 'Anton', 'Archivo Black', 'Abril Fatface', 'DM Serif Display']);
/** Feuille Google Fonts des polices du billet (mêmes polices que le mini-site). */
export function ticketFontsHref(look: TicketLook): string | null {
  const fams = [...new Set([look.headingFont, look.bodyFont])].filter((f) => f && f !== 'system' && (FONTS as readonly string[]).includes(f));
  if (!fams.length) return null;
  return 'https://fonts.googleapis.com/css2?' + fams.map((f) => `family=${f.replace(/ /g, '+')}${SINGLE_WEIGHT.has(f) ? '' : ':wght@400;600;700'}`).join('&') + '&display=swap';
}
export const ticketFont = fontStack;
