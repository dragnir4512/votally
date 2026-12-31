import { describe, expect, it } from 'vitest';
import { lookVars } from '../components/site/SiteRenderer';
import { contrast } from '../lib/site/model';
import { THEMATIQUES, thematiqueDesign } from '../lib/site/thematiques';

// Quelle que soit la couleur choisie par l'organisateur, liens et petits textes colorés restent lisibles sur les 22 designs.
describe('mini-sites : textes lisibles avec toutes les couleurs', () => {
  for (const th of THEMATIQUES) it(th.name, () => {
    for (const primary of [undefined, '#FFE600', '#101010', '#D71920', '#7FD4FF']) {
      const d = thematiqueDesign(th, { colors: primary ? { primary, accent: primary } : {} } as Parameters<typeof thematiqueDesign>[1]);
      const v = lookVars(th, d);
      for (const k of th.kit ? ['--vs-link'] : ['--vs-link', '--th-eyebrow', '--th-number']) {
        const c = v[k]!.startsWith('#') ? v[k]! : d.colors.text;
        expect(contrast(c, d.colors.background), `${k} ${primary}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
