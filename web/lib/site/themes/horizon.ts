import type { Thematique } from '../thematiques';

/** Horizon — l'information d'abord : grille, chiffres, tableaux. Élections, compétitions, conférences, associations. */
export const HORIZON: Thematique = {
  id: 'horizon', universe: 'tous', code: 'horizon', kit: 'horizon', name: 'Horizon',
  description: 'Clair et structuré : chiffres en tête, tableaux, programme chronologique. Pour les élections, compétitions et conférences.',
  traits: ['Accueil en grille avec les chiffres clés', 'Cartes modulaires', 'Classement en tableau'],
  hero: 'grid', card: 'module', podium: 'table', nav: 'double', button: 'rounded', deco: 'none', mode: 'light',
  colors: { primary: '#D71920', accent: '#2463A6' },
  light: { background: '#F8F9FB', surface: '#FFFFFF', text: '#171C25' }, dark: { background: '#171C25', surface: '#212835', text: '#F8F9FB' },
  fonts: [{ heading: 'IBM Plex Sans', body: 'IBM Plex Sans' }, { heading: 'Manrope', body: 'Inter' }, { heading: 'Barlow', body: 'Barlow' }],
  heading: { case: 'normal', weight: 700, tracking: '-0.02em', italicAccent: false, scale: 0.86 },
  radius: '6px', cardRadius: '6px', space: 0.8, width: '1240px',
  roles: { title: 'text', eyebrow: 'accent', number: 'text', band: 'text', rule: 'text' },
  tokens: { '--vs-muted': '#5A6474', '--vs-line': '#DCE1E8', '--vs-raised': '#EEF1F5', '--th-speed': '160ms' },
  palettes: [
    { name: 'Rouge', tone: 'rouge', primary: '#D71920', surface: '#FFFFFF', accent: '#2463A6' },
    { name: 'Bleu', tone: 'bleu', primary: '#2463A6', surface: '#FFFFFF', accent: '#2463A6' },
    { name: 'Vert', tone: 'vert', primary: '#1E6B45', surface: '#FFFFFF', accent: '#1E6B45' },
    { name: 'Brique', tone: 'bordeaux', primary: '#A8431B', surface: '#FFFFFF', accent: '#A8431B' },
    { name: 'Anthracite', tone: 'noir', primary: '#2B3440', surface: '#FFFFFF', accent: '#2463A6' },
  ],
};
