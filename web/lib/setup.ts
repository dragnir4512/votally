// Assistant de création par type d'événement (migration 036) : ce que chaque type propose
// (catégories, champs de la fiche candidat, présentation de la page publique, modèle de règlement).
// Les données viennent de l'API (`event_types.setup`) ; ce fichier ne fait que les lire et les mettre en forme.

export type Audience = 'miss' | 'mister' | 'both';
export type Layout = 'portraits' | 'categories' | 'media' | 'list' | 'teams' | 'grid';
export type FieldType = 'text' | 'number' | 'url' | 'textarea';

export interface SetupField { key: string; label: string; type?: FieldType; placeholder?: string; public?: boolean }
export interface SetupCategory { name: string; audience?: 'miss' | 'mister'; preset?: boolean }
export interface EventSetup {
  layout?: Layout;
  audiences?: Partial<Record<Audience, { label: string; participant: { fr: string; fr_pl: string } }>>;
  categories?: SetupCategory[];
  fields?: SetupField[];
  rules?: string;
  resultsDisplay?: 'realtime' | 'on_close' | 'hidden';
  voteType?: 'free' | 'paid' | 'mixed';
}

/** Ordre d'affichage des choix Miss / Mister (l'ordre des clés JSON n'est pas garanti par la base). */
export const AUDIENCE_ORDER: Audience[] = ['miss', 'mister', 'both'];
export const AUDIENCE_HINT: Record<Audience, string> = {
  miss: 'Uniquement des candidates. Un seul classement.',
  mister: 'Uniquement des candidats. Un seul classement.',
  both: 'Deux catégories, deux classements séparés sur la page.',
};

/** Catégories proposées pour un public donné (celles sans public sont toujours proposées). */
export function categoriesFor(setup: EventSetup, audience: Audience | null): SetupCategory[] {
  const list = setup.categories ?? [];
  if (!audience || audience === 'both') return list;
  return list.filter((c) => !c.audience || c.audience === audience);
}

/** Catégories cochées au départ : celles marquées « preset » qui correspondent au public choisi. */
export function presetCategories(setup: EventSetup, audience: Audience | null): string[] {
  return categoriesFor(setup, audience).filter((c) => c.preset).map((c) => c.name);
}

/** Modèle de règlement, avec le nom de l'événement. */
export function rulesFromTemplate(setup: EventSetup, name: string): string {
  return (setup.rules ?? 'Règlement — {nom}\n\n1. Le vote est ouvert en ligne pendant la période annoncée.\n2. Seuls les votes validés sont comptés.\n3. Toute tentative de fraude entraîne l’annulation des votes concernés.')
    .replaceAll('{nom}', name.trim() || 'l’événement');
}

/** Valeurs saisies -> profil enregistré (nombres convertis, champs vides retirés, liens vérifiés). */
export function cleanProfile(fields: SetupField[], values: Record<string, string>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const f of fields) {
    const raw = (values[f.key] ?? '').trim();
    if (!raw) continue;
    if (f.type === 'number') { const n = Number(raw.replace(',', '.')); if (Number.isFinite(n)) out[f.key] = n; continue; }
    if (f.type === 'url' && !/^https?:\/\//i.test(raw)) { out[f.key] = `https://${raw}`; continue; }
    out[f.key] = raw.slice(0, 1000);
  }
  return out;
}

/** Profil enregistré -> lignes « Libellé : valeur » à afficher (ordre du type, liens exclus). */
export function profileFacts(fields: { key: string; label: string; type?: string }[] | undefined, profile: Record<string, unknown> | null | undefined) {
  if (!fields || !profile) return [];
  return fields.filter((f) => f.type !== 'url' && profile[f.key] != null && String(profile[f.key]).trim() !== '')
    .map((f) => ({ key: f.key, label: f.label, value: f.key === 'age' ? `${profile[f.key]} ans` : String(profile[f.key]) }));
}

/** Lien d'écoute ou de vidéo d'un candidat, uniquement s'il est en HTTP(S). */
export function mediaLink(profile: Record<string, unknown> | null | undefined): string | null {
  const v = profile?.mediaUrl;
  return typeof v === 'string' && /^https?:\/\//i.test(v) ? v : null;
}
