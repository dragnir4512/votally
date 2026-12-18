/**
 * Classements par catégorie (demande de Dorcas, 18/12/2026).
 *
 * Règle unique, appliquée partout (mini-site, page publique sans mini-site, espace organisateur, export) :
 * dès qu'un événement a au moins deux catégories qui contiennent des participants (Miss / Mister, awards,
 * postes d'une élection…), chaque catégorie a son propre classement et il n'y a plus de classement unique :
 * comparer une Miss à un Mister, ou le « Meilleur artiste » au « Meilleur DJ », n'a pas de sens.
 * Les participants sans catégorie forment alors leur propre groupe. Avec une seule catégorie (ou aucune),
 * le classement reste unique.
 */
export interface RankGroup<R> { key: string; categoryId: string | null; name: string; results: R[] }

export const NO_CATEGORY_LABEL = 'Autres participants';

type ApiGroup<R> = { categoryId: string | null; categoryName: string | null; results: R[] };

/** Groupes renvoyés par l'API publique (`byCategory`), rangs de catégorie appliqués, groupes vides retirés. */
export function groupsFromApi<R extends { rank: number; categoryRank?: number }>(byCategory: ApiGroup<R>[] | undefined): RankGroup<R>[] {
  return (byCategory ?? []).filter((g) => g.results.length > 0).map((g) => ({
    key: g.categoryId ?? 'none', categoryId: g.categoryId, name: g.categoryName ?? NO_CATEGORY_LABEL,
    results: g.results.map((x) => ({ ...x, rank: x.categoryRank ?? x.rank })),
  }));
}

type FlatRow = { rank: number; number: number; categoryId?: string | null; categoryName?: string | null; categorySortOrder?: number | null; categoryRank?: number | null };

/** Même regroupement à partir d'une liste à plat (classement de l'espace organisateur). */
export function groupsFromRows<R extends FlatRow>(rows: R[]): RankGroup<R>[] {
  const map = new Map<string, { g: RankGroup<R>; sort: number }>();
  for (const r of rows) {
    const key = r.categoryId ?? 'none';
    if (!map.has(key)) map.set(key, { g: { key, categoryId: r.categoryId ?? null, name: r.categoryName ?? NO_CATEGORY_LABEL, results: [] }, sort: r.categoryId ? r.categorySortOrder ?? 0 : Number.MAX_SAFE_INTEGER });
    map.get(key)!.g.results.push({ ...r, rank: r.categoryRank ?? r.rank });
  }
  return [...map.values()].sort((a, b) => a.sort - b.sort || a.g.name.localeCompare(b.g.name, 'fr'))
    .map(({ g }) => ({ ...g, results: [...g.results].sort((a, b) => a.rank - b.rank || a.number - b.number) }));
}

/** Vrai quand le classement doit être donné catégorie par catégorie. */
export const isByCategory = (groups: { categoryId: string | null; results: unknown[] }[]) =>
  groups.filter((g) => g.categoryId && g.results.length > 0).length >= 2;
