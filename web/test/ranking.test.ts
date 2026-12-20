import { describe, expect, it } from 'vitest';
import { groupsFromApi, groupsFromRows, isByCategory } from '../lib/ranking';

// Demande du 18/12/2026 : plusieurs catégories = un classement par catégorie, jamais de classement unique.
describe('classements par catégorie', () => {
  const row = (name: string, rank: number, categoryId: string | null, categoryRank: number, sort = 0) =>
    ({ name, number: rank, rank, categoryId, categoryName: categoryId ? `Cat ${categoryId}` : null, categorySortOrder: sort, categoryRank, validVotes: 10 - rank });

  it('deux catégories ou plus : par catégorie, rangs de la catégorie, sans-catégorie à la fin', () => {
    const groups = groupsFromRows([row('A1', 1, 'a', 1, 0), row('B1', 2, 'b', 1, 1), row('A2', 3, 'a', 2, 0), row('Z', 4, null, 1)]);
    expect(isByCategory(groups)).toBe(true);
    expect(groups.map((g) => g.name)).toEqual(['Cat a', 'Cat b', 'Autres participants']);
    expect(groups[1]!.results.map((r) => [r.name, r.rank])).toEqual([['B1', 1]]);
    expect(groups[0]!.results.map((r) => r.rank)).toEqual([1, 2]);
  });

  it('une seule catégorie (ou aucune) : classement unique', () => {
    expect(isByCategory(groupsFromRows([row('A1', 1, 'a', 1), row('Z', 2, null, 1)]))).toBe(false);
    expect(isByCategory(groupsFromRows([row('Z', 1, null, 1)]))).toBe(false);
  });

  it('groupes de l’API publique : rang de catégorie appliqué, groupes vides ignorés', () => {
    const groups = groupsFromApi([
      { categoryId: 'm', categoryName: 'Miss', results: [{ rank: 3, categoryRank: 1 }] },
      { categoryId: 'x', categoryName: 'Vide', results: [] },
      { categoryId: 'p', categoryName: 'Mister', results: [{ rank: 1, categoryRank: 1 }] },
    ]);
    expect(groups.map((g) => [g.name, g.results[0]!.rank])).toEqual([['Miss', 1], ['Mister', 1]]);
    expect(isByCategory(groups)).toBe(true);
  });
});
