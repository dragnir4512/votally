import type { Thematique } from '../thematiques';

/** Signature — thème par défaut : magazine contemporain, blanc, photos verticales, rouge réservé à l'action. */
export const SIGNATURE: Thematique = {
  id: 'signature', universe: 'tous', code: 'signature', kit: 'signature', name: 'Signature',
  description: 'Élégant et éditorial : grandes photos, titres à empattement, beaucoup d’air. Convient à tous les événements.',
  traits: ['Accueil décalé, texte et grande photo', 'Portraits verticaux', 'Podium sobre et liste fine'],
  hero: 'offset', card: 'magazine', podium: 'sober', nav: 'bar', button: 'rounded', deco: 'none', mode: 'light',
  colors: { primary: '#D71920', accent: '#171717' },
  light: { background: '#FFFFFF', surface: '#F6F5F2', text: '#171717' }, dark: { background: '#171717', surface: '#222220', text: '#F6F5F2' },
  fonts: [{ heading: 'Playfair Display', body: 'Inter' }, { heading: 'Libre Baskerville', body: 'Work Sans' }, { heading: 'DM Serif Display', body: 'Manrope' }],
  heading: { case: 'normal', weight: 600, tracking: '-0.015em', italicAccent: false, scale: 1.02 },
  radius: '3px', cardRadius: '3px', space: 1.15, width: '1200px',
  roles: { title: 'text', eyebrow: 'text', number: 'text', band: 'text', rule: 'text' },
  tokens: { '--vs-muted': '#666666', '--vs-line': '#DEDCD6', '--th-speed': '220ms' },
  palettes: [
    { name: 'Rouge', tone: 'rouge', primary: '#D71920', surface: '#F6F5F2', accent: '#171717' },
    { name: 'Bordeaux', tone: 'bordeaux', primary: '#7A1F2B', surface: '#F6F5F2', accent: '#171717' },
    { name: 'Bleu encre', tone: 'bleu', primary: '#1F3A5F', surface: '#F6F5F2', accent: '#171717' },
    { name: 'Vert sapin', tone: 'vert', primary: '#23523F', surface: '#F6F5F2', accent: '#171717' },
    { name: 'Noir', tone: 'noir', primary: '#171717', surface: '#F6F5F2', accent: '#171717' },
  ],
};
