// Thèmes des mini-sites.
//
// Quatre thèmes sont proposés aux organisateurs, pour tous les types d'événements : Signature (par défaut), Spotlight,
// Horizon et Glamour (lib/site/themes, un fichier par thème). Les 18 anciennes thématiques ci-dessous (3 par univers)
// ne sont plus proposées, mais restent rendues à l'identique pour les sites qui les utilisent déjà.
//
// Anciennes thématiques —
// Stockage : l'API n'accepte comme thème que l'un des 8 codes de la table `website_themes` et, pour le style,
// les seuls champs de `settings.design` (couleurs, polices, image de fond…). Aucune donnée nouvelle n'est donc
// enregistrée : chaque thématique d'un univers correspond à un code de thème existant, différent des deux autres
// thématiques du même univers. L'univers se déduit du type d'événement (et, pour les types génériques, de la
// catégorie de la plateforme), deux informations déjà fournies par l'API publique.
import type { Design, Settings } from './model';
import { contrast, designVars, onColor } from './model';
import { GLAMOUR } from './themes/glamour';
import { DEFAULT_THEME, MAIN_THEMES } from './themes/registry';

export type UniverseId = 'beaute' | 'sport' | 'musique' | 'academique' | 'culture' | 'evenement';
/** Les quatre thèmes proposés sont communs à tous les univers. */
export type ThemeScope = UniverseId | 'tous';
/** Habillage complet (profil, vote, billets, programme, pied de page) : styles/site/<kit>.css. */
export type KitId = 'signature' | 'spotlight' | 'horizon' | 'glamour';
export type ThemeCode = 'editorial' | 'premium' | 'minimal' | 'sport' | 'artistic' | 'institutional' | 'spotlight' | 'dynamic'
  | 'signature' | 'cinematic' | 'horizon' | 'glamour';

/** Compositions possibles (chaque thématique en combine une de chaque, toutes différentes dans un même univers). */
export type HeroKind = 'split' | 'masthead' | 'arch' | 'poster' | 'cover' | 'mosaic' | 'stage' | 'seal' | 'offset' | 'cinema' | 'grid';
export type CardKind = 'portrait' | 'frame' | 'arch' | 'jersey' | 'poster' | 'row' | 'magazine' | 'immersive' | 'module';
export type PodiumKind = 'medals' | 'numerals' | 'arches' | 'steps' | 'sober' | 'stagelight' | 'table';
export type NavKind = 'bar' | 'overlay' | 'tabs' | 'clear' | 'double';
export type ButtonKind = 'pill' | 'sharp' | 'rounded' | 'line';
export type DecoKind = 'none' | 'pattern' | 'stripes' | 'rules' | 'curve';
/** Élément du site qui reçoit une couleur (rôle) : c'est ce qui rend chaque site reconnaissable. */
export type ColorRole = 'primary' | 'accent' | 'text';

interface Tone { background: string; surface: string; text: string }
/** Palette : les quatre thèmes proposés n'acceptent que celles-ci. `tone` relie les palettes proches d'un thème à l'autre. */
export interface Palette { name: string; primary: string; surface: string; accent: string; tone?: string; background?: string; text?: string }
export interface Thematique {
  id: string;
  universe: ThemeScope;
  code: ThemeCode;
  /** Présent sur les thèmes proposés (et sur l'ancien Glamour, dont l'habillage est le même). */
  kit?: KitId;
  /** Variables CSS fixes du thème (gris, filets, durée des transitions). */
  tokens?: Record<string, string>;
  name: string;
  description: string;
  /** Points forts affichés sur la carte de sélection. */
  traits: string[];
  hero: HeroKind; card: CardKind; podium: PodiumKind; nav: NavKind; button: ButtonKind; deco: DecoKind;
  mode: 'light' | 'dark';
  colors: { primary: string; accent: string };
  light: Tone; dark: Tone;
  fonts: { heading: string; body: string }[];       // 3 associations ; la première est celle par défaut
  heading: { case: 'normal' | 'upper'; weight: number; tracking: string; italicAccent: boolean; scale: number };
  radius: string; cardRadius: string; space: number; width: string;
  roles: { title: ColorRole; eyebrow: ColorRole; number: ColorRole; band: ColorRole; rule: ColorRole };
  /** Palettes recommandées (principale, secondaire = bandeaux et cartes, accent). */
  palettes: Palette[];
}

const T = (t: Thematique) => t;

export const THEMATIQUES: Thematique[] = [
  // ---------- Beauté ----------
  T({ id: 'beaute-normal', universe: 'beaute', code: 'minimal', name: 'Normal', description: 'Clair et lumineux : portraits en vedette, lecture immédiate, vote en un geste.',
    traits: ['Accueil partagé texte et portrait', 'Cartes portrait 3:4', 'Podium à médailles'],
    hero: 'split', card: 'portrait', podium: 'medals', nav: 'bar', button: 'pill', deco: 'none', mode: 'light',
    colors: { primary: '#C2185B', accent: '#E07A5F' }, light: { background: '#FFFFFF', surface: '#FBF1F2', text: '#1E1416' }, dark: { background: '#1A1214', surface: '#271B1E', text: '#F8EEF0' },
    fonts: [{ heading: 'Montserrat', body: 'Inter' }, { heading: 'Poppins', body: 'Nunito' }, { heading: 'Outfit', body: 'Manrope' }],
    heading: { case: 'normal', weight: 800, tracking: '-0.02em', italicAccent: false, scale: 1 }, radius: '999px', cardRadius: '18px', space: 1, width: '1180px',
    roles: { title: 'text', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'accent' },
    palettes: [{ name: 'Framboise', primary: '#C2185B', surface: '#FBF1F2', accent: '#E07A5F' }, { name: 'Corail', primary: '#E4572E', surface: '#FFF3EC', accent: '#2A9D8F' }, { name: 'Prune', primary: '#8E2C48', surface: '#F7EEF1', accent: '#D4A373' }] }),
  T({ id: 'beaute-chic', universe: 'beaute', code: 'editorial', name: 'Chic', description: 'Esprit magazine de mode : grand titre à empattement, filets fins, portraits encadrés.',
    traits: ['Accueil façon couverture de magazine', 'Portraits encadrés « N° 07 »', 'Classement en grands chiffres'],
    hero: 'masthead', card: 'frame', podium: 'numerals', nav: 'overlay', button: 'line', deco: 'rules', mode: 'light',
    colors: { primary: '#7A1F2B', accent: '#A9835A' }, light: { background: '#F7F3EC', surface: '#FFFFFF', text: '#1F1A17' }, dark: { background: '#17120F', surface: '#221B17', text: '#F2EBE1' },
    fonts: [{ heading: 'Cormorant Garamond', body: 'Manrope' }, { heading: 'Playfair Display', body: 'Work Sans' }, { heading: 'Libre Baskerville', body: 'Inter' }],
    heading: { case: 'normal', weight: 600, tracking: '-0.01em', italicAccent: true, scale: 1.12 }, radius: '0px', cardRadius: '0px', space: 1.25, width: '1120px',
    roles: { title: 'text', eyebrow: 'accent', number: 'primary', band: 'primary', rule: 'text' },
    palettes: [{ name: 'Bordeaux', primary: '#7A1F2B', surface: '#FFFFFF', accent: '#A9835A' }, { name: 'Encre', primary: '#1F2A44', surface: '#FFFFFF', accent: '#B5838D' }, { name: 'Olive', primary: '#4A5A2A', surface: '#FFFDF7', accent: '#C08552' }] }),
  T({ id: 'beaute-glamour', universe: 'beaute', code: 'premium', kit: 'glamour', name: 'Glamour', description: 'Soirée de gala : fond profond, arches dorées, typographie de cérémonie.',
    traits: ['Portrait sous arche', 'Cartes en arche', 'Podium en arches, couronne du 1er'],
    hero: 'arch', card: 'arch', podium: 'arches', nav: 'tabs', button: 'pill', deco: 'curve', mode: 'dark',
    colors: { primary: '#D9B26F', accent: '#E8C4B0' }, light: { background: '#FBF6EF', surface: '#FFFFFF', text: '#2A1A1E' }, dark: { background: '#1C1013', surface: '#2A1A1F', text: '#F6ECE3' },
    fonts: [{ heading: 'Playfair Display', body: 'Outfit' }, { heading: 'DM Serif Display', body: 'Manrope' }, { heading: 'Cormorant Garamond', body: 'Work Sans' }],
    heading: { case: 'normal', weight: 500, tracking: '0', italicAccent: true, scale: 1.08 }, radius: '999px', cardRadius: '999px 999px 14px 14px', space: 1.15, width: '1100px',
    roles: { title: 'primary', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'primary' },
    palettes: [{ name: 'Champagne', primary: '#D9B26F', surface: '#2A1A1F', accent: '#E8C4B0' }, { name: 'Rose poudré', primary: '#E5A8A0', surface: '#2B1D22', accent: '#F3D9B1' }, { name: 'Émeraude', primary: '#D9B26F', surface: '#12302A', accent: '#9FD3C7' }] }),

  // ---------- Sport ----------
  T({ id: 'sport-classique', universe: 'sport', code: 'institutional', name: 'Classique', description: 'Lisible comme une feuille de match : équipes en liste, informations claires.',
    traits: ['Accueil partagé avec tableau des chiffres', 'Équipes en lignes', 'Podium à médailles'],
    hero: 'split', card: 'row', podium: 'medals', nav: 'bar', button: 'rounded', deco: 'none', mode: 'light',
    colors: { primary: '#0B5FA5', accent: '#E63946' }, light: { background: '#F3F6F9', surface: '#FFFFFF', text: '#0F1E2D' }, dark: { background: '#0E1722', surface: '#172433', text: '#EAF1F8' },
    fonts: [{ heading: 'Barlow Condensed', body: 'Barlow' }, { heading: 'Oswald', body: 'Inter' }, { heading: 'Montserrat', body: 'Barlow' }],
    heading: { case: 'upper', weight: 700, tracking: '0.01em', italicAccent: false, scale: 1.05 }, radius: '8px', cardRadius: '10px', space: 0.9, width: '1200px',
    roles: { title: 'text', eyebrow: 'primary', number: 'accent', band: 'primary', rule: 'primary' },
    palettes: [{ name: 'Bleu stade', primary: '#0B5FA5', surface: '#FFFFFF', accent: '#E63946' }, { name: 'Vert pelouse', primary: '#1B7A3E', surface: '#FFFFFF', accent: '#F2B705' }, { name: 'Rouge club', primary: '#C1121F', surface: '#FFFFFF', accent: '#003049' }] }),
  T({ id: 'sport-competition', universe: 'sport', code: 'sport', name: 'Compétition', description: 'Affiche de match : diagonales, numéros de maillot géants, énergie de tribune.',
    traits: ['Accueil affiche en diagonale', 'Cartes maillot à grand numéro', 'Podium en marches'],
    hero: 'poster', card: 'jersey', podium: 'steps', nav: 'tabs', button: 'sharp', deco: 'stripes', mode: 'dark',
    colors: { primary: '#FF5A1F', accent: '#F5F5F0' }, light: { background: '#F2F2EE', surface: '#FFFFFF', text: '#111418' }, dark: { background: '#0E1420', surface: '#192132', text: '#F2F5F9' },
    fonts: [{ heading: 'Anton', body: 'Barlow' }, { heading: 'Bebas Neue', body: 'Inter' }, { heading: 'Archivo Black', body: 'Barlow' }],
    heading: { case: 'upper', weight: 400, tracking: '0.01em', italicAccent: false, scale: 1.25 }, radius: '0px', cardRadius: '0px', space: 0.85, width: '1280px',
    roles: { title: 'text', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'primary' },
    palettes: [{ name: 'Orange signal', primary: '#FF5A1F', surface: '#192132', accent: '#F5F5F0' }, { name: 'Jaune maillot', primary: '#FFC300', surface: '#1B1B1B', accent: '#E0E0E0' }, { name: 'Vert terrain', primary: '#2ECC71', surface: '#14231C', accent: '#F1F1F1' }] }),
  T({ id: 'sport-elite', universe: 'sport', code: 'premium', name: 'Elite', description: 'Club premium : grande photo plein écran, cartes affiches, sobriété de vestiaire haut de gamme.',
    traits: ['Accueil photo plein écran', 'Cartes affiches à photo pleine', 'Classement en grands chiffres'],
    hero: 'cover', card: 'poster', podium: 'numerals', nav: 'overlay', button: 'rounded', deco: 'none', mode: 'light',
    colors: { primary: '#0F5132', accent: '#B8892B' }, light: { background: '#F5F3EE', surface: '#FFFFFF', text: '#12171C' }, dark: { background: '#0D1411', surface: '#17211C', text: '#EEF2EF' },
    fonts: [{ heading: 'Oswald', body: 'Inter' }, { heading: 'Barlow Condensed', body: 'Manrope' }, { heading: 'Space Grotesk', body: 'Inter' }],
    heading: { case: 'upper', weight: 600, tracking: '0.02em', italicAccent: false, scale: 1.1 }, radius: '6px', cardRadius: '6px', space: 1.1, width: '1180px',
    roles: { title: 'text', eyebrow: 'accent', number: 'accent', band: 'primary', rule: 'accent' },
    palettes: [{ name: 'Vert course', primary: '#0F5132', surface: '#FFFFFF', accent: '#B8892B' }, { name: 'Marine', primary: '#14213D', surface: '#FFFFFF', accent: '#FCA311' }, { name: 'Grenat', primary: '#6A040F', surface: '#FFFFFF', accent: '#C9A227' }] }),

  // ---------- Musique ----------
  T({ id: 'musique-essentiel', universe: 'musique', code: 'minimal', name: 'Essentiel', description: 'Sobre et graphique : la musique d’abord, une grille nette d’artistes.',
    traits: ['Accueil partagé', 'Cartes carrées pochette', 'Classement en grands chiffres'],
    hero: 'split', card: 'portrait', podium: 'numerals', nav: 'bar', button: 'rounded', deco: 'none', mode: 'light',
    colors: { primary: '#E4572E', accent: '#17A398' }, light: { background: '#FAFAF7', surface: '#FFFFFF', text: '#141414' }, dark: { background: '#121212', surface: '#1D1D1D', text: '#F3F3F0' },
    fonts: [{ heading: 'Space Grotesk', body: 'Inter' }, { heading: 'Sora', body: 'Inter' }, { heading: 'IBM Plex Sans', body: 'IBM Plex Sans' }],
    heading: { case: 'normal', weight: 700, tracking: '-0.03em', italicAccent: false, scale: 1 }, radius: '10px', cardRadius: '12px', space: 1, width: '1200px',
    roles: { title: 'text', eyebrow: 'primary', number: 'primary', band: 'text', rule: 'primary' },
    palettes: [{ name: 'Vermillon', primary: '#E4572E', surface: '#FFFFFF', accent: '#17A398' }, { name: 'Bleu vinyle', primary: '#2D5BD8', surface: '#FFFFFF', accent: '#F4A259' }, { name: 'Vert studio', primary: '#2B9348', surface: '#FFFFFF', accent: '#EF476F' }] }),
  T({ id: 'musique-festival', universe: 'musique', code: 'dynamic', name: 'Festival', description: 'Affiche de festival : mosaïque des artistes, bandeau défilant, couleurs franches.',
    traits: ['Accueil mosaïque des artistes', 'Cartes affiches', 'Podium en marches'],
    hero: 'mosaic', card: 'poster', podium: 'steps', nav: 'tabs', button: 'pill', deco: 'stripes', mode: 'light',
    colors: { primary: '#F2542D', accent: '#127475' }, light: { background: '#FFF4E4', surface: '#FFFFFF', text: '#1F1300' }, dark: { background: '#1A1208', surface: '#2A1E10', text: '#FFF2DF' },
    fonts: [{ heading: 'Unbounded', body: 'Outfit' }, { heading: 'Archivo Black', body: 'Work Sans' }, { heading: 'Syne', body: 'Outfit' }],
    heading: { case: 'upper', weight: 800, tracking: '-0.01em', italicAccent: false, scale: 1.05 }, radius: '999px', cardRadius: '22px', space: 1, width: '1240px',
    roles: { title: 'text', eyebrow: 'accent', number: 'primary', band: 'primary', rule: 'accent' },
    palettes: [{ name: 'Soleil', primary: '#F2542D', surface: '#FFFFFF', accent: '#127475' }, { name: 'Mangue', primary: '#F79824', surface: '#FFFFFF', accent: '#2E4057' }, { name: 'Bissap', primary: '#B83B5E', surface: '#FFF8F0', accent: '#F08A5D' }] }),
  T({ id: 'musique-scene', universe: 'musique', code: 'spotlight', name: 'Scène Prestige', description: 'Grande scène : nom en lettres capitales, programmation qui défile, portraits encadrés.',
    traits: ['Accueil « scène » avec programmation', 'Portraits encadrés', 'Podium en arches'],
    hero: 'stage', card: 'frame', podium: 'arches', nav: 'overlay', button: 'sharp', deco: 'rules', mode: 'dark',
    colors: { primary: '#E76F51', accent: '#F1DCB8' }, light: { background: '#F6F1EA', surface: '#FFFFFF', text: '#151821' }, dark: { background: '#0F1524', surface: '#1A2236', text: '#EEF1F7' },
    fonts: [{ heading: 'DM Serif Display', body: 'Manrope' }, { heading: 'Abril Fatface', body: 'Outfit' }, { heading: 'Playfair Display', body: 'Inter' }],
    heading: { case: 'normal', weight: 400, tracking: '-0.01em', italicAccent: true, scale: 1.15 }, radius: '2px', cardRadius: '2px', space: 1.15, width: '1160px',
    roles: { title: 'text', eyebrow: 'primary', number: 'accent', band: 'primary', rule: 'primary' },
    palettes: [{ name: 'Cuivre', primary: '#E76F51', surface: '#1A2236', accent: '#F1DCB8' }, { name: 'Rideau', primary: '#C1121F', surface: '#1F1A1A', accent: '#F3D9A4' }, { name: 'Bleu nuit', primary: '#4EA8DE', surface: '#141C2B', accent: '#F4E3C1' }] }),

  // ---------- Académique ----------
  T({ id: 'academique-academique', universe: 'academique', code: 'institutional', name: 'Académique', description: 'Institutionnel et rassurant : sceau, liste claire des candidats, informations officielles.',
    traits: ['Accueil centré avec sceau', 'Candidats en lignes', 'Podium à médailles'],
    hero: 'seal', card: 'row', podium: 'medals', nav: 'bar', button: 'rounded', deco: 'rules', mode: 'light',
    colors: { primary: '#1D4E89', accent: '#B5402A' }, light: { background: '#F7F7F3', surface: '#FFFFFF', text: '#1B2430' }, dark: { background: '#0F1722', surface: '#18222F', text: '#EDF1F5' },
    fonts: [{ heading: 'IBM Plex Sans', body: 'IBM Plex Sans' }, { heading: 'Libre Baskerville', body: 'IBM Plex Sans' }, { heading: 'Manrope', body: 'Inter' }],
    heading: { case: 'normal', weight: 700, tracking: '-0.01em', italicAccent: false, scale: 0.95 }, radius: '6px', cardRadius: '8px', space: 0.95, width: '1100px',
    roles: { title: 'primary', eyebrow: 'accent', number: 'primary', band: 'primary', rule: 'primary' },
    palettes: [{ name: 'Bleu université', primary: '#1D4E89', surface: '#FFFFFF', accent: '#B5402A' }, { name: 'Vert campus', primary: '#22577A', surface: '#FFFFFF', accent: '#38A3A5' }, { name: 'Brique', primary: '#9B2226', surface: '#FFFFFF', accent: '#005F73' }] }),
  T({ id: 'academique-excellence', universe: 'academique', code: 'editorial', name: 'Excellence', description: 'Palmarès éditorial : une une de journal, portraits nets, chiffres qui comptent.',
    traits: ['Accueil façon une de journal', 'Cartes portrait', 'Classement en grands chiffres'],
    hero: 'masthead', card: 'portrait', podium: 'numerals', nav: 'overlay', button: 'sharp', deco: 'rules', mode: 'light',
    colors: { primary: '#0E6B50', accent: '#C89B1E' }, light: { background: '#FFFFFF', surface: '#F1F5F2', text: '#102A23' }, dark: { background: '#0D1A16', surface: '#152621', text: '#EAF2EE' },
    fonts: [{ heading: 'Libre Baskerville', body: 'Work Sans' }, { heading: 'Fraunces', body: 'Inter' }, { heading: 'Lora', body: 'Manrope' }],
    heading: { case: 'normal', weight: 700, tracking: '-0.015em', italicAccent: true, scale: 1.05 }, radius: '0px', cardRadius: '4px', space: 1.1, width: '1140px',
    roles: { title: 'text', eyebrow: 'primary', number: 'accent', band: 'primary', rule: 'text' },
    palettes: [{ name: 'Vert lauréat', primary: '#0E6B50', surface: '#F1F5F2', accent: '#C89B1E' }, { name: 'Bleu encre', primary: '#1B3A6B', surface: '#F2F4F8', accent: '#D17A22' }, { name: 'Carmin', primary: '#8D1B3D', surface: '#F8F1F3', accent: '#2C6E63' }] }),
  T({ id: 'academique-prestige', universe: 'academique', code: 'premium', name: 'Prestige', description: 'Remise de diplômes : parchemin, grande photo d’ouverture, portraits en arche.',
    traits: ['Accueil photo plein écran', 'Cartes en arche', 'Podium en arches'],
    hero: 'cover', card: 'arch', podium: 'arches', nav: 'tabs', button: 'line', deco: 'curve', mode: 'light',
    colors: { primary: '#6B1E2E', accent: '#1F3A5F' }, light: { background: '#F3EEE3', surface: '#FFFDF8', text: '#1B1F2A' }, dark: { background: '#13161F', surface: '#1E2230', text: '#F1EDE3' },
    fonts: [{ heading: 'Cormorant Garamond', body: 'Lora' }, { heading: 'Playfair Display', body: 'Manrope' }, { heading: 'Libre Baskerville', body: 'Work Sans' }],
    heading: { case: 'normal', weight: 600, tracking: '0', italicAccent: true, scale: 1.12 }, radius: '999px', cardRadius: '999px 999px 10px 10px', space: 1.2, width: '1100px',
    roles: { title: 'primary', eyebrow: 'accent', number: 'primary', band: 'primary', rule: 'primary' },
    palettes: [{ name: 'Sang-de-bœuf', primary: '#6B1E2E', surface: '#FFFDF8', accent: '#1F3A5F' }, { name: 'Marine', primary: '#1F3A5F', surface: '#FFFDF8', accent: '#9C6644' }, { name: 'Forêt', primary: '#2D4A3E', surface: '#FFFDF8', accent: '#8C5E2A' }] }),

  // ---------- Culture ----------
  T({ id: 'culture-traditionnel', universe: 'culture', code: 'artistic', name: 'Traditionnel', description: 'Motifs géométriques inspirés des tissages, terres chaudes, cartes encadrées.',
    traits: ['Bandeau de motifs', 'Portraits encadrés', 'Podium à médailles'],
    hero: 'split', card: 'frame', podium: 'medals', nav: 'bar', button: 'rounded', deco: 'pattern', mode: 'light',
    colors: { primary: '#B5451B', accent: '#2F6B3A' }, light: { background: '#FBF3E4', surface: '#FFFFFF', text: '#2B1A0F' }, dark: { background: '#1D140D', surface: '#2A1E14', text: '#F7ECDC' },
    fonts: [{ heading: 'Fraunces', body: 'Nunito' }, { heading: 'DM Serif Display', body: 'Work Sans' }, { heading: 'Lora', body: 'Nunito' }],
    heading: { case: 'normal', weight: 700, tracking: '-0.01em', italicAccent: false, scale: 1.05 }, radius: '10px', cardRadius: '10px', space: 1, width: '1160px',
    roles: { title: 'text', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'accent' },
    palettes: [{ name: 'Terre cuite', primary: '#B5451B', surface: '#FFFFFF', accent: '#2F6B3A' }, { name: 'Indigo', primary: '#25407A', surface: '#FFFFFF', accent: '#D08C2B' }, { name: 'Kola', primary: '#8C3B1F', surface: '#FFFAF0', accent: '#E0A100' }] }),
  T({ id: 'culture-contemporain', universe: 'culture', code: 'minimal', name: 'Contemporain', description: 'Galerie d’art actuelle : composition asymétrique, grands aplats, typographie d’exposition.',
    traits: ['Accueil affiche asymétrique', 'Cartes portrait décalées', 'Podium en marches'],
    hero: 'poster', card: 'portrait', podium: 'steps', nav: 'overlay', button: 'sharp', deco: 'none', mode: 'light',
    colors: { primary: '#2D6CDF', accent: '#F25C54' }, light: { background: '#EEEEE9', surface: '#FFFFFF', text: '#151515' }, dark: { background: '#141414', surface: '#1F1F1F', text: '#F0F0EA' },
    fonts: [{ heading: 'Syne', body: 'Work Sans' }, { heading: 'Space Grotesk', body: 'Work Sans' }, { heading: 'Unbounded', body: 'Inter' }],
    heading: { case: 'normal', weight: 800, tracking: '-0.03em', italicAccent: false, scale: 1.1 }, radius: '0px', cardRadius: '0px', space: 1.05, width: '1240px',
    roles: { title: 'text', eyebrow: 'primary', number: 'accent', band: 'primary', rule: 'text' },
    palettes: [{ name: 'Bleu galerie', primary: '#2D6CDF', surface: '#FFFFFF', accent: '#F25C54' }, { name: 'Jaune atelier', primary: '#E9B10A', surface: '#FFFFFF', accent: '#1F4E5F' }, { name: 'Vert menthe', primary: '#0B8A6B', surface: '#FFFFFF', accent: '#FF7A45' }] }),
  T({ id: 'culture-signature', universe: 'culture', code: 'editorial', name: 'Signature', description: 'Soirée culturelle d’exception : photo d’ouverture, portraits en arche, tons chauds.',
    traits: ['Accueil photo plein écran', 'Cartes en arche', 'Podium en arches'],
    hero: 'cover', card: 'arch', podium: 'arches', nav: 'tabs', button: 'pill', deco: 'curve', mode: 'dark',
    colors: { primary: '#D96C3B', accent: '#9CC5A1' }, light: { background: '#F7F1E8', surface: '#FFFFFF', text: '#231C16' }, dark: { background: '#1E1B18', surface: '#2A2622', text: '#F2EBDD' },
    fonts: [{ heading: 'DM Serif Display', body: 'Outfit' }, { heading: 'Fraunces', body: 'Manrope' }, { heading: 'Playfair Display', body: 'Work Sans' }],
    heading: { case: 'normal', weight: 400, tracking: '-0.01em', italicAccent: true, scale: 1.1 }, radius: '999px', cardRadius: '999px 999px 12px 12px', space: 1.15, width: '1120px',
    roles: { title: 'text', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'accent' },
    palettes: [{ name: 'Ocre', primary: '#D96C3B', surface: '#2A2622', accent: '#9CC5A1' }, { name: 'Sauge', primary: '#9CC5A1', surface: '#22261F', accent: '#E9A86B' }, { name: 'Bronze', primary: '#C98B4E', surface: '#272320', accent: '#D8C3A5' }] }),

  // ---------- Événement (concours et cérémonies génériques) ----------
  T({ id: 'evenement-classique', universe: 'evenement', code: 'minimal', name: 'Classique', description: 'Efficace et universel : tout est clair, le vote est à portée de pouce.',
    traits: ['Accueil partagé', 'Cartes portrait', 'Podium à médailles'],
    hero: 'split', card: 'portrait', podium: 'medals', nav: 'bar', button: 'pill', deco: 'none', mode: 'light',
    colors: { primary: '#D71920', accent: '#1F2937' }, light: { background: '#FFFFFF', surface: '#F5F5F3', text: '#18181B' }, dark: { background: '#131316', surface: '#1E1E23', text: '#F4F4F5' },
    fonts: [{ heading: 'Manrope', body: 'Inter' }, { heading: 'Poppins', body: 'Inter' }, { heading: 'Sora', body: 'Manrope' }],
    heading: { case: 'normal', weight: 800, tracking: '-0.025em', italicAccent: false, scale: 1 }, radius: '999px', cardRadius: '16px', space: 1, width: '1180px',
    roles: { title: 'text', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'primary' },
    palettes: [{ name: 'Rouge VOTALLY', primary: '#D71920', surface: '#F5F5F3', accent: '#1F2937' }, { name: 'Bleu', primary: '#1D4ED8', surface: '#F3F6FB', accent: '#F59E0B' }, { name: 'Vert', primary: '#15803D', surface: '#F2F7F3', accent: '#B45309' }] }),
  T({ id: 'evenement-gala', universe: 'evenement', code: 'premium', name: 'Gala', description: 'Cérémonie de récompenses : photo d’ouverture, portraits en arche, podium solennel.',
    traits: ['Accueil photo plein écran', 'Cartes en arche', 'Podium en arches'],
    hero: 'cover', card: 'arch', podium: 'arches', nav: 'tabs', button: 'pill', deco: 'curve', mode: 'dark',
    colors: { primary: '#C9A45C', accent: '#E8D9B0' }, light: { background: '#FAF7F1', surface: '#FFFFFF', text: '#1D1A16' }, dark: { background: '#15120F', surface: '#221D19', text: '#F5EFE6' },
    fonts: [{ heading: 'Cormorant Garamond', body: 'Manrope' }, { heading: 'Playfair Display', body: 'Inter' }, { heading: 'DM Serif Display', body: 'Outfit' }],
    heading: { case: 'normal', weight: 600, tracking: '0', italicAccent: true, scale: 1.12 }, radius: '999px', cardRadius: '999px 999px 12px 12px', space: 1.15, width: '1120px',
    roles: { title: 'text', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'primary' },
    palettes: [{ name: 'Or doux', primary: '#C9A45C', surface: '#221D19', accent: '#E8D9B0' }, { name: 'Rubis', primary: '#C44536', surface: '#231816', accent: '#EBC9A3' }, { name: 'Saphir', primary: '#6C9BD2', surface: '#161D28', accent: '#E7D8B4' }] }),
  T({ id: 'evenement-energie', universe: 'evenement', code: 'dynamic', name: 'Énergie', description: 'Moderne et rythmé : grande affiche, cartes affiches, classement en marches.',
    traits: ['Accueil affiche', 'Cartes affiches', 'Podium en marches'],
    hero: 'poster', card: 'poster', podium: 'steps', nav: 'overlay', button: 'rounded', deco: 'stripes', mode: 'light',
    colors: { primary: '#EA580C', accent: '#0284C7' }, light: { background: '#F4F6F8', surface: '#FFFFFF', text: '#0F172A' }, dark: { background: '#0D1320', surface: '#172033', text: '#F1F5F9' },
    fonts: [{ heading: 'Sora', body: 'Poppins' }, { heading: 'Archivo Black', body: 'Inter' }, { heading: 'Space Grotesk', body: 'Inter' }],
    heading: { case: 'normal', weight: 800, tracking: '-0.03em', italicAccent: false, scale: 1.08 }, radius: '12px', cardRadius: '18px', space: 1, width: '1240px',
    roles: { title: 'text', eyebrow: 'primary', number: 'primary', band: 'primary', rule: 'accent' },
    palettes: [{ name: 'Orange', primary: '#EA580C', surface: '#FFFFFF', accent: '#0284C7' }, { name: 'Turquoise', primary: '#0F9D8A', surface: '#FFFFFF', accent: '#F97316' }, { name: 'Cerise', primary: '#DB2D55', surface: '#FFFFFF', accent: '#1E3A8A' }] }),
];

export const UNIVERSES: Record<UniverseId, { label: string; hint: string }> = {
  beaute: { label: 'Beauté', hint: 'Concours de beauté, élections de miss et de mister' },
  sport: { label: 'Sport', hint: 'Compétitions, tournois, équipes' },
  musique: { label: 'Musique', hint: 'Concerts, festivals, scènes' },
  academique: { label: 'Académique', hint: 'Vie étudiante, élections de bureau, palmarès' },
  culture: { label: 'Culture', hint: 'Talents, arts, associations, patrimoine' },
  evenement: { label: 'Concours et cérémonies', hint: 'Concours, awards et autres événements' },
};

/** Univers d'un événement : type d'événement, puis catégorie de la plateforme pour les types génériques. */
export function universeOf(eventType?: string | null, category?: string | null): UniverseId {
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

export const thematiquesOf = (u: UniverseId) => THEMATIQUES.filter((t) => t.universe === u);

export { DEFAULT_THEME, MAIN_THEMES };
const MAIN_BY_CODE = new Map<string, Thematique>(MAIN_THEMES.map((t) => [t.code, t]));
export const isMainTheme = (t: Thematique) => t.universe === 'tous';

/**
 * Thèmes à montrer à l'organisateur : les quatre thèmes proposés et, si son site utilise encore une ancienne
 * thématique, celle-ci en tête (elle reste disponible tant que le site l'a utilisée). L'ancien Glamour prend la
 * place du nouveau : c'est le même thème.
 */
export function offeredThemes(u: UniverseId, usedCodes: (string | null | undefined)[]): Thematique[] {
  const legacy = [...new Set(usedCodes)].filter((c): c is string => !!c && !MAIN_BY_CODE.has(c)).map((c) => thematiqueFor(u, c));
  const same = legacy.find((t) => t.kit === 'glamour');
  return [...new Set(legacy.filter((t) => t !== same)), ...MAIN_THEMES.map((t) => (t === GLAMOUR && same ? same : t))];
}
/** Palettes proposées : l'ancien Glamour reçoit aussi les palettes ajoutées au thème. */
export const palettesOf = (t: Thematique): Palette[] => (t.kit === 'glamour' ? GLAMOUR.palettes : t.palettes);

/** Thématique d'un site : code de thème enregistré + univers. Un code qui n'appartient pas à l'univers retombe sur la 1re. */
export function thematiqueFor(u: UniverseId, themeCode: string | null | undefined): Thematique {
  const main = themeCode ? MAIN_BY_CODE.get(themeCode) : undefined;
  if (main) return main;
  const list = thematiquesOf(u);
  return list.find((t) => t.code === themeCode) ?? list[0]!;
}

// ---------- Valeurs par défaut des 8 thèmes en base (miroir de db/migrations/027_event_websites.sql) ----------
// Le site publié reçoit le design DÉJÀ fusionné avec ces valeurs : on les reconnaît pour distinguer
// ce que l'organisateur a choisi (conservé) de ce qui vient du thème en base (remplacé par la thématique).
type DbDefaults = { colors: Record<'primary' | 'accent' | 'background' | 'surface' | 'text', string>; fonts: { heading: string; body: string } };
const mainDefaults = (t: Thematique): DbDefaults => ({ colors: { ...t.colors, ...(t.mode === 'dark' ? t.dark : t.light) }, fonts: t.fonts[0]! });
const DB_DEFAULTS: Record<ThemeCode, DbDefaults> = {
  // Thèmes proposés : la migration 043 enregistre les mêmes valeurs que lib/site/themes (test/themes.test.ts le vérifie).
  ...(Object.fromEntries(MAIN_THEMES.map((t) => [t.code, mainDefaults(t)])) as Record<'signature' | 'cinematic' | 'horizon' | 'glamour', DbDefaults>),
  editorial: { colors: { primary: '#B4232A', accent: '#1F2A44', background: '#F6F1E7', surface: '#FFFFFF', text: '#1B1A17' }, fonts: { heading: 'Fraunces', body: 'Lora' } },
  premium: { colors: { primary: '#C9A45C', accent: '#E8D9B0', background: '#0E0D0B', surface: '#191714', text: '#F4EFE6' }, fonts: { heading: 'Cormorant Garamond', body: 'Manrope' } },
  minimal: { colors: { primary: '#111111', accent: '#5B5B5B', background: '#FFFFFF', surface: '#F5F5F4', text: '#111111' }, fonts: { heading: 'Inter', body: 'Inter' } },
  sport: { colors: { primary: '#00C2FF', accent: '#FFD400', background: '#0B1220', surface: '#141E33', text: '#F2F6FF' }, fonts: { heading: 'Bebas Neue', body: 'Barlow' } },
  artistic: { colors: { primary: '#FF4F7B', accent: '#3A2BD8', background: '#FFF4E0', surface: '#FFFFFF', text: '#22163A' }, fonts: { heading: 'Syne', body: 'Work Sans' } },
  institutional: { colors: { primary: '#0B4F8A', accent: '#14866D', background: '#F4F6F9', surface: '#FFFFFF', text: '#14213D' }, fonts: { heading: 'IBM Plex Sans', body: 'IBM Plex Sans' } },
  spotlight: { colors: { primary: '#A855F7', accent: '#22D3EE', background: '#07060D', surface: '#14111F', text: '#F5F3FF' }, fonts: { heading: 'Unbounded', body: 'Outfit' } },
  dynamic: { colors: { primary: '#FF5A1F', accent: '#7C3AED', background: '#FAFAFF', surface: '#FFFFFF', text: '#12122A' }, fonts: { heading: 'Sora', body: 'Poppins' } },
};

type Colors = Design['colors'];
const HEX = /^#[0-9a-f]{6}$/i;
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Choix réels de l'organisateur dans un design (fusionné ou non avec les valeurs du thème en base). */
type LooseDesign = { colors?: Partial<Colors>; fonts?: { heading?: string; body?: string }; backgroundImageKey?: string | null };
export function ownChoices(themeCode: string, design: LooseDesign | undefined): { colors: Partial<Colors>; fonts?: { heading: string; body: string }; backgroundImageKey?: string | null } {
  const db = DB_DEFAULTS[themeCode as ThemeCode];
  const colors: Partial<Colors> = {};
  for (const k of ['primary', 'accent', 'background', 'surface', 'text'] as const) {
    const v = design?.colors?.[k];
    if (typeof v === 'string' && HEX.test(v) && !(db && same(v, db.colors[k]))) colors[k] = v;
  }
  const f = design?.fonts;
  const fonts = f?.heading && f?.body && !(db && f.heading === db.fonts.heading && f.body === db.fonts.body) ? { heading: f.heading, body: f.body } : undefined;
  return { colors, fonts, backgroundImageKey: design?.backgroundImageKey ?? null };
}

const isDarkBg = (bg: string) => contrast(bg, '#000000') < 7;

/**
 * Design final d'un site pour une thématique : les tokens de la thématique, puis les choix de l'organisateur
 * qui restent dans son cadre (couleurs, une des 3 associations de polices, fond uni ou image, clair ou sombre).
 */
export function thematiqueDesign(th: Thematique, chosen: ReturnType<typeof ownChoices>): Design & { mode: 'light' | 'dark' } {
  // Signature, Spotlight et Horizon fixent leur fond et leurs surfaces ; seul l'accent se choisit.
  const own = isMainTheme(th) && th.kit !== 'glamour' ? { ...chosen, colors: { primary: chosen.colors.primary, accent: chosen.colors.accent } as Partial<Colors> } : chosen;
  const bg = own.colors.background;
  const mode: 'light' | 'dark' = bg ? (isDarkBg(bg) ? 'dark' : 'light') : th.mode;
  const tone = mode === 'dark' ? th.dark : th.light;
  const background = bg ?? tone.background;
  const surface = own.colors.surface ?? tone.surface;
  let text = own.colors.text ?? tone.text;
  if (contrast(text, background) < 4.5) text = isDarkBg(background) ? th.dark.text : th.light.text;
  const fonts = own.fonts && th.fonts.some((p) => p.heading === own.fonts!.heading && p.body === own.fonts!.body) ? own.fonts : th.fonts[0]!;
  return {
    mode,
    colors: { primary: own.colors.primary ?? th.colors.primary, accent: own.colors.accent ?? th.colors.accent, background, surface, text },
    fonts,
    textScale: 'normal', headingCase: th.heading.case, radius: 'md', borderWidth: 1, shadow: 'none', spacing: 'normal',
    buttonStyle: 'solid', cardStyle: 'flat', iconStyle: 'line', animation: 'subtle', effects: { grain: false, glow: false, pattern: 'none' },
    width: 'normal', backgroundImageKey: own.backgroundImageKey ?? null,
  };
}

/** Variables CSS propres à la thématique (formes, rythme, typographie, rôles des couleurs). */
export function thematiqueVars(th: Thematique): Record<string, string> {
  const role = (r: ColorRole) => (r === 'primary' ? 'var(--vs-primary)' : r === 'accent' ? 'var(--vs-accent)' : 'var(--vs-text)');
  return {
    '--th-radius': th.radius, '--th-card-radius': th.cardRadius, '--th-space': String(th.space), '--vs-width': th.width,
    '--th-h-weight': String(th.heading.weight), '--th-h-track': th.heading.tracking, '--th-h-scale': String(th.heading.scale),
    '--th-title': role(th.roles.title), '--th-eyebrow': role(th.roles.eyebrow), '--th-number': role(th.roles.number),
    '--th-band': role(th.roles.band), '--th-rule': role(th.roles.rule), ...th.tokens,
  };
}

export function thematiqueClasses(th: Thematique): string {
  return [`th-${th.id}`, th.kit ? `th-kit-${th.kit}` : '', th.kit && th.kit !== 'glamour' ? 'th-v2' : '', `th-u-${th.universe}`, `th-hero-${th.hero}`, `th-card-${th.card}`, `th-podium-${th.podium}`, `th-nav-${th.nav}`,
    `th-btn-${th.button}`, `th-deco-${th.deco}`, th.heading.case === 'upper' ? 'th-upper' : '', th.heading.italicAccent ? 'th-italic' : ''].filter(Boolean).join(' ');
}

// ---------- Opérations de l'éditeur ----------
const STRUCTURE_KEYS = ['textScale', 'headingCase', 'radius', 'borderWidth', 'shadow', 'spacing', 'buttonStyle', 'cardStyle', 'iconStyle', 'animation', 'effects', 'width'] as const;

/** Une couleur d'accent, éclaircie ou foncée juste assez pour rester lisible en petit texte sur tous ces fonds. */
export function readableTone(color: string, ...backgrounds: string[]): string {
  if (!HEX.test(color)) return color;
  const ok = (c: string) => backgrounds.every((b) => contrast(c, b) >= 4.6);
  const target = contrast(backgrounds[0] ?? '#FFFFFF', '#000000') < 7 ? 255 : 0;
  const ch = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let k = 0; k <= 20; k++) {
    const c = '#' + ch.map((v) => Math.round(v + (target - v) * (k / 20)).toString(16).padStart(2, '0')).join('').toUpperCase();
    if (ok(c)) return c;
  }
  return target ? '#FFFFFF' : '#000000';
}

/** Habillage des fenêtres de vote et de billetterie (elles s'ouvrent hors de la page : elles n'héritent de rien). */
export interface SheetSkin { kit: KitId; style: Record<string, string> }
export function sheetSkin(th: Thematique, d: Design): SheetSkin | null {
  if (!th.kit) return null;
  const { background, surface, text, primary } = d.colors;
  const vars = designVars(d) as Record<string, string>;
  return { kit: th.kit, style: {
    '--sk-bg': th.kit === 'horizon' ? surface : background, '--sk-panel': th.kit === 'horizon' ? background : surface, '--sk-text': text,
    '--sk-muted': th.tokens?.['--vs-muted'] ?? `color-mix(in srgb, ${text} 74%, ${background})`,
    '--sk-line': th.tokens?.['--vs-line'] ?? `color-mix(in srgb, ${text} 20%, ${background})`,
    '--sk-primary': primary, '--sk-on': onColor(primary), '--sk-ink': readableTone(primary, background, surface),
    '--sk-error': readableTone('#C62828', background, surface),
    '--sk-font-h': vars['--vs-font-h'] ?? 'inherit', '--sk-font-b': vars['--vs-font-b'] ?? 'inherit',
    '--sk-scheme': contrast(background, '#000000') < 7 ? 'dark' : 'light',
  } };
}

/** Applique une palette d'un thème proposé : la première palette est celle du thème, rien n'est alors enregistré. */
export function applyPalette<D extends { themeCode: string; settings: Settings }>(d: D, th: Thematique, p: Palette): D {
  const design = structuredClone(d.settings.design ?? {}) as Partial<Design>;
  // L'ancien Glamour passe au code « glamour » dès qu'une palette est choisie : même thème, palettes complètes.
  const themeCode = th.kit === 'glamour' ? GLAMOUR.code : d.themeCode;
  if (p === palettesOf(th)[0]) delete design.colors;
  else design.colors = { primary: p.primary, accent: p.accent, surface: p.surface, ...(p.background ? { background: p.background } : {}), ...(p.text ? { text: p.text } : {}) } as Colors;
  return { ...d, themeCode, settings: { ...d.settings, design: design as Settings['design'] } };
}
export const paletteInUse = (th: Thematique, colors: Colors): Palette | null =>
  palettesOf(th).find((p) => same(p.primary, colors.primary) && same(p.accent, colors.accent) && (th.kit !== 'glamour' || same(p.surface, colors.surface))) ?? null;

/**
 * Changer de thématique : nouvelle composition, mêmes contenus. Conservés : logo, images, couleurs principale /
 * secondaire / accent, fond, image de fond, navigation, sections et leur visibilité. Les polices sont gardées si
 * elles font partie des associations de la nouvelle thématique ; le reste du style appartient à la thématique.
 */
export function applyThematique<D extends { themeCode: string; settings: Settings }>(d: D, next: Thematique, prev?: Thematique): D {
  if (isMainTheme(next) || (prev && isMainTheme(prev))) return switchTheme(d, next, prev);
  const design = structuredClone(d.settings.design ?? {}) as Record<string, unknown> & Partial<Design>;
  for (const k of STRUCTURE_KEYS) delete design[k];
  const f = design.fonts as { heading?: string; body?: string } | undefined;
  if (f && !next.fonts.some((p) => p.heading === f.heading && p.body === f.body)) delete design.fonts;
  // Fond, cartes et texte posés par le choix « clair / sombre » de l'ancienne thématique : remplacés par ceux de la nouvelle.
  const c = (design.colors ?? {}) as Partial<Colors>;
  if (prev && c.background) {
    const tone = [prev.light, prev.dark].find((t) => same(t.background, c.background));
    if (tone) {
      const mode = tone === prev.dark ? next.dark : next.light;
      c.background = mode.background;
      if (!c.surface || same(c.surface, tone.surface)) c.surface = mode.surface;
      if (!c.text || same(c.text, tone.text)) c.text = mode.text;
    }
  }
  if (Object.keys(c).length) design.colors = c as Colors; else delete design.colors;
  return { ...d, themeCode: next.code, settings: { ...d.settings, design: design as Settings['design'] } };
}

/**
 * Passage vers (ou depuis) l'un des thèmes proposés. Aucun réglage n'est perdu : l'apparence du thème quitté est
 * gardée dans `settings.looks`, et retrouvée telle quelle si l'organisateur revient à ce thème.
 */
function switchTheme<D extends { themeCode: string; settings: Settings }>(d: D, next: Thematique, prev?: Thematique): D {
  if (d.themeCode === next.code) return d;
  const left = structuredClone(d.settings.design ?? {}) as Partial<Design>;
  const looks = { ...(d.settings.looks ?? {}), [d.themeCode]: left as Settings['design'] };
  const saved = looks[next.code];
  delete looks[next.code];
  let design: Partial<Design> = {};
  if (saved) design = structuredClone(saved) as Partial<Design>;
  else {
    const primary = ownChoices(d.themeCode, left).colors.primary;
    const from = primary && prev ? palettesOf(prev).find((p) => same(p.primary, primary)) : undefined;
    // Palette de l'ancien thème : la palette proche du nouveau. Couleur choisie librement : conservée.
    const near = from?.tone ? palettesOf(next).find((p) => p.tone === from.tone) : undefined;
    if (near && near !== palettesOf(next)[0]) design = { ...(applyPalette({ themeCode: next.code, settings: { design: {}, identity: {}, seo: {}, nav: {} } }, next, near).settings.design as Partial<Design>) };
    else if (primary && !from) design = { colors: { primary } as Colors };
    if (left.backgroundImageKey) design.backgroundImageKey = left.backgroundImageKey;
  }
  return { ...d, themeCode: next.code, settings: { ...d.settings, design: design as Settings['design'], looks } };
}
