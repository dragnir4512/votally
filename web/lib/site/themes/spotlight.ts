import type { Thematique } from '../thematiques';

/** Spotlight — la photo occupe tout l'écran, fond noir, texte blanc. Code en base `cinematic` (`spotlight` désigne un ancien thème). */
export const SPOTLIGHT: Thematique = {
  id: 'spotlight', universe: 'tous', code: 'cinematic', kit: 'spotlight', name: 'Spotlight',
  description: 'Immersif et spectaculaire : grande photo plein écran, fond noir, podium de scène. Pour les galas, concerts et finales.',
  traits: ['Photo d’ouverture plein écran', 'Cartes à photo pleine', 'Podium de scène, classement animé'],
  hero: 'cinema', card: 'immersive', podium: 'stagelight', nav: 'clear', button: 'rounded', deco: 'none', mode: 'dark',
  colors: { primary: '#E02028', accent: '#A5A5AE' },
  light: { background: '#101013', surface: '#1A1A20', text: '#FFFFFF' }, dark: { background: '#101013', surface: '#1A1A20', text: '#FFFFFF' },
  fonts: [{ heading: 'Sora', body: 'Manrope' }, { heading: 'Outfit', body: 'Inter' }, { heading: 'Space Grotesk', body: 'Work Sans' }],
  heading: { case: 'normal', weight: 700, tracking: '-0.035em', italicAccent: false, scale: 1.04 },
  radius: '6px', cardRadius: '10px', space: 1.1, width: '1280px',
  roles: { title: 'text', eyebrow: 'text', number: 'text', band: 'primary', rule: 'text' },
  tokens: { '--vs-muted': '#A5A5AE', '--vs-line': '#34343C', '--vs-raised': '#24242B', '--th-speed': '240ms' },
  palettes: [
    { name: 'Rouge', tone: 'rouge', primary: '#E02028', surface: '#1A1A20', accent: '#A5A5AE' },
    { name: 'Or', tone: 'or', primary: '#E0A32E', surface: '#1A1A20', accent: '#A5A5AE' },
    { name: 'Bleu scène', tone: 'bleu', primary: '#2F7DE1', surface: '#1A1A20', accent: '#A5A5AE' },
    { name: 'Vert', tone: 'vert', primary: '#1FA971', surface: '#1A1A20', accent: '#A5A5AE' },
    { name: 'Blanc', tone: 'noir', primary: '#F2F2F4', surface: '#1A1A20', accent: '#A5A5AE' },
  ],
};
