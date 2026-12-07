/**
 * Informations légales de l'éditeur. Les valeurs entre crochets DOIVENT être remplacées avant la mise en
 * production : elles s'affichent surlignées sur les pages légales tant qu'elles ne le sont pas.
 * Les taux et délais ci-dessous reprennent les réglages par défaut de la plateforme (platform_settings,
 * FEE_RATE_BPS, TICKET_COMMISSION_BPS, CARD_MIN_XAF) : à mettre à jour s'ils changent.
 */
export const LEGAL = {
  updatedAt: '7 décembre 2026',
  company: '[Raison sociale de la société éditrice]',
  legalForm: '[Forme juridique et capital social]',
  rccm: '[Numéro RCCM]',
  niu: '[Numéro d’identifiant unique (NIU)]',
  address: '[Adresse du siège social], Cameroun',
  publisher: '[Nom du directeur de la publication]',
  contactEmail: '[contact@votre-domaine]',
  privacyEmail: '[confidentialite@votre-domaine]',
  phone: '[Numéro de téléphone du support]',
  host: 'Render Services, Inc. — render.com (hébergement de l’application et de la base de données)',
  rates: {
    voteCommission: '8 %',
    ticketCommission: '5 %',
    paymentFee: '2,5 %',
    cardMinimum: '2 000 FCFA',
    minVotePrice: '100 FCFA',
    orderExpiry: '15 minutes',
    payoutDelay: '72 heures',
    payoutMinimum: '5 000 FCFA',
  },
} as const;

/** Vrai pour une valeur encore à compléter (« [ … ] »). */
export const isPlaceholder = (v: string) => /^\[.*\]/.test(v) || v.includes('[');

export const LEGAL_PAGES = [
  { href: '/legal/conditions', label: 'Conditions générales' },
  { href: '/legal/confidentialite', label: 'Politique de confidentialité' },
  { href: '/legal/mentions-legales', label: 'Mentions légales' },
] as const;

/**
 * Adresse absolue d'une page légale de la plateforme. Sur un mini-site servi en sous-domaine, un lien relatif
 * serait réécrit vers le mini-site (/<slug>/legal/…) : on pointe donc vers le domaine principal.
 */
export function platformHref(path: string): string {
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim().toLowerCase();
  if (!root || process.env.NEXT_PUBLIC_SUBDOMAINS === '0') return path;
  const proto = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(root) ? 'http' : 'https';
  return `${proto}://${root}${path}`;
}
