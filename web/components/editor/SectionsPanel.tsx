'use client';
import { useState } from 'react';
import { KIND_LABEL, LAYOUT_LABEL, LAYOUTS, newKey, SECTION_PRESETS, type Section, type SectionContent, type SectionItem, type SectionKind, type SiteData } from '../../lib/site/model';
import { addSection, duplicateSection, moveSection, patchSection, removeSection, setContent, type Doc } from '../../lib/site/editor-state';
import { ImageField, type Change, type Upload } from './SiteEditor';

const LINK_TARGETS: [string, string][] = [['vote', 'Voter (participants)'], ['ranking', 'Classement'], ['tickets', 'Billetterie'], ['rules', 'Règlement'], ['about', 'Présentation']];
const KIND_ICON: Partial<Record<SectionKind, string>> = { header: '▔', footer: '▁', hero: '★', participants: '☺', ranking: '🏆', gallery: '▦', videos: '▶', faq: '?', tickets: '🎟', contact: '✉', schedule: '◷', partners: '◎', countdown: '⏱', stats: '#', cta: '↗', custom: '¶', about: 'i', categories: '◫', results: '🏅' };

/** Sections dont la composition est fixée par la thématique (accueil, cartes, podium, en-tête). */
const THEMATIQUE_KINDS: SectionKind[] = ['hero', 'participants', 'ranking', 'results', 'header'];

type Props = { doc: Doc; change: Change; selected: string | null; setSelected: (k: string | null) => void; upload: Upload; data: SiteData; canEdit: boolean; themeLayouts: Partial<Record<SectionKind, string>> };

export default function SectionsPanel({ doc, change, selected, setSelected, upload, data, canEdit, themeLayouts }: Props) {
  const [adding, setAdding] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const section = doc.sections.find((s) => s.key === selected);

  if (section) return <Inspector key={section.key} s={section} doc={doc} change={change} back={() => setSelected(null)} upload={upload} data={data} canEdit={canEdit} themeLayout={themeLayouts[section.kind]} />;

  return (
    <div className="se-sections">
      <p className="se-intro">Glissez pour réorganiser, cliquez pour modifier. Les champs laissés vides se remplissent avec les données de l’événement.</p>
      <ol className="se-list">
        {doc.sections.map((s, i) => (
          <li key={s.key} className={`${!s.isVisible ? 'is-hidden' : ''}${over === i && drag !== null && drag !== i ? ' is-over' : ''}`}
            draggable={canEdit} onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { setDrag(null); setOver(null); }}
            onDragOver={(e) => { if (drag !== null) { e.preventDefault(); setOver(i); } }}
            onDrop={(e) => { e.preventDefault(); if (drag !== null) change((d) => moveSection(d, drag, i)); setDrag(null); setOver(null); }}>
            <span className="se-grip" aria-hidden>⋮⋮</span>
            <button type="button" className="se-item" onClick={() => setSelected(s.key)}>
              <span className="se-kind-icon" aria-hidden>{KIND_ICON[s.kind] ?? '•'}</span>
              <span><b>{s.content.title || KIND_LABEL[s.kind]}</b><small>{KIND_LABEL[s.kind]} · {LAYOUT_LABEL[s.layout === 'default' ? (themeLayouts[s.kind] ?? LAYOUTS[s.kind][0]!) : s.layout]}</small></span>
            </button>
            {canEdit && <span className="se-item-actions">
              <button type="button" onClick={() => change((d) => moveSection(d, i, i - 1))} disabled={i === 0} aria-label={`Monter ${KIND_LABEL[s.kind]}`}>↑</button>
              <button type="button" onClick={() => change((d) => moveSection(d, i, i + 1))} disabled={i === doc.sections.length - 1} aria-label={`Descendre ${KIND_LABEL[s.kind]}`}>↓</button>
              <button type="button" onClick={() => change((d) => patchSection(d, s.key, { isVisible: !s.isVisible }))} aria-label={s.isVisible ? 'Masquer' : 'Afficher'} title={s.isVisible ? 'Masquer' : 'Afficher'}>{s.isVisible ? '◉' : '○'}</button>
            </span>}
          </li>
        ))}
      </ol>
      {canEdit && (adding ? (
        <div className="se-presets">
          <div className="se-presets-head"><b>Ajouter une section</b><button type="button" className="btn btn-link sm" onClick={() => setAdding(false)}>Fermer</button></div>
          <ul>
            {SECTION_PRESETS.map((p) => <li key={p.id}><button type="button" onClick={() => { const key = newKey(p.id); change((d) => addSection(d, p.id, undefined, key).doc); setAdding(false); setSelected(key); }}>
              <span className="se-kind-icon" aria-hidden>{KIND_ICON[p.kind] ?? '•'}</span><span><b>{p.label}</b><small>{p.hint}</small></span></button></li>)}
            {!doc.sections.some((s) => s.kind === 'header') && <li><button type="button" onClick={() => change((d) => ({ ...d, sections: [{ key: 'en-tete', kind: 'header', isVisible: true, layout: 'default', content: {} }, ...d.sections] }))}><span className="se-kind-icon">▔</span><span><b>En-tête</b><small>Logo et menu</small></span></button></li>}
            {!doc.sections.some((s) => s.kind === 'footer') && <li><button type="button" onClick={() => change((d) => ({ ...d, sections: [...d.sections, { key: 'pied-de-page', kind: 'footer', isVisible: true, layout: 'default', content: {} }] }))}><span className="se-kind-icon">▁</span><span><b>Pied de page</b><small>Liens et mentions</small></span></button></li>}
          </ul>
        </div>
      ) : <button type="button" className="btn btn-primary block" onClick={() => setAdding(true)}>+ Ajouter une section</button>)}
    </div>
  );
}

function Text({ label, value, onChange, placeholder, area, max, disabled }: { label: string; value: string | null | undefined; onChange: (v: string) => void; placeholder?: string | null; area?: boolean; max: number; disabled: boolean }) {
  return (
    <label className="se-field"><span className="se-label">{label}</span>
      {area ? <textarea className="input" rows={4} value={value ?? ''} maxLength={max} placeholder={placeholder ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
        : <input className="input" value={value ?? ''} maxLength={max} placeholder={placeholder ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} />}
    </label>
  );
}

function LinkField({ label, value, onChange, sections, disabled }: { label: string; value: string | null | undefined; onChange: (v: string) => void; sections: Section[]; disabled: boolean }) {
  const isPreset = !value || LINK_TARGETS.some(([k]) => k === value) || value.startsWith('#');
  const [custom, setCustom] = useState(!isPreset);
  return (
    <div className="se-field"><span className="se-label">{label}</span>
      <select className="input" value={custom ? '__custom' : value ?? ''} disabled={disabled} onChange={(e) => { if (e.target.value === '__custom') { setCustom(true); onChange('https://'); } else { setCustom(false); onChange(e.target.value); } }}>
        <option value="">Automatique</option>
        {LINK_TARGETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        <optgroup label="Aller à une section">{sections.filter((s) => s.kind !== 'header').map((s) => <option key={s.key} value={`#${s.key}`}>{s.content.title || KIND_LABEL[s.kind]}</option>)}</optgroup>
        <option value="__custom">Lien externe…</option>
      </select>
      {custom && <input className="input" type="url" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="https://…" disabled={disabled} />}
    </div>
  );
}

function Toggle({ label, on, set, disabled }: { label: string; on: boolean; set: (v: boolean) => void; disabled: boolean }) {
  return <label className="se-toggle"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} disabled={disabled} /><span>{label}</span></label>;
}

type ItemField = { f: keyof SectionItem; label: string; area?: boolean; max: number; image?: boolean; link?: boolean };
const ITEM_FIELDS: Partial<Record<SectionKind, { noun: string; fields: ItemField[]; blank: SectionItem }>> = {
  schedule: { noun: 'moment', blank: { title: 'Nouveau moment' }, fields: [{ f: 'date', label: 'Jour', max: 60 }, { f: 'time', label: 'Heure', max: 60 }, { f: 'title', label: 'Titre', max: 160 }, { f: 'text', label: 'Détails', area: true, max: 2000 }, { f: 'location', label: 'Lieu', max: 160 }] },
  faq: { noun: 'question', blank: { title: 'Nouvelle question', text: '' }, fields: [{ f: 'title', label: 'Question', max: 160 }, { f: 'text', label: 'Réponse', area: true, max: 2000 }] },
  partners: { noun: 'partenaire', blank: { title: 'Partenaire' }, fields: [{ f: 'title', label: 'Nom', max: 160 }, { f: 'imageKey', label: 'Logo', image: true, max: 0 }, { f: 'href', label: 'Site web', link: true, max: 500 }, { f: 'text', label: 'Description (disposition Cartes)', area: true, max: 2000 }] },
  stats: { noun: 'chiffre', blank: { value: '100', label: 'Participants' }, fields: [{ f: 'value', label: 'Valeur', max: 40 }, { f: 'label', label: 'Libellé', max: 80 }] },
  contact: { noun: 'coordonnée', blank: { label: 'WhatsApp', text: '' }, fields: [{ f: 'label', label: 'Libellé', max: 80 }, { f: 'text', label: 'Valeur', max: 2000 }, { f: 'href', label: 'Lien (https, mailto:, tel:)', link: true, max: 500 }] },
};

function Items({ s, change, upload, canEdit }: { s: Section; change: Change; upload: Upload; canEdit: boolean }) {
  const def = ITEM_FIELDS[s.kind]; if (!def) return null;
  const items = s.content.items ?? [];
  const set = (next: SectionItem[], tag: string) => change((d) => setContent(d, s.key, 'items', next), tag);
  return (
    <fieldset className="se-group"><legend>{def.noun[0]!.toUpperCase() + def.noun.slice(1)}s ({items.length})</legend>
      {items.map((it, i) => (
        <details key={i} className="se-itemcard" open={items.length <= 2}>
          <summary>{it.title || it.label || it.value || `${def.noun} ${i + 1}`}</summary>
          {def.fields.map((f) => f.image
            ? <ImageField key={f.f} label={f.label} value={it.imageKey} upload={upload} canEdit={canEdit} onChange={(k) => set(items.map((x, j) => (j === i ? { ...x, imageKey: k } : x)), '')} />
            : <Text key={f.f} label={f.label} area={f.area} max={f.max} value={it[f.f] as string | undefined} disabled={!canEdit} onChange={(v) => set(items.map((x, j) => (j === i ? { ...x, [f.f]: v } : x)), `item-${s.key}-${i}-${f.f}`)} />)}
          {canEdit && <div className="se-row">
            <button type="button" className="btn btn-link sm" disabled={i === 0} onClick={() => { const n = [...items]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; set(n, ''); }}>↑ Monter</button>
            <button type="button" className="btn btn-link sm danger" onClick={() => set(items.filter((_, j) => j !== i), '')}>Supprimer</button>
          </div>}
        </details>
      ))}
      {canEdit && items.length < 60 && <button type="button" className="btn btn-ghost sm" onClick={() => set([...items, { ...def.blank }], '')}>+ Ajouter un {def.noun}</button>}
    </fieldset>
  );
}

function Inspector({ s, doc, change, back, upload, data, canEdit, themeLayout }: { s: Section; doc: Doc; change: Change; back: () => void; upload: Upload; data: SiteData; canEdit: boolean; themeLayout?: string }) {
  const c = s.content; const show = c.show ?? {};
  const set = <K extends keyof SectionContent>(f: K, v: SectionContent[K] | '' | null, tag = `${s.key}-${String(f)}`) => change((d) => setContent(d, s.key, f, v), tag);
  const setShow = (k: string, v: boolean) => set('show', { ...show, [k]: v }, '');
  const sc = (data.contest.siteContent ?? {}) as Record<string, string | undefined>;
  const disabled = !canEdit;
  const kindsInEvent = [...new Set(data.candidates.map((x) => x.kind ?? 'candidate'))];
  const isFrame = s.kind === 'header' || s.kind === 'footer';
  return (
    <div className="se-inspector">
      <button type="button" className="se-back-link" onClick={back}>← Toutes les sections</button>
      <h3>{KIND_LABEL[s.kind]}</h3>

      {THEMATIQUE_KINDS.includes(s.kind) ? <p className="se-hint">La composition de cette section vient de la thématique (onglet <b>Thématique</b>).</p> : <div className="se-field"><span className="se-label">Disposition</span>
        <div className="se-seg se-seg-wrap" role="radiogroup" aria-label="Disposition">
          {['default', ...LAYOUTS[s.kind]].map((l) => <button key={l} type="button" role="radio" aria-checked={s.layout === l} disabled={disabled} onClick={() => change((d) => patchSection(d, s.key, { layout: l }))}>{l === 'default' ? `Du thème (${LAYOUT_LABEL[themeLayout ?? LAYOUTS[s.kind][0]!]})` : LAYOUT_LABEL[l] ?? l}</button>)}
        </div>
      </div>}

      {!isFrame && <>
        <Text label="Sur-titre" value={c.eyebrow} max={80} disabled={disabled} onChange={(v) => set('eyebrow', v)} placeholder="Automatique" />
        <Text label="Titre" value={c.title} max={160} disabled={disabled} onChange={(v) => set('title', v)} placeholder={s.kind === 'hero' ? data.contest.name : 'Automatique'} />
        {s.kind !== 'stats' && <Text label="Sous-titre" value={c.subtitle} max={400} area={s.kind === 'hero'} disabled={disabled} onChange={(v) => set('subtitle', v)} placeholder={s.kind === 'hero' ? (sc.tagline ?? data.contest.description ?? '') : 'Automatique'} />}
      </>}

      {(s.kind === 'about' || s.kind === 'custom' || s.kind === 'footer') && <Text label={s.kind === 'footer' ? 'Texte du pied de page' : 'Texte'} area value={c.body} max={8000} disabled={disabled} onChange={(v) => set('body', v)}
        placeholder={s.kind === 'about' ? (sc.concept ?? data.contest.description ?? 'Description de l’événement') : s.kind === 'footer' ? (data.contest.organizerName ? `Organisé par ${data.contest.organizerName}` : '') : ''} />}

      {(s.kind === 'hero' || s.kind === 'custom') && <ImageField label={s.kind === 'hero' ? 'Image du hero' : 'Image'} value={c.imageKey} upload={upload} canEdit={canEdit} onChange={(k) => set('imageKey', k, '')}
        hint={s.kind === 'hero' ? 'Vide : la bannière de l’événement est utilisée.' : undefined} />}
      {s.kind === 'hero' && <>
        <label className="se-field"><span className="se-label">Assombrir l’image : {c.overlay ?? 50} %</span><input type="range" min={0} max={90} step={5} value={c.overlay ?? 50} disabled={disabled} onChange={(e) => set('overlay', Number(e.target.value), `${s.key}-overlay`)} /></label>
        <Text label="Bouton principal" value={c.ctaLabel} max={60} disabled={disabled} onChange={(v) => set('ctaLabel', v)} placeholder="Voter maintenant" />
        <LinkField label="Lien du bouton principal" value={c.ctaHref} sections={doc.sections} disabled={disabled} onChange={(v) => set('ctaHref', v)} />
        <Toggle label="Bouton secondaire" on={show.secondary !== false} set={(v) => setShow('secondary', v)} disabled={disabled} />
        {show.secondary !== false && <>
          <Text label="Texte du bouton secondaire" value={c.secondaryLabel} max={60} disabled={disabled} onChange={(v) => set('secondaryLabel', v)} placeholder="Automatique" />
          <LinkField label="Lien du bouton secondaire" value={c.secondaryHref} sections={doc.sections} disabled={disabled} onChange={(v) => set('secondaryHref', v)} />
        </>}
        <Toggle label="Afficher les chiffres (participants, prix, dates)" on={show.stats !== false} set={(v) => setShow('stats', v)} disabled={disabled} />
      </>}
      {(s.kind === 'custom' || s.kind === 'cta') && <>
        <Text label="Bouton" value={c.ctaLabel} max={60} disabled={disabled} onChange={(v) => set('ctaLabel', v)} placeholder={s.kind === 'cta' ? 'Vide : boutons de partage' : 'Aucun bouton'} />
        {c.ctaLabel && <LinkField label="Lien du bouton" value={c.ctaHref} sections={doc.sections} disabled={disabled} onChange={(v) => set('ctaHref', v)} />}
      </>}
      {s.kind === 'about' && <Toggle label="Afficher un extrait du règlement" on={show.rules !== false} set={(v) => setShow('rules', v)} disabled={disabled} />}

      {s.kind === 'participants' && <fieldset className="se-group"><legend>Participants affichés</legend>
        <label className="se-field"><span className="se-label">Type</span>
          <select className="input" value={c.filterKind ?? 'all'} disabled={disabled} onChange={(e) => set('filterKind', e.target.value === 'all' ? '' : e.target.value, '')}>
            <option value="all">Tous</option>{['candidate', 'person', 'team', 'group', 'artist', 'project', 'artwork', 'participant', 'list', 'other'].map((k) => <option key={k} value={k}>{({ candidate: 'Candidats', person: 'Personnes', team: 'Équipes', group: 'Groupes', artist: 'Artistes', project: 'Projets', artwork: 'Œuvres', participant: 'Participants', list: 'Listes', other: 'Autres' } as Record<string, string>)[k]}{kindsInEvent.includes(k) ? '' : ' (aucun)'}</option>)}
          </select></label>
        {(data.categories?.length ?? 0) > 0 && <label className="se-field"><span className="se-label">Catégorie</span>
          <select className="input" value={c.categoryId ?? ''} disabled={disabled} onChange={(e) => set('categoryId', e.target.value, '')}><option value="">Toutes</option>{data.categories!.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>}
        <Toggle label="Numéros" on={show.number !== false} set={(v) => setShow('number', v)} disabled={disabled} />
        <Toggle label="Descriptions" on={show.description !== false} set={(v) => setShow('description', v)} disabled={disabled} />
        <Toggle label="Recherche (au-delà de 6 participants)" on={show.search !== false} set={(v) => setShow('search', v)} disabled={disabled} />
        <Toggle label="Filtre par catégorie" on={show.categories !== false} set={(v) => setShow('categories', v)} disabled={disabled} />
        <Toggle label="Bouton de vote" on={show.vote !== false} set={(v) => setShow('vote', v)} disabled={disabled} />
      </fieldset>}

      {(s.kind === 'ranking' || s.kind === 'results' || s.kind === 'gallery' || s.kind === 'videos') &&
        <label className="se-field"><span className="se-label">Nombre maximum affiché</span><input className="input" type="number" min={1} max={200} value={c.limit ?? (s.kind === 'results' ? 3 : s.kind === 'ranking' ? 10 : 60)} disabled={disabled} onChange={(e) => set('limit', Math.max(1, Math.min(200, Number(e.target.value) || 1)), `${s.key}-limit`)} /></label>}
      {(s.kind === 'gallery' || s.kind === 'videos') && <p className="se-hint">Le contenu vient de l’onglet <b>Médias</b>.</p>}
      {s.kind === 'tickets' && <p className="se-hint">Les tarifs viennent de l’onglet <b>Billetterie</b> de l’événement.</p>}
      {s.kind === 'categories' && <p className="se-hint">Les catégories viennent de la configuration des votes.</p>}
      {s.kind === 'header' && <p className="se-hint">Logo et nom : rubrique <b>Identité</b>. Bouton et langues : rubrique <b>Menu</b>. Les liens du menu suivent automatiquement vos sections.</p>}
      {s.kind === 'countdown' && <label className="se-field"><span className="se-label">Date cible (vide : ouverture ou clôture des votes)</span>
        <input className="input" type="datetime-local" disabled={disabled} value={c.targetDate ? new Date(Date.parse(c.targetDate) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''} onChange={(e) => set('targetDate', e.target.value ? new Date(e.target.value).toISOString() : '', '')} /></label>}

      <Items s={s} change={change} upload={upload} canEdit={canEdit} />

      {!isFrame && s.kind !== 'hero' && <fieldset className="se-group"><legend>Apparence de la section</legend>
        <label className="se-field"><span className="se-label">Fond</span>
          <select className="input" value={c.background ?? 'default'} disabled={disabled} onChange={(e) => set('background', e.target.value === 'default' ? '' : e.target.value as SectionContent['background'], '')}>
            <option value="default">Fond de la page</option><option value="surface">Fond secondaire</option><option value="primary">Couleur principale</option><option value="accent">Couleur d’accent</option><option value="dark">Sombre</option><option value="image">Image</option>
          </select></label>
        {c.background === 'image' && <><ImageField label="Image de fond" value={c.imageKey} upload={upload} canEdit={canEdit} onChange={(k) => set('imageKey', k, '')} />
          <label className="se-field"><span className="se-label">Assombrir : {c.overlay ?? 55} %</span><input type="range" min={0} max={90} step={5} value={c.overlay ?? 55} disabled={disabled} onChange={(e) => set('overlay', Number(e.target.value), `${s.key}-overlay`)} /></label></>}
        <div className="se-field"><span className="se-label">Alignement du titre</span><div className="se-seg">{(['left', 'center'] as const).map((a) => <button key={a} type="button" aria-pressed={(c.align ?? 'left') === a} disabled={disabled} onClick={() => set('align', a === 'left' ? '' : a, '')}>{a === 'left' ? 'Gauche' : 'Centré'}</button>)}</div></div>
      </fieldset>}

      {canEdit && <div className="se-danger">
        <button type="button" className="btn btn-ghost sm" onClick={() => change((d) => patchSection(d, s.key, { isVisible: !s.isVisible }))}>{s.isVisible ? 'Masquer la section' : 'Afficher la section'}</button>
        {!isFrame && <button type="button" className="btn btn-ghost sm" onClick={() => { const k = newKey(s.kind); change((d) => duplicateSection(d, s.key, k).doc); }}>Dupliquer</button>}
        <button type="button" className="btn btn-ghost sm danger" onClick={() => { change((d) => removeSection(d, s.key)); back(); }}>Supprimer</button>
      </div>}
    </div>
  );
}
