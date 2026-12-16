import { describe, expect, it } from 'vitest';
import { categoriesFor, cleanProfile, mediaLink, presetCategories, profileFacts, rulesFromTemplate, type EventSetup } from '../lib/setup';

const beauty: EventSetup = {
  categories: [
    { name: 'Miss', audience: 'miss', preset: true }, { name: 'Mister', audience: 'mister', preset: true },
    { name: 'Miss Photogénie', audience: 'miss' }, { name: 'Prix du public' },
  ],
  fields: [{ key: 'age', label: 'Âge', type: 'number' }, { key: 'city', label: 'Ville' }, { key: 'mediaUrl', label: 'Vidéo', type: 'url' }],
  rules: 'Règlement — {nom}',
};

describe('Assistant de création par type', () => {
  it('Miss seulement : ne propose ni ne coche les catégories Mister', () => {
    expect(categoriesFor(beauty, 'miss').map((c) => c.name)).toEqual(['Miss', 'Miss Photogénie', 'Prix du public']);
    expect(presetCategories(beauty, 'miss')).toEqual(['Miss']);
    expect(presetCategories(beauty, 'mister')).toEqual(['Mister']);
    expect(presetCategories(beauty, 'both')).toEqual(['Miss', 'Mister']);
  });

  it('pré-remplit le règlement avec le nom de l’événement', () => {
    expect(rulesFromTemplate(beauty, 'Miss Campus 2027')).toBe('Règlement — Miss Campus 2027');
    expect(rulesFromTemplate({}, 'Gala')).toContain('Gala');
  });

  it('nettoie la fiche candidat : nombres, liens, champs vides', () => {
    expect(cleanProfile(beauty.fields!, { age: ' 22 ', city: '', mediaUrl: 'youtube.com/watch?v=1', other: 'x' }))
      .toEqual({ age: 22, mediaUrl: 'https://youtube.com/watch?v=1' });
  });

  it('affiche les détails publics sans les liens, et le lien seulement s’il est en HTTP(S)', () => {
    expect(profileFacts(beauty.fields, { age: 22, city: 'Douala', mediaUrl: 'https://a.b' })).toEqual([
      { key: 'age', label: 'Âge', value: '22 ans' }, { key: 'city', label: 'Ville', value: 'Douala' }]);
    expect(mediaLink({ mediaUrl: 'javascript:alert(1)' })).toBeNull();
    expect(mediaLink({ mediaUrl: 'https://youtu.be/x' })).toBe('https://youtu.be/x');
  });
});
