// Classements par catégorie (espace organisateur).
// Règle VOTALLY : dès qu'un événement a au moins deux catégories (awards, Miss / Mister, catégories musicales,
// disciplines sportives…), chaque catégorie a son propre classement. Un classement unique toutes catégories
// confondues n'a pas de sens (on ne compare pas « Meilleur artiste » et « Meilleur clip »), il n'est donc pas montré.
// Avec zéro ou une seule catégorie, le classement général s'applique.

export interface CategoryRow { candidateId: string; rank: number; validVotes: number; number: number; categoryId?: string | null; categoryName?: string | null; categorySortOrder?: number | null; categoryRank?: number | string | null }
export interface RankGroup<R> { key: string; name: string | null; rows: R[]; total: number }

export function rankGroups<R extends CategoryRow>(rows: R[]): { byCategory: boolean; groups: RankGroup<R>[] } {
  const named = new Set(rows.map((r) => r.categoryId).filter(Boolean));
  if (named.size < 2) return { byCategory: false, groups: [{ key: 'all', name: null, rows, total: rows.reduce((s, r) => s + r.validVotes, 0) }] };
  const map = new Map<string, { name: string | null; sort: number; rows: R[] }>();
  for (const r of rows) {
    const key = r.categoryId ?? 'none';
    if (!map.has(key)) map.set(key, { name: r.categoryId ? r.categoryName ?? 'Catégorie' : 'Sans catégorie', sort: r.categoryId ? r.categorySortOrder ?? 1e9 : 2e9, rows: [] });
    map.get(key)!.rows.push(r);
  }
  const groups = [...map.entries()]
    .sort(([, a], [, b]) => a.sort - b.sort || String(a.name).localeCompare(String(b.name), 'fr'))
    .map(([key, g]) => {
      const sorted = g.rows.map((r) => ({ ...r, rank: Number(r.categoryRank ?? r.rank) }))
        .sort((a, b) => a.rank - b.rank || a.number - b.number);
      return { key, name: g.name, rows: sorted, total: sorted.reduce((s, r) => s + r.validVotes, 0) };
    });
  return { byCategory: true, groups };
}
