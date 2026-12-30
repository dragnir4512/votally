import type { Lang } from './types';

/** Montant minimum d'un paiement par carte chez Mercy Pay (même valeur que l'API). */
export const CARD_MIN_XAF = 2000;

export const formatXaf = (n: number, lang: Lang) =>
  `${new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-US').format(n)} FCFA`;

/** Prix d'un billet : « Gratuit » à 0 FCFA (migration 042). */
export const ticketPrice = (n: number, lang: Lang) => (n === 0 ? (lang === 'fr' ? 'Gratuit' : 'Free') : formatXaf(n, lang));

/** Répartit `total` votes sur `n` candidats (au moins 1 chacun, reste donné aux premiers). */
export function distribute(total: number, n: number): number[] {
  if (n <= 0 || total < n) return [];
  const base = Math.floor(total / n); const rest = total % n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

/** Déduit le réseau le plus probable d'un numéro camerounais non porté. L'utilisateur peut toujours choisir manuellement son opérateur. */
export function inferCameroonPaymentMethod(input: string): 'mtn_momo' | 'orange_money' | null {
  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('237')) digits = digits.slice(3);
  if (/^67\d{7}$/.test(digits)) return 'mtn_momo';
  if (/^69\d{7}$/.test(digits)) return 'orange_money';
  return null;
}

/** Numéro camerounais local (6XXXXXXXX / 2XXXXXXXX), avec ou sans +237, ou autre numéro international. */
export function validPhone(input: string): boolean {
  const p = input.replace(/[\s().-]/g, '');
  return /^(\+?237)?[62]\d{8}$/.test(p) || /^\+[1-9]\d{7,14}$/.test(p);
}

export function sanitizeColor(v: unknown, fallback: string): string {
  return typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : fallback;
}

export function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

/** Les images passent par le proxy du site (/api/media) ; un CDN peut remplacer ce préfixe via NEXT_PUBLIC_MEDIA_URL. */
export const mediaUrl = (key: string | null) =>
  key ? `${(process.env.NEXT_PUBLIC_MEDIA_URL || '/api/media').replace(/\/$/, '')}/${key}` : null;

export const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); });
