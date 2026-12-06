import { describe, expect, it } from 'vitest';
import { contrast } from '../lib/site/model';
import { THEMATIQUES, UNIVERSES, applyThematique, ownChoices, thematiqueDesign, thematiqueFor, thematiquesOf, universeOf, type UniverseId } from '../lib/site/thematiques';

// Refonte visuelle — 3 thématiques par univers, stockées dans le code de thème existant (aucun champ nouveau).

const CODES = ['editorial', 'premium', 'minimal', 'sport', 'artistic', 'institutional', 'spotlight', 'dynamic'];

describe('Univers et thématiques', () => {
  it('chaque univers propose exactement 3 thématiques distinctes, sur des codes de thème existants', () => {
    for (const u of Object.keys(UNIVERSES) as UniverseId[]) {
      const list = thematiquesOf(u);
      expect(list).toHaveLength(3);
      expect(new Set(list.map((t) => t.code)).size).toBe(3);                    // un code par thématique dans l'univers
      for (const t of list) expect(CODES).toContain(t.code);
      // Les 3 compositions diffèrent vraiment : hero, cartes, podium et navigation.
      for (const k of ['hero', 'card', 'podium', 'nav'] as const) expect(new Set(list.map((t) => t[k])).size).toBeGreaterThan(1);
    }
    expect(new Set(THEMATIQUES.map((t) => t.id)).size).toBe(THEMATIQUES.length);
  });

  it('type d’événement, puis catégorie de la plateforme', () => {
    expect(universeOf('beauty_pageant', 'autre')).toBe('beaute');
    expect(universeOf('festival')).toBe('musique');
    expect(universeOf('election')).toBe('academique');
    expect(universeOf('awards', 'musique')).toBe('musique');
    expect(universeOf('talent_show')).toBe('culture');
    expect(universeOf('contest', 'education')).toBe('academique');
    expect(universeOf(undefined, undefined)).toBe('evenement');
  });

  it('un code de thème hors univers retombe sur la première thématique', () => {
    expect(thematiqueFor('sport', 'sport').id).toBe('sport-competition');
    expect(thematiqueFor('sport', 'artistic').id).toBe('sport-classique');
  });

  it('palettes recommandées et textes par défaut lisibles (contraste ≥ 4,5)', () => {
    for (const t of THEMATIQUES) {
      expect(t.palettes).toHaveLength(3);
      expect(contrast(t.light.text, t.light.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.dark.text, t.dark.background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('Choix de l’organisateur', () => {
  it('reconnaît les valeurs par défaut du thème en base et ne garde que les vrais choix', () => {
    const merged = { colors: { primary: '#B4232A', accent: '#123456', background: '#F6F1E7', surface: '#FFFFFF', text: '#1B1A17' }, fonts: { heading: 'Fraunces', body: 'Lora' } };
    const own = ownChoices('editorial', merged);
    expect(own.colors).toEqual({ accent: '#123456' });
    expect(own.fonts).toBeUndefined();
  });

  it('design final : couleur de l’organisateur, mode déduit du fond, texte corrigé si illisible, polices hors cadre ignorées', () => {
    const th = thematiqueFor('beaute', 'premium');
    const d = thematiqueDesign(th, { colors: { primary: '#0E7C66', background: '#FFFFFF', text: '#FAFAFA' }, fonts: { heading: 'Comic', body: 'Comic' } });
    expect(d.colors.primary).toBe('#0E7C66');
    expect(d.mode).toBe('light');
    expect(contrast(d.colors.text, d.colors.background)).toBeGreaterThanOrEqual(4.5);
    expect(d.fonts).toEqual(th.fonts[0]);
  });

  it('changer de thématique garde contenus, couleurs et image ; adapte le fond clair/sombre ; retire la structure', () => {
    const prev = thematiqueFor('beaute', 'minimal');
    const next = thematiqueFor('beaute', 'premium');
    const sections = [{ key: 'accueil', kind: 'hero', isVisible: true, layout: 'default', content: { title: 'Gala' } }];
    const doc = { version: 3, themeCode: prev.code, sections, settings: { identity: { logoKey: 'logo.webp' }, seo: {}, nav: { sticky: false },
      design: { radius: 'full', colors: { primary: '#0E7C66', background: prev.dark.background, surface: prev.dark.surface, text: prev.dark.text }, backgroundImageKey: 'bg.webp' } } } as any;
    const out = applyThematique(doc, next, prev);
    expect(out.themeCode).toBe('premium');
    expect(out.sections).toBe(sections);
    expect(out.settings.identity.logoKey).toBe('logo.webp');
    expect(out.settings.nav.sticky).toBe(false);
    expect(out.settings.design.radius).toBeUndefined();
    expect(out.settings.design.backgroundImageKey).toBe('bg.webp');
    expect(out.settings.design.colors).toEqual({ primary: '#0E7C66', background: next.dark.background, surface: next.dark.surface, text: next.dark.text });
    expect(doc.settings.design.radius).toBe('full');                                // document d'origine intact
  });
});
