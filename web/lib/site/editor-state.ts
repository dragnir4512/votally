// État de l'éditeur de mini-site : document, historique (annuler / rétablir) et opérations pures, testables.
import { newKey, SECTION_PRESETS, type Section, type SectionContent, type Settings } from './model';

export interface Doc { version: number; themeCode: string; settings: Settings; sections: Section[] }
export interface History { past: Doc[]; present: Doc; future: Doc[]; lastTag: string; lastAt: number }

const LIMIT = 100;
export const initHistory = (doc: Doc): History => ({ past: [], present: doc, future: [], lastTag: '', lastAt: 0 });

/**
 * Nouvelle version du document. Les frappes successives dans un même champ (même `tag`, moins d'une seconde)
 * sont regroupées : « Annuler » efface un mot entier, pas une lettre.
 */
export function commit(h: History, next: Doc, tag: string, now = Date.now()): History {
  if (next === h.present) return h;
  const merge = tag !== '' && tag === h.lastTag && now - h.lastAt < 1000;
  return { past: merge ? h.past : [...h.past, h.present].slice(-LIMIT), present: next, future: [], lastTag: tag, lastAt: now };
}
export const canUndo = (h: History) => h.past.length > 0;
export const canRedo = (h: History) => h.future.length > 0;
export function undo(h: History): History {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future], lastTag: '', lastAt: 0 };
}
export function redo(h: History): History {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1), lastTag: '', lastAt: 0 };
}
/** Après un enregistrement : seul le numéro de version change, l'historique est conservé. */
export const withVersion = (h: History, version: number): History => {
  const fix = (d: Doc) => ({ ...d, version });
  return { ...h, past: h.past.map(fix), present: fix(h.present), future: h.future.map(fix) };
};

// ---------- Opérations sur les sections ----------
export function moveSection(d: Doc, from: number, to: number): Doc {
  if (from === to || from < 0 || to < 0 || from >= d.sections.length || to >= d.sections.length) return d;
  const s = [...d.sections];
  const [m] = s.splice(from, 1);
  s.splice(to, 0, m!);
  return { ...d, sections: s };
}

/** Ajoute une section depuis un modèle, juste après `afterIndex` (avant le pied de page par défaut). */
export function addSection(d: Doc, presetId: string, afterIndex?: number, key = newKey(presetId)): { doc: Doc; key: string } {
  const p = SECTION_PRESETS.find((x) => x.id === presetId);
  if (!p) return { doc: d, key: '' };
  const section: Section = { key, kind: p.kind, isVisible: true, layout: 'default', content: structuredClone(p.content ?? {}) };
  const footerAt = d.sections.findIndex((x) => x.kind === 'footer');
  const at = afterIndex !== undefined ? afterIndex + 1 : footerAt >= 0 ? footerAt : d.sections.length;
  const s = [...d.sections];
  s.splice(Math.max(0, Math.min(at, s.length)), 0, section);
  return { doc: { ...d, sections: s }, key };
}

export function duplicateSection(d: Doc, key: string, copyKey?: string): { doc: Doc; key: string } {
  const i = d.sections.findIndex((x) => x.key === key);
  const src = d.sections[i];
  if (!src || src.kind === 'header' || src.kind === 'footer') return { doc: d, key };
  const copy: Section = { ...structuredClone(src), key: copyKey ?? newKey(src.kind) };
  const s = [...d.sections];
  s.splice(i + 1, 0, copy);
  return { doc: { ...d, sections: s }, key: copy.key };
}

export const removeSection = (d: Doc, key: string): Doc => ({ ...d, sections: d.sections.filter((x) => x.key !== key) });
export const patchSection = (d: Doc, key: string, patch: Partial<Section>): Doc =>
  ({ ...d, sections: d.sections.map((x) => (x.key === key ? { ...x, ...patch } : x)) });

/** Modifie un champ du contenu ; une valeur vide supprime le champ (le site reprend alors la donnée de l'événement). */
export function setContent<K extends keyof SectionContent>(d: Doc, key: string, field: K, value: SectionContent[K] | '' | null | undefined): Doc {
  return {
    ...d, sections: d.sections.map((x) => {
      if (x.key !== key) return x;
      const content = { ...x.content };
      if (value === '' || value === null || value === undefined) delete content[field]; else content[field] = value as SectionContent[K];
      return { ...x, content };
    }),
  };
}

/** Appliquer un thème : nouvelle structure visuelle, style remis aux valeurs du thème, contenus et identité conservés. */
export function applyTheme(d: Doc, code: string): Doc {
  return { ...d, themeCode: code, settings: { ...d.settings, design: {} }, sections: d.sections.map((x) => ({ ...x, layout: 'default' })) };
}

/** Modifie un réglage par chemin (ex. ['design','colors','primary']) ; undefined ou '' le supprime. */
export function setSetting(d: Doc, path: string[], value: unknown): Doc {
  const clone = structuredClone(d.settings) as unknown as Record<string, unknown>;
  let cur = clone;
  for (const p of path.slice(0, -1)) { if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {}; cur = cur[p] as Record<string, unknown>; }
  const last = path[path.length - 1]!;
  if (value === undefined || value === '' || value === null) delete cur[last]; else cur[last] = value;
  return { ...d, settings: clone as unknown as Settings };
}

/** Document envoyé à l'API : chaînes vides retirées partout. */
export function cleanDoc(d: Doc): Doc {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) { const c = strip(x); if (c !== '' && c !== undefined && c !== null) o[k] = c; }
      return o;
    }
    return typeof v === 'string' ? v.trim() === '' ? '' : v : v;
  };
  return { ...d, settings: { ...{ design: {}, identity: {}, seo: {}, nav: {} }, ...(strip(d.settings) as Settings) }, sections: d.sections.map((s) => ({ ...s, content: strip(s.content) as SectionContent })) };
}
