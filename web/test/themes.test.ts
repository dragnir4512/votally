import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast } from '../lib/site/model';
import { MAIN_THEMES, UNIVERSES, applyPalette, applyThematique, offeredThemes, palettesOf, thematiqueDesign, thematiqueFor, thematiquesOf, ownChoices, type UniverseId } from '../lib/site/thematiques';
import { paperOf } from '../lib/events-ui';

const doc = (themeCode: string, design: Record<string, unknown> = {}) => ({
  version: 1, themeCode, sections: [{ key: 'accueil', kind: 'hero', isVisible: true, layout: 'default', content: { title: 'Gala' } }],
  settings: { identity: { logoKey: 'logo.webp' }, seo: {}, nav: { sticky: true }, design },
}) as any;

describe('Les quatre thèmes proposés', () => {
  it('la migration 043 enregistre exactement les valeurs du site', () => {
    const sql = readFileSync('../db/migrations/043_main_site_themes.sql', 'utf8');
    for (const t of MAIN_THEMES) {
      const row = sql.split(`('${t.code}', `)[1]!;
      const design = JSON.parse(/'(\{"design".*\})'\)/.exec(row)![1]!.replace(/''/g, "'")).design;
      expect(design.colors, t.code).toEqual({ ...t.colors, ...(t.mode === 'dark' ? t.dark : t.light) });
      expect(design.fonts, t.code).toEqual(t.fonts[0]);
    }
  });

  it('proposés à tous les types ; une ancienne thématique reste visible pour le site qui l’utilise', () => {
    for (const u of Object.keys(UNIVERSES) as UniverseId[]) {
      expect(offeredThemes(u, [null]).map((t) => t.id)).toEqual(['signature', 'spotlight', 'horizon', 'glamour']);
      for (const old of thematiquesOf(u)) {
        const ids = offeredThemes(u, [old.code]).map((t) => t.id);
        expect(ids).toContain(old.id);
        expect(thematiqueFor(u, old.code).id).toBe(old.id);         // rendu inchangé
        if (old.kit === 'glamour') expect(ids).not.toContain('glamour');
      }
    }
  });

  it('chaque palette donne un texte lisible sur le fond et sur les cartes', () => {
    for (const t of MAIN_THEMES) for (const p of palettesOf(t)) {
      const d = applyPalette(doc(t.code), t, p);
      const base = { ...t.colors, ...(t.mode === 'dark' ? t.dark : t.light) };
      const c = thematiqueDesign(t, ownChoices(t.code, { colors: { ...base, ...(d.settings.design.colors ?? {}) }, fonts: t.fonts[0] } as any)).colors;
      expect(contrast(c.text, c.background), `${t.id} ${p.name}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.text, c.surface), `${t.id} ${p.name} cartes`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('Changer de thème sans rien perdre', () => {
  it('aller-retour entre les quatre thèmes et une ancienne thématique : le document redevient identique', () => {
    const design = { colors: { primary: '#0E7C66', accent: '#123456' }, fonts: { heading: 'Playfair Display', body: 'Outfit' }, radius: 'full', backgroundImageKey: 'bg.webp' };
    for (const from of ['premium', 'signature']) {
      const start = thematiqueFor('beaute', from);
      let d = doc(from, design); let prev = start;
      for (const t of MAIN_THEMES) {
        const next = applyThematique(d, t, prev);
        expect(next.sections).toBe(d.sections);
        expect(next.settings.identity).toEqual({ logoKey: 'logo.webp' });
        expect(next.settings.nav).toEqual({ sticky: true });
        d = next; prev = t;
      }
      d = applyThematique(d, start, prev);
      expect(d.themeCode).toBe(from);
      expect(d.settings.design).toEqual(design);
    }
  });

  it('une couleur choisie librement et l’image de fond suivent le nouveau thème', () => {
    const d = applyThematique(doc('signature', { colors: { primary: '#0E7C66' }, backgroundImageKey: 'bg.webp' }), MAIN_THEMES[1]!, MAIN_THEMES[0]!);
    expect(d.settings.design).toEqual({ colors: { primary: '#0E7C66' }, backgroundImageKey: 'bg.webp' });
  });
});

it('papier du bulletin : une couleur par famille d’événements, gris par défaut', () => {
  expect(['beauty_pageant', 'festival', 'sport', 'election', 'awards', 'inconnu', null].map(paperOf)).toEqual(['rose', 'jaune', 'vert', 'bleu', 'gris', 'gris', 'gris']);
});
