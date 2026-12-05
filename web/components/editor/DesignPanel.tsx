'use client';
import { contrast, deepMerge, fontStack, FONTS, readable, type Design, type Theme } from '../../lib/site/model';
import { setSetting, type Doc } from '../../lib/site/editor-state';
import { ImageField, type Change, type Upload } from './SiteEditor';

// Palettes prêtes à l'emploi : un point de départ, chaque couleur reste modifiable.
const PALETTES: { name: string; c: Design['colors'] }[] = [
  { name: 'Kente', c: { primary: '#E8A317', accent: '#0F7B3E', background: '#FFF9EE', surface: '#FFFFFF', text: '#1D140A' } },
  { name: 'Nuit', c: { primary: '#7C5CFF', accent: '#00E0B8', background: '#0B0B14', surface: '#16162A', text: '#F2F1FF' } },
  { name: 'Corail', c: { primary: '#FF5E5B', accent: '#00A7A0', background: '#FFF6F1', surface: '#FFFFFF', text: '#2A1714' } },
  { name: 'Savane', c: { primary: '#C2571A', accent: '#6B7F2A', background: '#F5EBDD', surface: '#FFF8EE', text: '#2B1B0E' } },
  { name: 'Océan', c: { primary: '#0077B6', accent: '#FFB703', background: '#F1F8FC', surface: '#FFFFFF', text: '#0A2333' } },
  { name: 'Velours', c: { primary: '#B5179E', accent: '#F72585', background: '#14000F', surface: '#24071C', text: '#FFE8F7' } },
  { name: 'Graphite', c: { primary: '#F4F4F4', accent: '#FF3D00', background: '#121212', surface: '#1E1E1E', text: '#F4F4F4' } },
  { name: 'Menthe', c: { primary: '#0E9F6E', accent: '#1E3A8A', background: '#F3FBF7', surface: '#FFFFFF', text: '#0B2A1F' } },
];
const FONT_PAIRS: { name: string; h: string; b: string }[] = [
  { name: 'Magazine', h: 'Fraunces', b: 'Lora' }, { name: 'Luxe', h: 'Cormorant Garamond', b: 'Manrope' }, { name: 'Stade', h: 'Bebas Neue', b: 'Barlow' },
  { name: 'Affiche', h: 'Anton', b: 'Work Sans' }, { name: 'Galerie', h: 'Syne', b: 'Work Sans' }, { name: 'Officiel', h: 'IBM Plex Sans', b: 'IBM Plex Sans' },
  { name: 'Soirée', h: 'Unbounded', b: 'Outfit' }, { name: 'Startup', h: 'Sora', b: 'Poppins' }, { name: 'Classique', h: 'Playfair Display', b: 'Inter' },
];

type Opt<T extends string> = [T, string][];
function Seg<T extends string>({ label, value, options, onPick, disabled }: { label: string; value: T; options: Opt<T>; onPick: (v: T) => void; disabled: boolean }) {
  return (
    <div className="se-field"><span className="se-label">{label}</span>
      <div className="se-seg se-seg-wrap" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => onPick(v)}>{l}</button>)}</div>
    </div>
  );
}

export default function DesignPanel({ doc, change, theme, upload, canEdit, contestLogoKey, contestBannerKey }: { doc: Doc; change: Change; theme: Theme; upload: Upload; canEdit: boolean; contestLogoKey: string | null; contestBannerKey: string | null }) {
  const d = deepMerge(theme.defaults.design, doc.settings.design) as Design;
  const set = (path: string[], v: unknown, tag = '') => change((x) => setSetting(x, ['design', ...path], v), tag);
  const id = doc.settings.identity ?? {};
  const disabled = !canEdit;
  const textOnBg = contrast(d.colors.text, d.colors.background);
  const primaryOnBg = contrast(d.colors.primary, d.colors.background);
  const COLORS: [keyof Design['colors'], string][] = [['primary', 'Principale'], ['accent', 'Accent'], ['background', 'Fond'], ['surface', 'Cartes'], ['text', 'Texte']];

  return (
    <div className="se-design">
      <fieldset className="se-group"><legend>Identité</legend>
        <label className="se-field"><span className="se-label">Nom affiché</span><input className="input" maxLength={80} value={id.siteName ?? ''} disabled={disabled} placeholder="Nom de l’événement" onChange={(e) => change((x) => setSetting(x, ['identity', 'siteName'], e.target.value), 'siteName')} /></label>
        <ImageField label="Logo" value={id.logoKey ?? null} upload={upload} canEdit={canEdit} onChange={(k) => change((x) => setSetting(x, ['identity', 'logoKey'], k))} hint={contestLogoKey && !id.logoKey ? 'Vide : le logo de l’événement est utilisé.' : 'PNG transparent recommandé.'} />
        <ImageField label="Bannière" value={id.bannerKey ?? null} upload={upload} canEdit={canEdit} onChange={(k) => change((x) => setSetting(x, ['identity', 'bannerKey'], k))} hint={contestBannerKey && !id.bannerKey ? 'Vide : la bannière de l’événement est utilisée.' : undefined} />
      </fieldset>

      <fieldset className="se-group"><legend>Couleurs</legend>
        <div className="se-palettes">{PALETTES.map((p) => <button key={p.name} type="button" disabled={disabled} title={p.name} onClick={() => set(['colors'], { ...p.c })}>
          {Object.values(p.c).slice(0, 4).map((c, i) => <i key={i} style={{ background: c }} />)}<span>{p.name}</span></button>)}</div>
        {COLORS.map(([k, l]) => (
          <label key={k} className="se-color"><span>{l}</span>
            <input type="color" value={d.colors[k]} disabled={disabled} onChange={(e) => set(['colors', k], e.target.value.toUpperCase(), `color-${k}`)} />
            <input className="input" value={d.colors[k]} maxLength={7} disabled={disabled} onChange={(e) => /^#[0-9a-fA-F]{6}$/.test(e.target.value) && set(['colors', k], e.target.value.toUpperCase(), `color-${k}`)} aria-label={`${l} (hexadécimal)`} />
          </label>
        ))}
        {!readable(d.colors.text, d.colors.background) && <p className="se-warn">Texte peu lisible sur le fond (contraste {textOnBg.toFixed(1)} : 1, 4,5 recommandé).</p>}
        {primaryOnBg < 2 && <p className="se-warn">La couleur principale se distingue mal du fond.</p>}
      </fieldset>

      <fieldset className="se-group"><legend>Typographie</legend>
        <div className="se-pairs">{FONT_PAIRS.map((p) => <button key={p.name} type="button" disabled={disabled} aria-pressed={d.fonts.heading === p.h && d.fonts.body === p.b} onClick={() => set(['fonts'], { heading: p.h, body: p.b })}>
          <b style={{ fontFamily: fontStack(p.h) }}>Aa</b><span>{p.name}</span></button>)}</div>
        {(['heading', 'body'] as const).map((k) => (
          <label key={k} className="se-field"><span className="se-label">{k === 'heading' ? 'Titres' : 'Texte'}</span>
            <select className="input" value={d.fonts[k]} disabled={disabled} onChange={(e) => set(['fonts', k], e.target.value)} style={{ fontFamily: fontStack(d.fonts[k]) }}>
              {FONTS.map((f) => <option key={f} value={f}>{f === 'system' ? 'Police du système' : f}</option>)}
            </select></label>
        ))}
        <Seg label="Taille du texte" value={d.textScale} disabled={disabled} onPick={(v) => set(['textScale'], v)} options={[['compact', 'Compacte'], ['normal', 'Normale'], ['large', 'Grande'], ['xl', 'Très grande']]} />
        <Seg label="Titres" value={d.headingCase} disabled={disabled} onPick={(v) => set(['headingCase'], v)} options={[['normal', 'Normal'], ['upper', 'MAJUSCULES']]} />
      </fieldset>

      <fieldset className="se-group"><legend>Formes et relief</legend>
        <Seg label="Arrondis" value={d.radius} disabled={disabled} onPick={(v) => set(['radius'], v)} options={[['none', 'Carrés'], ['sm', 'Légers'], ['md', 'Moyens'], ['lg', 'Ronds'], ['full', 'Pilules']]} />
        <label className="se-field"><span className="se-label">Épaisseur des bordures : {d.borderWidth} px</span><input type="range" min={0} max={4} value={d.borderWidth} disabled={disabled} onChange={(e) => set(['borderWidth'], Number(e.target.value), 'border')} /></label>
        <Seg label="Ombres" value={d.shadow} disabled={disabled} onPick={(v) => set(['shadow'], v)} options={[['none', 'Aucune'], ['soft', 'Douces'], ['medium', 'Moyennes'], ['strong', 'Fortes'], ['hard', 'Décalées']]} />
        <Seg label="Boutons" value={d.buttonStyle} disabled={disabled} onPick={(v) => set(['buttonStyle'], v)} options={[['solid', 'Pleins'], ['outline', 'Contour'], ['pill', 'Pilule'], ['sharp', 'Anguleux'], ['gradient', 'Dégradé']]} />
        <Seg label="Cartes" value={d.cardStyle} disabled={disabled} onPick={(v) => set(['cardStyle'], v)} options={[['flat', 'À plat'], ['bordered', 'Bordées'], ['elevated', 'Surélevées'], ['glass', 'Verre']]} />
        <Seg label="Icônes" value={d.iconStyle} disabled={disabled} onPick={(v) => set(['iconStyle'], v)} options={[['none', 'Aucune'], ['line', 'Traits'], ['solid', 'Pastilles']]} />
      </fieldset>

      <fieldset className="se-group"><legend>Mise en page</legend>
        <Seg label="Espacements" value={d.spacing} disabled={disabled} onPick={(v) => set(['spacing'], v)} options={[['compact', 'Serrés'], ['normal', 'Normaux'], ['airy', 'Aérés']]} />
        <Seg label="Largeur du contenu" value={d.width} disabled={disabled} onPick={(v) => set(['width'], v)} options={[['narrow', 'Étroite'], ['normal', 'Normale'], ['wide', 'Large'], ['full', 'Pleine']]} />
      </fieldset>

      <fieldset className="se-group"><legend>Arrière-plan et effets</legend>
        <Seg label="Motif" value={d.effects.pattern} disabled={disabled} onPick={(v) => set(['effects', 'pattern'], v)} options={[['none', 'Aucun'], ['dots', 'Points'], ['grid', 'Grille'], ['diagonal', 'Diagonales'], ['waves', 'Vagues']]} />
        <ImageField label="Image de fond de la page" value={d.backgroundImageKey ?? null} upload={upload} canEdit={canEdit} onChange={(k) => set(['backgroundImageKey'], k)} />
        <label className="se-toggle"><input type="checkbox" checked={d.effects.grain} disabled={disabled} onChange={(e) => set(['effects', 'grain'], e.target.checked)} /><span>Grain (texture papier)</span></label>
        <label className="se-toggle"><input type="checkbox" checked={d.effects.glow} disabled={disabled} onChange={(e) => set(['effects', 'glow'], e.target.checked)} /><span>Halos lumineux</span></label>
        <Seg label="Animations" value={d.animation} disabled={disabled} onPick={(v) => set(['animation'], v)} options={[['none', 'Aucune'], ['subtle', 'Discrètes'], ['lively', 'Vivantes']]} />
        <p className="se-hint">Les animations sont automatiquement coupées pour les visiteurs qui les ont désactivées sur leur appareil.</p>
      </fieldset>

      {canEdit && <button type="button" className="btn btn-ghost block" onClick={() => change((x) => setSetting(x, ['design'], {}))}>Revenir au style du thème « {theme.label.fr} »</button>}
    </div>
  );
}
