'use client';
// Panneaux de la section « Apparence » liés au thème : identité, médias du site, choix du thème,
// couleurs et typographie, arrière-plan, navigation, participants et classement.
// Tout passe par le document de l'éditeur (enregistrement automatique existant) : aucun champ n'est enregistré seul.
import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/client';
import { contrast, fontStack, KIND_LABEL, type Section, type SectionContent, type SiteData } from '../../lib/site/model';
import { addSection, patchSection, setContent, setSetting, type Doc } from '../../lib/site/editor-state';
import { applyPalette, isMainTheme, ownChoices, paletteInUse, palettesOf, thematiqueDesign, type Thematique } from '../../lib/site/thematiques';
import { ImageField, type Change, type Upload } from './SiteEditor';

const HEX = /^#[0-9a-fA-F]{6}$/;

// ---------- Miniature : components/site/ThematiqueThumb.tsx ----------
export { ThematiqueThumb } from '../site/ThematiqueThumb';
import { ThematiqueThumb } from '../site/ThematiqueThumb';

// ---------- Thématique ----------
export function ThematiquePanel({ list, current, previewing, canEdit, onPreview, onApply, renderPreview }: {
  list: Thematique[]; current: Thematique; previewing: string | null; canEdit: boolean; onPreview: (id: string | null) => void; onApply: (th: Thematique) => void;
  /** Vrai aperçu du site dans ce thème (sinon : vignette schématique). */
  renderPreview?: (th: Thematique) => React.ReactNode;
}) {
  return (
    <div className="se-thematiques">
      <p className="se-intro">Étape 1 sur 3. Chaque thème est montré avec votre vrai contenu et change tout le site : accueil, participants, vote, classement, billets. Vos contenus, images et réglages sont conservés, et vous retrouvez l’apparence d’un thème si vous y revenez.</p>
      {!isMainTheme(current) && current.kit !== 'glamour' && <p className="se-shared">Votre site utilise « {current.name} », une ancienne thématique. Elle continue de fonctionner sans changement ; vous pouvez passer à l’un des quatre thèmes quand vous voulez.</p>}
      <ul className="se-th-list" role="list">
        {list.map((th) => {
          const isCurrent = th.id === current.id; const isPreview = previewing === th.id;
          return (
            <li key={th.id} className={`se-th-card${isCurrent ? ' is-current' : ''}${isPreview ? ' is-preview' : ''}`}>
              {renderPreview ? renderPreview(th) : <ThematiqueThumb th={th} />}
              <div className="se-th-info">
                <div className="se-th-title"><b>{th.name}</b>{isCurrent && <span className="se-badge" aria-label="Thème appliqué">Appliquée</span>}</div>
                <p>{th.description}</p>
                <ul className="se-th-traits">{th.traits.map((t) => <li key={t}>{t}</li>)}</ul>
                <div className="se-th-fonts" aria-hidden><span style={{ fontFamily: fontStack(th.fonts[0]!.heading) }}>Aa</span>{th.fonts[0]!.heading} · {th.fonts[0]!.body}</div>
              </div>
              {!isCurrent && <div className="se-th-actions">
                <button type="button" className="btn btn-ghost sm" aria-pressed={isPreview} onClick={() => onPreview(isPreview ? null : th.id)}>{isPreview ? 'Fermer l’aperçu' : 'Prévisualiser'}</button>
                {canEdit && <button type="button" className="btn btn-primary sm" onClick={() => onApply(th)}>Appliquer</button>}
              </div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- Identité ----------
// Refonte (capture 20) : nom, logo et bannière sont ceux de l'événement (une seule source, partagée avec
// « Informations générales »). Ils sont enregistrés tout de suite sur l'événement, pas dans le brouillon du site.
export type ContestIdentity = { saveName: (name: string) => Promise<void>; uploadLogo: Upload; clearLogo: () => Promise<void>; uploadBanner: Upload; clearBanner: () => Promise<void> };

export function IdentityPanel({ canEdit, data, identity }: { canEdit: boolean; data: SiteData; identity: ContestIdentity }) {
  const contestLogo = typeof data.contest.theme?.logoKey === 'string' ? data.contest.theme.logoKey : null;
  const [name, setName] = useState(data.contest.name);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [err, setErr] = useState('');
  useEffect(() => { setName(data.contest.name); }, [data.contest.name]);
  const commitName = async () => {
    const v = name.trim();
    if (v === data.contest.name) return;
    if (v.length < 3) { setErr('3 caractères minimum.'); return; }
    setState('saving'); setErr('');
    try { await identity.saveName(v); setState('saved'); } catch (x) { setState('error'); setErr(x instanceof ApiError ? x.message : 'Enregistrement impossible'); }
  };
  return (
    <div>
      <p className="se-intro">Le nom et le logo apparaissent dans l’en-tête, le menu plein écran et le pied de page.</p>
      <p className="se-shared">Ces éléments sont communs à tout l’événement : ils sont enregistrés immédiatement et visibles aussi dans « Informations générales », la page standard et les billets.</p>
      <label className="se-field"><span className="se-label">Nom de l’événement</span>
        <input className="input" maxLength={120} value={name} disabled={!canEdit} onChange={(e) => { setName(e.target.value); setState('idle'); }} onBlur={commitName} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void commitName(); } }} />
        {state === 'saving' && <small className="se-hint">Enregistrement…</small>}
        {state === 'saved' && <small className="se-hint">Enregistré.</small>}
        {err && <small className="error">{err}</small>}
      </label>
      <ImageField label="Logo" value={contestLogo} upload={identity.uploadLogo} canEdit={canEdit} onChange={(k) => { if (k === null) void identity.clearLogo(); }} hint="PNG transparent recommandé, au moins 256 px. Recadré au format carré." />
      <dl className="se-facts">
        <div><dt>Organisateur</dt><dd>{data.contest.organizerName ?? '—'}</dd></div>
        <div><dt>Type d’événement</dt><dd>{data.eventType?.label ?? '—'}</dd></div>
      </dl>
      <p className="se-hint">Le nom de l’organisateur et le type d’événement se modifient dans « Informations générales ».</p>
    </div>
  );
}

// ---------- Médias du site (bannière, image d'accueil) ----------
export function SiteMediaFields({ doc, change, upload, canEdit, data, identity }: { doc: Doc; change: Change; upload: Upload; canEdit: boolean; data: SiteData; identity: ContestIdentity }) {
  const hero = doc.sections.find((s) => s.kind === 'hero');
  return (
    <fieldset className="se-group se-group-first"><legend>Images du site</legend>
      <ImageField label="Bannière de l’événement (partage et accueil)" value={data.contest.bannerKey ?? null} upload={identity.uploadBanner} canEdit={canEdit} onChange={(k) => { if (k === null) void identity.clearBanner(); }} hint="Commune à l’événement (page standard, partage). Format paysage, 1600 × 600 px conseillé." />
      {hero && <>
        <ImageField label="Image de l’accueil" value={hero.content.imageKey ?? null} upload={upload} canEdit={canEdit} onChange={(k) => change((d) => setContent(d, hero.key, 'imageKey', k))} hint="Vide : la bannière est utilisée." />
        <label className="se-field"><span className="se-label">Assombrir l’image d’accueil : {hero.content.overlay ?? 50} %</span><input type="range" min={0} max={90} step={5} value={hero.content.overlay ?? 50} disabled={!canEdit} onChange={(e) => change((d) => setContent(d, hero.key, 'overlay', Number(e.target.value)), `${hero.key}-overlay`)} /></label>
      </>}
    </fieldset>
  );
}

// ---------- Couleurs et typographie ----------
function ColorRow({ label, hint, value, onChange, disabled }: { label: string; hint: string; value: string; onChange: (v: string) => void; disabled: boolean }) {
  return (
    <div className="se-color2">
      <input type="color" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value.toUpperCase())} aria-label={label} />
      <div><b>{label}</b><small>{hint}</small></div>
      <input className="input" value={value} maxLength={7} disabled={disabled} onChange={(e) => HEX.test(e.target.value) && onChange(e.target.value.toUpperCase())} aria-label={`${label} (hexadécimal)`} />
    </div>
  );
}
export function ColorsPanel({ doc, change, th, canEdit }: { doc: Doc; change: Change; th: Thematique; canEdit: boolean }) {
  const own = ownChoices(doc.themeCode, doc.settings.design);
  const d = thematiqueDesign(th, own);
  const set = (k: 'primary' | 'accent' | 'surface', v: string) => change((x) => setSetting(x, ['design', 'colors', k], v), `color-${k}`);
  const disabled = !canEdit;
  const primaryOnBg = contrast(d.colors.primary, d.colors.background);
  const palettes = palettesOf(th);
  const strict = isMainTheme(th);   // les quatre thèmes n'acceptent que leurs palettes : le contraste est garanti
  const inUse = paletteInUse(th, d.colors);
  if (strict) return (
    <div>
      <p className="se-intro">Le thème <b>{th.name}</b> fixe ses fonds et ses textes pour rester lisible partout. Vous choisissez la palette : elle colore les boutons, les repères et les liens.</p>
      <fieldset className="se-group se-group-first"><legend>Palette</legend>
        <div className="se-palettes2">
          {palettes.map((p) => <button key={p.name} type="button" disabled={disabled} aria-pressed={inUse === p} onClick={() => change((x) => applyPalette(x, th, p))}>
            <span className="se-swatch"><i style={{ background: p.primary }} /><i style={{ background: p.background ?? (th.mode === 'dark' ? th.dark : th.light).background }} /><i style={{ background: p.surface }} /></span>{p.name}</button>)}
          {!inUse && <button type="button" aria-pressed disabled><span className="se-swatch"><i style={{ background: d.colors.primary }} /><i style={{ background: d.colors.background }} /><i style={{ background: d.colors.surface }} /></span>Votre couleur actuelle</button>}
        </div>
        {!inUse && <p className="se-hint">Votre couleur d’origine est conservée. Elle sera remplacée seulement si vous choisissez une palette.</p>}
      </fieldset>
      <FontPairs th={th} current={d.fonts} change={change} disabled={disabled} />
    </div>
  );
  return (
    <div>
      <p className="se-intro">Dans la thématique <b>{th.name}</b>, la couleur principale colore {th.roles.title === 'primary' ? 'les titres, ' : ''}les boutons et les bandeaux ; l’accent colore {th.roles.number === 'accent' ? 'les numéros, ' : ''}les filets et les détails ; la couleur secondaire habille les cartes, le menu et le pied de page.</p>
      <fieldset className="se-group se-group-first"><legend>Palettes recommandées</legend>
        <div className="se-palettes2">{palettes.map((p) => {
          const on = d.colors.primary.toLowerCase() === p.primary.toLowerCase() && d.colors.accent.toLowerCase() === p.accent.toLowerCase();
          return <button key={p.name} type="button" disabled={disabled} aria-pressed={on} onClick={() => change((x) => th.kit === 'glamour' ? applyPalette(x, th, p) : setSetting(setSetting(setSetting(x, ['design', 'colors', 'primary'], p.primary), ['design', 'colors', 'accent'], p.accent), ['design', 'colors', 'surface'], p.surface))}>
            <span className="se-swatch"><i style={{ background: p.primary }} /><i style={{ background: p.surface }} /><i style={{ background: p.accent }} /></span>{p.name}</button>;
        })}</div>
      </fieldset>
      <fieldset className="se-group"><legend>Vos couleurs</legend>
        <ColorRow label="Principale" hint="Boutons, bandeaux, titres-clés" value={d.colors.primary} onChange={(v) => set('primary', v)} disabled={disabled} />
        <ColorRow label="Secondaire" hint="Cartes, menu, pied de page" value={d.colors.surface} onChange={(v) => set('surface', v)} disabled={disabled} />
        <ColorRow label="Accent" hint="Numéros, filets, détails" value={d.colors.accent} onChange={(v) => set('accent', v)} disabled={disabled} />
        {primaryOnBg < 2 && <p className="se-warn">La couleur principale se distingue mal du fond : choisissez une teinte plus contrastée.</p>}
        {canEdit && <button type="button" className="btn btn-link sm" onClick={() => change((x) => { let y = setSetting(x, ['design', 'colors', 'primary'], undefined); y = setSetting(y, ['design', 'colors', 'accent'], undefined); return setSetting(y, ['design', 'colors', 'surface'], undefined); })}>Revenir aux couleurs de la thématique</button>}
      </fieldset>
      <FontPairs th={th} current={d.fonts} change={change} disabled={disabled} />
    </div>
  );
}
function FontPairs({ th, current, change, disabled }: { th: Thematique; current: { heading: string; body: string }; change: Change; disabled: boolean }) {
  return (
      <fieldset className="se-group"><legend>Typographie</legend>
        <div className="se-pairs2" role="radiogroup" aria-label="Typographie">{th.fonts.map((p, i) => (
          <button key={p.heading + p.body} type="button" role="radio" aria-checked={current.heading === p.heading && current.body === p.body} disabled={disabled}
            onClick={() => change((x) => setSetting(x, ['design', 'fonts'], i === 0 ? undefined : { heading: p.heading, body: p.body }))}>
            <b style={{ fontFamily: fontStack(p.heading), textTransform: th.heading.case === 'upper' ? 'uppercase' : undefined }}>Titre</b><span style={{ fontFamily: fontStack(p.body) }}>{p.heading === p.body ? p.heading : `${p.heading} · ${p.body}`}</span>
          </button>
        ))}</div>
        <p className="se-hint">Trois associations choisies pour ce thème ; elles restent lisibles sur mobile.</p>
      </fieldset>
  );
}

// ---------- Arrière-plan ----------
export function BackgroundPanel({ doc, change, th, upload, canEdit }: { doc: Doc; change: Change; th: Thematique; upload: Upload; canEdit: boolean }) {
  const own = ownChoices(doc.themeCode, doc.settings.design);
  const d = thematiqueDesign(th, own);
  const disabled = !canEdit;
  const setMode = (m: 'light' | 'dark') => change((x) => {
    const t = m === 'dark' ? th.dark : th.light;
    let y = setSetting(x, ['design', 'colors', 'background'], m === th.mode ? undefined : t.background);
    y = setSetting(y, ['design', 'colors', 'text'], m === th.mode ? undefined : t.text);
    // La couleur secondaire choisie est gardée si elle reste lisible ; sinon celle du mode.
    const surf = own.colors.surface;
    return setSetting(y, ['design', 'colors', 'surface'], surf && contrast(surf, t.text) >= 4.5 ? surf : m === th.mode ? undefined : t.surface);
  });
  const image = (
        <ImageField label="Image derrière toute la page" value={d.backgroundImageKey ?? null} upload={upload} canEdit={canEdit} onChange={(k) => change((x) => setSetting(x, ['design', 'backgroundImageKey'], k))} hint="Elle est voilée par la couleur du fond pour garder le texte lisible." />
  );
  if (isMainTheme(th)) return <div><p className="se-intro">Le thème <b>{th.name}</b> fixe la couleur du fond. Vous pouvez y ajouter une image discrète.</p>{image}</div>;
  return (
    <div>
      <p className="se-intro">La thématique <b>{th.name}</b> est prévue en mode {th.mode === 'dark' ? 'sombre' : 'clair'}. Le texte s’ajuste automatiquement pour rester lisible.</p>
      <fieldset className="se-group se-group-first"><legend>Ambiance</legend>
        <div className="se-modes" role="radiogroup" aria-label="Mode">
          {(['light', 'dark'] as const).map((m) => { const t = m === 'dark' ? th.dark : th.light; return (
            <button key={m} type="button" role="radio" aria-checked={d.mode === m} disabled={disabled} onClick={() => setMode(m)}>
              <span className="se-mode-swatch" style={{ background: t.background, color: t.text, borderColor: t.surface }}>Aa<i style={{ background: d.colors.primary }} /></span>
              {m === 'dark' ? 'Sombre' : 'Clair'}{m === th.mode ? ' (recommandé)' : ''}
            </button>
          ); })}
        </div>
      </fieldset>
      <fieldset className="se-group"><legend>Fond uni</legend>
        <div className="se-color2">
          <input type="color" value={d.colors.background} disabled={disabled} onChange={(e) => change((x) => setSetting(x, ['design', 'colors', 'background'], e.target.value.toUpperCase()), 'color-bg')} aria-label="Couleur de fond" />
          <div><b>Couleur du fond</b><small>{d.mode === 'dark' ? 'Fond sombre : texte clair' : 'Fond clair : texte foncé'}</small></div>
          <input className="input" value={d.colors.background} maxLength={7} disabled={disabled} onChange={(e) => HEX.test(e.target.value) && change((x) => setSetting(x, ['design', 'colors', 'background'], e.target.value.toUpperCase()), 'color-bg')} aria-label="Couleur de fond (hexadécimal)" />
        </div>
        {canEdit && own.colors.background && <button type="button" className="btn btn-link sm" onClick={() => change((x) => setSetting(setSetting(x, ['design', 'colors', 'background'], undefined), ['design', 'colors', 'text'], undefined))}>Fond de la thématique</button>}
      </fieldset>
      <fieldset className="se-group"><legend>Image de fond</legend>
        {image}
      </fieldset>
    </div>
  );
}

// ---------- Navigation ----------
export function NavPanel({ doc, change, canEdit, th }: { doc: Doc; change: Change; canEdit: boolean; th: Thematique }) {
  const nav = doc.settings.nav ?? {};
  const disabled = !canEdit;
  const header = doc.sections.find((s) => s.kind === 'header');
  const style = { bar: 'barre de liens en haut sur ordinateur, menu plein écran sur mobile', overlay: 'logo centré et menu plein écran, sur tous les écrans', tabs: 'menu plein écran et barre d’onglets en bas de l’écran sur mobile', clear: 'barre de liens posée sur la photo d’accueil, opaque dès que la page défile, menu plein écran sur mobile', double: 'en-tête sur deux lignes sur ordinateur, menu plein écran sur mobile' }[th.nav];
  return (
    <div>
      <p className="se-intro">Navigation du thème {th.name} : {style}. Le menu ne propose que les rubriques qui ont un contenu.</p>
      {!header && canEdit && <p className="se-warn">L’en-tête est absent : le site n’a pas de menu. <button type="button" className="btn btn-link sm" onClick={() => change((d) => ({ ...d, sections: [{ key: 'en-tete', kind: 'header', isVisible: true, layout: 'default', content: {} }, ...d.sections] }))}>Ajouter l’en-tête</button></p>}
      <fieldset className="se-group se-group-first"><legend>En-tête</legend>
        <label className="se-toggle"><input type="checkbox" checked={nav.sticky !== false} disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['nav', 'sticky'], e.target.checked))} /><span>Fixé en haut pendant le défilement</span></label>
        <label className="se-toggle"><input type="checkbox" checked={!!nav.showLang} disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['nav', 'showLang'], e.target.checked))} /><span>Sélecteur de langue FR / EN</span></label>
      </fieldset>
      <fieldset className="se-group"><legend>Bouton d’action</legend>
        <label className="se-field"><span className="se-label">Destination</span>
          <select className="input" value={nav.ctaTarget ?? ''} disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['nav', 'ctaTarget'], e.target.value))}>
            <option value="">Automatique</option><option value="vote">Voter</option><option value="tickets">Billetterie</option><option value="ranking">Classement</option><option value="none">Aucun bouton</option>
          </select></label>
        <label className="se-field"><span className="se-label">Texte du bouton</span><input className="input" maxLength={40} value={nav.ctaLabel ?? ''} placeholder="Automatique" disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['nav', 'ctaLabel'], e.target.value), 'ctaLabel')} /></label>
      </fieldset>
    </div>
  );
}

// ---------- Participants et classement (réglages des sections correspondantes) ----------
function Toggle({ label, on, set, disabled }: { label: string; on: boolean; set: (v: boolean) => void; disabled: boolean }) {
  return <label className="se-toggle"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} disabled={disabled} /><span>{label}</span></label>;
}
function useSectionTools(doc: Doc, change: Change, s: Section | undefined) {
  const show = s?.content.show ?? {};
  const setShow = (k: string, v: boolean) => s && change((d) => setContent(d, s.key, 'show', { ...show, [k]: v }));
  const set = <K extends keyof SectionContent>(f: K, v: SectionContent[K] | '' | null, tag = '') => s && change((d) => setContent(d, s.key, f, v), tag);
  return { show, setShow, set };
}
function MissingSection({ kind, preset, change, canEdit }: { kind: Section['kind']; preset: string; change: Change; canEdit: boolean }) {
  return <div className="se-empty-box"><p>Le site n’a pas de section « {KIND_LABEL[kind]} ».</p>{canEdit && <button type="button" className="btn btn-primary sm" onClick={() => change((d) => addSection(d, preset).doc)}>Ajouter la section</button>}</div>;
}
function VisibleToggle({ s, change, canEdit }: { s: Section; change: Change; canEdit: boolean }) {
  return <Toggle label="Section affichée sur le site" on={s.isVisible} set={(v) => change((d) => patchSection(d, s.key, { isVisible: v }))} disabled={!canEdit} />;
}

export function ParticipantsPanel({ doc, change, canEdit, data, th }: { doc: Doc; change: Change; canEdit: boolean; data: SiteData; th: Thematique }) {
  const s = doc.sections.find((x) => x.kind === 'participants');
  const { show, setShow, set } = useSectionTools(doc, change, s);
  const disabled = !canEdit;
  const cardName = { portrait: 'portrait 3:4', frame: 'portrait encadré « N° »', arch: 'portrait en arche', jersey: 'maillot à grand numéro', poster: 'affiche à photo pleine', row: 'ligne claire avec vignette', magazine: 'grand portrait vertical, légende dessous', immersive: 'photo pleine, nom sur l’image', module: 'carte modulaire' }[th.card];
  if (!s) return <MissingSection kind="participants" preset="participants" change={change} canEdit={canEdit} />;
  return (
    <div>
      <p className="se-intro">Cartes du thème {th.name} : {cardName}. Chaque carte montre la photo, le nom, le numéro, la catégorie, les votes (si le classement est public) et les boutons Voter et Profil.</p>
      <fieldset className="se-group se-group-first"><legend>Affichage</legend>
        <VisibleToggle s={s} change={change} canEdit={canEdit} />
        <Toggle label="Numéros" on={show.number !== false} set={(v) => setShow('number', v)} disabled={disabled} />
        <Toggle label="Descriptions" on={show.description !== false} set={(v) => setShow('description', v)} disabled={disabled} />
        <Toggle label="Nombre de votes (classement en temps réel uniquement)" on={show.votes !== false} set={(v) => setShow('votes', v)} disabled={disabled || data.contest.resultsDisplay !== 'realtime'} />
        <Toggle label="Bouton de vote" on={show.vote !== false} set={(v) => setShow('vote', v)} disabled={disabled} />
        <Toggle label="Recherche (au-delà de 6 participants)" on={show.search !== false} set={(v) => setShow('search', v)} disabled={disabled} />
        <Toggle label="Filtre par catégorie" on={show.categories !== false} set={(v) => setShow('categories', v)} disabled={disabled} />
      </fieldset>
      {(data.categories?.length ?? 0) > 0 && <fieldset className="se-group"><legend>Sélection</legend>
        <label className="se-field"><span className="se-label">Catégorie affichée sur l’accueil</span>
          <select className="input" value={s.content.categoryId ?? ''} disabled={disabled} onChange={(e) => set('categoryId', e.target.value)}><option value="">Toutes</option>{data.categories!.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
      </fieldset>}
      <p className="se-hint">{data.candidates.length} participant(s). Les photos, noms et numéros se gèrent dans l’onglet Candidats de l’événement.</p>
    </div>
  );
}

export function RankingPanel({ doc, change, canEdit, data, th }: { doc: Doc; change: Change; canEdit: boolean; data: SiteData; th: Thematique }) {
  const s = doc.sections.find((x) => x.kind === 'ranking');
  const { set } = useSectionTools(doc, change, s);
  const podium = { medals: 'trois cartes à médaille', numerals: 'grands chiffres éditoriaux', arches: 'arches de gala, couronne du premier', steps: 'marches de podium', sober: 'trois portraits, le premier plus grand', stagelight: 'podium de scène, le premier au centre', table: 'tableau dès la première place' }[th.podium];
  const rd = data.contest.resultsDisplay;
  return (
    <div>
      <p className="se-intro">Classement du thème {th.name} : {podium}{th.podium === 'table' ? '' : ', puis la liste'}. La page Classement du site affiche toujours la liste complète.</p>
      <p className={rd === 'hidden' ? 'se-warn' : 'se-hint'}>Affichage des résultats de l’événement : <b>{rd === 'realtime' ? 'en temps réel' : rd === 'on_close' ? 'à la clôture' : 'masqués'}</b>{rd === 'hidden' ? ' — le classement n’apparaît ni dans le menu ni sur le site public.' : '.'} Ce réglage se modifie dans la configuration des votes.</p>
      {!s ? <MissingSection kind="ranking" preset="ranking" change={change} canEdit={canEdit} /> : <fieldset className="se-group"><legend>Sur l’accueil</legend>
        <VisibleToggle s={s} change={change} canEdit={canEdit} />
        <label className="se-field"><span className="se-label">Nombre de participants affichés sur l’accueil</span><input className="input" type="number" min={3} max={200} value={s.content.limit ?? 10} disabled={!canEdit} onChange={(e) => set('limit', Math.max(3, Math.min(200, Number(e.target.value) || 3)), `${s.key}-limit`)} /></label>
      </fieldset>}
    </div>
  );
}
