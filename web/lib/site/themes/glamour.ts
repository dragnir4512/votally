import type { Thematique } from '../thematiques';

/**
 * Glamour — le thème aux cadres en forme de porte, conservé tel quel (accueil, cartes et podium sous arche).
 * Même apparence que l'ancienne thématique `beaute-glamour`, désormais proposée à tous les types d'événements,
 * avec les palettes de ses cousines (Gala, Prestige, Signature culturelle).
 */
export const GLAMOUR: Thematique = {
  id: 'glamour', universe: 'tous', code: 'glamour', kit: 'glamour', name: 'Glamour',
  description: 'Soirée de gala : photos dans des cadres en forme de porte, tons dorés, typographie de cérémonie.',
  traits: ['Portrait sous une porte en arche', 'Cartes en arche', 'Podium en arches, couronne du 1er'],
  hero: 'arch', card: 'arch', podium: 'arches', nav: 'tabs', button: 'pill', deco: 'curve', mode: 'dark',
  colors: { primary: '#D9B26F', accent: '#E8C4B0' },
  light: { background: '#FBF6EF', surface: '#FFFFFF', text: '#2A1A1E' }, dark: { background: '#1C1013', surface: '#2A1A1F', text: '#F6ECE3' },
  fonts: [{ heading: 'Playfair Display', body: 'Outfit' }, { heading: 'DM Serif Display', body: 'Manrope' }, { heading: 'Cormorant Garamond', body: 'Work Sans' }],
  heading: { case: 'normal', weight: 500, tracking: '0', italicAccent: true, scale: 1.08 },
  radius: '999px', cardRadius: '999px 999px 14px 14px', space: 1.15, width: '1100px',
  roles: { title: 'primary', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'primary' },
  palettes: [
    { name: 'Champagne', tone: 'or', primary: '#D9B26F', surface: '#2A1A1F', accent: '#E8C4B0' },
    { name: 'Rose poudré', tone: 'rose', primary: '#E5A8A0', surface: '#2B1D22', accent: '#F3D9B1' },
    { name: 'Émeraude', tone: 'vert', primary: '#D9B26F', surface: '#12302A', accent: '#9FD3C7' },
    { name: 'Or doux', tone: 'noir', primary: '#C9A45C', surface: '#221D19', accent: '#E8D9B0', background: '#15120F', text: '#F5EFE6' },
    { name: 'Parchemin', tone: 'bordeaux', primary: '#6B1E2E', surface: '#FFFDF8', accent: '#1F3A5F', background: '#F3EEE3', text: '#1B1F2A' },
    { name: 'Ocre', tone: 'orange', primary: '#D96C3B', surface: '#2A2622', accent: '#9CC5A1', background: '#1E1B18', text: '#F2EBDD' },
  ],
};
