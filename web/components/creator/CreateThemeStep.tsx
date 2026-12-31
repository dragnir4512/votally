'use client';
import { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink } from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import type { SiteData, Theme } from '../../lib/site/model';
import { cleanDoc, setSetting, type Doc } from '../../lib/site/editor-state';
import { applyPalette, applyThematique, isMainTheme, offeredThemes, ownChoices, paletteInUse, palettesOf, thematiqueDesign, thematiqueFor, universeOf, type Thematique } from '../../lib/site/thematiques';
import { fontStack } from '../../lib/site/model';
import ThematiqueLivePreview from '../editor/ThematiqueLivePreview';

interface Loaded { website: Doc; themes: Theme[]; data: SiteData }

/** Couleurs proposées aux brouillons qui utilisent encore une ancienne thématique (les quatre thèmes ont leurs palettes). */
const SWATCHES = ['#D71920', '#9A6B1F', '#1F4E8C', '#0F7B5F', '#6B2D5C', '#1A1A1A'];

/**
 * Création d'un événement, étape « Thème » (captures 12 à 14) : l'organisateur choisit l'apparence de son
 * mini-site parmi de vrais aperçus, rendus avec son propre contenu, puis sa couleur principale. Le choix est
 * enregistré dans le brouillon du mini-site (même source que l'éditeur), qui sera publié avec l'événement.
 */
export default function CreateThemeStep({ contestId, onBack, onDone }: { contestId: string; onBack: () => void; onDone: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ website: Doc; themes: Theme[]; data: SiteData }>(`/contests/${contestId}/website`)
      .then((r) => {
        if (!live) return;
        const d: Doc = { version: r.website.version, themeCode: r.website.themeCode, settings: { ...({ design: {}, identity: {}, seo: {}, nav: {} } as Doc['settings']), ...r.website.settings }, sections: r.website.sections };
        setLoaded({ website: d, themes: r.themes, data: r.data }); setDoc(d);
      })
      .catch((e) => live && setError(e instanceof ApiError ? e.message : 'Les thèmes ne peuvent pas être chargés.'));
    return () => { live = false; };
  }, [contestId]);

  const universe = useMemo(() => universeOf(loaded?.data.eventType?.code, loaded?.data.platformCategory?.code), [loaded]);
  const firstCode = loaded?.website.themeCode;
  const list = useMemo(() => offeredThemes(universe, [firstCode]), [universe, firstCode]);
  const current: Thematique | null = useMemo(() => (doc ? thematiqueFor(universe, doc.themeCode) : null), [universe, doc]);
  const primary = useMemo(() => (doc && current ? thematiqueDesign(current, ownChoices(doc.themeCode, doc.settings.design)).colors.primary : '#D71920'), [doc, current]);
  const inUse = useMemo(() => (doc && current ? paletteInUse(current, thematiqueDesign(current, ownChoices(doc.themeCode, doc.settings.design)).colors) : null), [doc, current]);

  const choose = (th: Thematique) => setDoc((d) => (d && current && th.id !== current.id ? applyThematique(d, th, current) : d));
  const setColor = (v: string | undefined) => setDoc((d) => (d ? setSetting(d, ['design', 'colors', 'primary'], v) : d));

  /** Enregistre le brouillon du site, puis aligne la couleur de l'événement (page standard, billets, confirmations). */
  const save = async (): Promise<boolean> => {
    if (!doc || !loaded) return false;
    setBusy(true); setError(null);
    try {
      const r = await api<{ version: number }>(`/contests/${contestId}/website`, { method: 'PUT', body: cleanDoc(doc) });
      setDoc((d) => (d ? { ...d, version: r.version } : d));
      await api(`/contests/${contestId}`, { method: 'PATCH', body: { theme: { ...(loaded.data.contest.theme ?? {}), primaryColor: primary } } });
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? (e.details || e.message) : 'Impossible d’enregistrer le thème.');
      return false;
    } finally { setBusy(false); }
  };

  const openPreview = async () => {
    const w = window.open('', '_blank');
    if (await save()) { if (w) w.location.href = `/espace/${contestId}/site/apercu`; } else w?.close();
  };

  return (
    <section className="create-flow-card vc-card">
      <header className="create-flow-card-heading">
        <span className="create-flow-kicker">ÉTAPE 3 / 4</span>
        <h2>Le thème de ta page</h2>
        <p>Choisis l’apparence de la page publique de ton événement. Chaque thème est montré avec ton vrai contenu : nom, logo, affiche et {loaded ? 'participants' : '…'}. Tout reste modifiable ensuite dans « Apparence ».</p>
      </header>

      {!loaded && !error && <div className="vc-th-grid" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="vc-th-card is-loading"><span className="se-th-live-wait" /></div>)}</div>}

      {loaded && doc && current && <>
        <ul className="vc-th-grid" role="radiogroup" aria-label="Thèmes">
          {list.map((th) => {
            const on = th.id === current.id;
            return (
              <li key={th.id}>
                {/* Pas de <button> : l'aperçu contient le vrai site (avec ses boutons, rendus inertes). */}
                <div role="radio" tabIndex={on || (!list.some((x) => x.id === current.id) && th === list[0]) ? 0 : -1} aria-checked={on} aria-label={`Thème ${th.name}`}
                  className={`vc-th-card${on ? ' is-on' : ''}`} onClick={() => choose(th)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(th); return; }
                    const i = list.indexOf(th); const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
                    if (!d) return;
                    e.preventDefault();
                    const next = list[(i + d + list.length) % list.length]!; choose(next);
                    (e.currentTarget.closest('ul')?.querySelectorAll<HTMLElement>('[role=radio]')[list.indexOf(next)])?.focus();
                  }}>
                  <ThematiqueLivePreview doc={doc} target={th} current={current} themes={loaded.themes} data={loaded.data} />
                  <span className="vc-th-body">
                    <span className="vc-th-title"><strong>{th.name}</strong><span className="vc-th-check" aria-hidden="true"><Check size={14} strokeWidth={3} /></span></span>
                    <span className="vc-th-desc">{th.description}</span>
                    <span className="vc-th-font" style={{ fontFamily: fontStack(th.fonts[0]!.heading) }}>{th.fonts[0]!.heading}</span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>

        <fieldset className="vc-block vc-th-colors">
          <legend>{isMainTheme(current) ? 'Palette' : 'Couleur principale'}</legend>
          <p className="muted small">Elle colore les boutons, les bandeaux et les détails du site, du formulaire de vote et des confirmations.</p>
          {isMainTheme(current) ? <div className="vc-chips">
            {palettesOf(current).map((p) => <button key={p.name} type="button" className={inUse === p ? 'on' : ''} aria-pressed={inUse === p} onClick={() => setDoc((d) => (d ? applyPalette(d, current, p) : d))}>
              <i className="vc-swatch" style={{ background: p.primary }} />{p.name}</button>)}
            {!inUse && <button type="button" className="on" aria-pressed><i className="vc-swatch" style={{ background: primary }} />Ta couleur actuelle</button>}
          </div> : <div className="vc-chips">
            <button type="button" className={!ownChoices(doc.themeCode, doc.settings.design).colors.primary ? 'on' : ''} aria-pressed={!ownChoices(doc.themeCode, doc.settings.design).colors.primary} onClick={() => setColor(undefined)}>
              <i className="vc-swatch" style={{ background: current.colors.primary }} />Celle de la thématique
            </button>
            {SWATCHES.map((c) => <button key={c} type="button" className={primary.toLowerCase() === c.toLowerCase() && !!ownChoices(doc.themeCode, doc.settings.design).colors.primary ? 'on' : ''} aria-label={`Couleur ${c}`} onClick={() => setColor(c)}><i className="vc-swatch" style={{ background: c }} /></button>)}
            <label className="vc-color-free"><span>Autre</span><input type="color" value={primary} onChange={(e) => setColor(e.target.value)} aria-label="Choisir une autre couleur" /></label>
          </div>}
        </fieldset>

        <button type="button" className="btn btn-ghost sm vc-th-full" onClick={openPreview} disabled={busy}><ExternalLink size={15} aria-hidden="true" /> Voir la page en plein écran</button>
      </>}

      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions create-flow-actions">
        <button type="button" className="btn btn-primary" disabled={busy || !doc} onClick={async () => { if (await save()) onDone(); }}>{busy ? 'Enregistrement…' : 'Continuer : la publication'}</button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onBack}>Retour</button>
      </div>
    </section>
  );
}
