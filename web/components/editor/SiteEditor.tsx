'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api, ApiError } from '../../lib/client';
import { uploadFile } from '../../lib/upload';
import { mediaUrl } from '../../lib/format';
import { resolveSite, type Media, type Section, type SiteData, type Theme } from '../../lib/site/model';
import { canRedo, canUndo, cleanDoc, commit, initHistory, redo, undo, withVersion, type Doc, type History } from '../../lib/site/editor-state';
import { applyThematique, thematiqueFor, thematiquesOf, universeOf, type Thematique } from '../../lib/site/thematiques';
import SiteRenderer from '../site/SiteRenderer';
import { useConfirm } from '../ui/Kit';
import SectionsPanel from './SectionsPanel';
import { MediaPanel, SettingsPanel } from './OtherPanels';
import { type ContestIdentity, BackgroundPanel, ColorsPanel, IdentityPanel, NavPanel, ParticipantsPanel, RankingPanel, SiteMediaFields, ThematiquePanel } from './ThemePanels';

type Role = 'owner' | 'manager' | 'viewer';
interface Loaded {
  website: Doc & { publishedVersion: number | null; publishedAt: string | null; customDomain: string | null; domainToken: string | null; domainVerifiedAt: string | null; hasUnpublishedChanges: boolean };
  themes: Theme[]; data: SiteData; myRole: Role;
}
type Save = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';
type Panel = 'identite' | 'medias' | 'thematique' | 'couleurs' | 'fond' | 'navigation' | 'sections' | 'participants' | 'classement' | 'publication';
/** Rubriques de personnalisation, dans l'ordre où un organisateur construit son site. */
/** Refonte (captures 12 à 14) : trois étapes — 1. thématique, 2. personnalisation, 3. prévisualisation et publication. */
const STEP_OF: Record<Panel, 1 | 2 | 3> = { thematique: 1, identite: 2, medias: 2, couleurs: 2, fond: 2, navigation: 2, sections: 2, participants: 2, classement: 2, publication: 3 };
const STEPS: { n: 1 | 2 | 3; label: string; first: Panel }[] = [
  { n: 1, label: 'Thématique', first: 'thematique' }, { n: 2, label: 'Personnaliser', first: 'identite' }, { n: 3, label: 'Prévisualiser et publier', first: 'publication' },
];
const PANELS: { id: Panel; label: string; icon: string }[] = [
  { id: 'thematique', label: 'Thématique', icon: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z' },
  { id: 'identite', label: 'Identité', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0' },
  { id: 'medias', label: 'Médias', icon: 'M4 5h16v14H4zM4 15l4-4 5 5 3-3 4 4' },
  { id: 'couleurs', label: 'Couleurs', icon: 'M12 21a9 9 0 1 1 9-9c0 2-1.5 3-3 3h-2a2 2 0 0 0-1 3.7c.6.4.7 1.3-.2 1.9-.8.3-1.8.4-2.8.4zM7.5 11.5h.01M10.5 7.5h.01M15 8h.01' },
  { id: 'fond', label: 'Fond', icon: 'M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0zM12 3v18' },
  { id: 'navigation', label: 'Menu', icon: 'M4 7h16M4 12h16M4 17h10' },
  { id: 'sections', label: 'Sections', icon: 'M5 4h14v5H5zM5 11h14v9H5z' },
  { id: 'participants', label: 'Participants', icon: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6' },
  { id: 'classement', label: 'Classement', icon: 'M9 9h6v11H9zM3 13h6v7H3zM15 15h6v5h-6z' },
  { id: 'publication', label: 'Publier', icon: 'M12 3v12M7 8l5-5 5 5M5 15v5h14v-5' },
];
type Device = 'desktop' | 'tablet' | 'mobile';
const DEVICE_W: Record<Device, number> = { desktop: 1280, tablet: 820, mobile: 390 };

export type Change = (fn: (d: Doc) => Doc, tag?: string) => void;
export type Upload = (file: File) => Promise<string>;

export default function SiteEditor({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [hist, setHist] = useState<History | null>(null);
  const [save, setSave] = useState<Save>('saved');
  const [saveMsg, setSaveMsg] = useState('');
  const [panel, setPanel] = useState<Panel>('thematique');
  const { confirm, dialog } = useConfirm();
  const goPanel = (p: Panel) => { setPanel(p); if (p !== 'sections') setSelected(null); };
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>('desktop');
  const [selected, setSelected] = useState<string | null>(null);
  const [media, setMedia] = useState<Media[]>([]);
  const [pub, setPub] = useState<{ version: number | null; at: string | null }>({ version: null, at: null });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const savedRef = useRef<string>('');
  const histRef = useRef<History | null>(null);
  histRef.current = hist;
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageW, setStageW] = useState(1000);

  const load = useCallback(async () => {
    try {
      const r = await api<Loaded>(`/contests/${id}/website`);
      setLoaded(r); setMedia(r.data.media);
      const doc: Doc = { version: r.website.version, themeCode: r.website.themeCode, settings: { ...{ design: {}, identity: {}, seo: {}, nav: {} }, ...r.website.settings }, sections: r.website.sections };
      setHist(initHistory(doc)); savedRef.current = JSON.stringify(cleanDoc(doc));
      setPub({ version: r.website.publishedVersion, at: r.website.publishedAt }); setSave('saved'); setError('');
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Chargement impossible'); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  // Nom, logo, bannière : enregistrés sur l'événement (source unique), puis l'aperçu relit les données de l'événement.
  const refreshData = useCallback(async () => {
    const r = await api<Loaded>(`/contests/${id}/website`);
    setLoaded((cur) => (cur ? { ...cur, data: r.data } : r));
  }, [id]);
  const identity: ContestIdentity = useMemo(() => ({
    saveName: async (name: string) => { await api(`/contests/${id}`, { method: 'PATCH', body: { name } }); await refreshData(); },
    uploadLogo: async (file: File) => { const r = await uploadFile<{ logoKey: string }>(`/contests/${id}/logo`, file); await refreshData(); return r.logoKey; },
    clearLogo: async () => { await api(`/contests/${id}/logo`, { method: 'DELETE' }); await refreshData(); },
    uploadBanner: async (file: File) => { const r = await uploadFile<{ bannerKey: string }>(`/contests/${id}/banner`, file); await refreshData(); return r.bannerKey; },
    clearBanner: async () => { await api(`/contests/${id}/banner`, { method: 'DELETE' }); await refreshData(); },
  }), [id, refreshData]);

  const canEdit = loaded?.myRole === 'owner' || loaded?.myRole === 'manager';
  const isOwner = loaded?.myRole === 'owner';
  const doc = hist?.present ?? null;

  const change: Change = useCallback((fn, tag = '') => {
    if (!canEdit) return;
    setHist((h) => (h ? commit(h, fn(h.present), tag) : h));
  }, [canEdit]);

  // ---------- Enregistrement (automatique après 1,2 s d'inactivité, ou Ctrl+S) ----------
  const persist = useCallback(async () => {
    const h = histRef.current; if (!h || !canEdit) return true;
    const body = cleanDoc(h.present);
    const snap = JSON.stringify(body);
    if (snap === savedRef.current) { setSave('saved'); return true; }
    setSave('saving');
    try {
      const r = await api<{ version: number }>(`/contests/${id}/website`, { method: 'PUT', body });
      savedRef.current = JSON.stringify({ ...body, version: r.version });
      setHist((cur) => (cur ? withVersion(cur, r.version) : cur));
      setSave('saved'); setSaveMsg('');
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'version_conflict') { setSave('conflict'); setSaveMsg(e.message); }
      else { setSave('error'); setSaveMsg(e instanceof ApiError ? (e.details || e.message) : 'Enregistrement impossible'); }
      return false;
    }
  }, [canEdit, id]);

  useEffect(() => {
    if (!doc || !canEdit || save === 'conflict') return;
    const snap = JSON.stringify(cleanDoc(doc));
    if (snap === savedRef.current) return;
    setSave('dirty');
    const t = window.setTimeout(() => { persist(); }, 1200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); persist(); }
      else if (k === 'z' && !e.shiftKey && !(e.target as HTMLElement)?.closest('input, textarea')) { e.preventDefault(); setHist((h) => (h ? undo(h) : h)); }
      else if ((k === 'y' || (k === 'z' && e.shiftKey)) && !(e.target as HTMLElement)?.closest('input, textarea')) { e.preventDefault(); setHist((h) => (h ? redo(h) : h)); }
    };
    const beforeUnload = (e: BeforeUnloadEvent) => { if (save === 'dirty' || save === 'saving' || save === 'error') { e.preventDefault(); } };
    window.addEventListener('keydown', onKey); window.addEventListener('beforeunload', beforeUnload);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', beforeUnload); };
  }, [persist, save]);

  useEffect(() => {
    const el = stageRef.current; if (!el) return;
    const ro = new ResizeObserver(([entry]) => setStageW(entry!.contentRect.width));
    ro.observe(el); return () => ro.disconnect();
  }, [loaded]);

  const upload: Upload = useCallback(async (file) => (await uploadFile<{ key: string }>(`/contests/${id}/website/assets`, file)).key, [id]);

  const publish = async () => {
    if (!isOwner) return;
    if (!(await confirm({ title: 'Publier ce design ?', confirmLabel: 'Publier le site',
      message: 'Il remplacera immédiatement la page publique de l’événement. Les votes ne sont pas ouverts pour autant.' }))) return;
    setBusy(true);
    try {
      if (!(await persist())) return;
      const r = await api<{ publishedVersion: number; publishedAt: string }>(`/contests/${id}/website/publish`, { method: 'POST', body: {} });
      setPub({ version: r.publishedVersion, at: r.publishedAt }); setToast('Site publié');
    } catch (e) { setToast(e instanceof ApiError ? e.message : 'Publication impossible'); } finally { setBusy(false); }
  };

  // Sélection d'une section en cliquant dans l'aperçu
  const onPreviewClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest('[data-section-key]');
    if ((e.target as HTMLElement).closest('a')) e.preventDefault();      // pas de navigation dans l'aperçu
    if ((e.target as HTMLElement).closest('button, input, select, label, summary')) return;   // menus, choix : l'aperçu reste interactif
    if (el) { setSelected(el.getAttribute('data-section-key')); setPanel('sections'); }
  };
  useEffect(() => {
    if (!selected) return;
    document.querySelector(`.se-canvas [data-section-key="${CSS.escape(selected)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selected]);
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(''), 3500); return () => window.clearTimeout(t); }, [toast]);

  const universe = useMemo(() => universeOf(loaded?.data.eventType?.code, loaded?.data.platformCategory?.code), [loaded]);
  const thList = useMemo(() => thematiquesOf(universe), [universe]);
  const th = useMemo(() => thematiqueFor(universe, doc?.themeCode), [universe, doc?.themeCode]);
  const previewTh = previewing ? thList.find((t) => t.id === previewing) ?? null : null;
  // Aperçu d'une thématique avant de l'appliquer : le document affiché change, le document enregistré non.
  const shownDoc = useMemo(() => (doc && previewTh ? applyThematique(doc, previewTh, th) : doc), [doc, previewTh, th]);
  const theme = useMemo(() => loaded?.themes.find((t) => t.code === shownDoc?.themeCode) ?? loaded?.themes[0], [loaded, shownDoc?.themeCode]);
  const resolved = useMemo(() => (shownDoc && theme ? resolveSite(theme, shownDoc.settings, shownDoc.sections) : null), [shownDoc, theme]);
  const data = useMemo(() => (loaded ? { ...loaded.data, media } : null), [loaded, media]);

  if (error) return <div className="se-full se-center"><div className="panel"><h2>Éditeur indisponible</h2><p>{error}</p><Link className="btn btn-primary" href={`/espace/${id}`}>Retour</Link></div></div>;
  if (!loaded || !doc || !resolved || !data || !theme) return <div className="se-full se-center"><p className="muted">Chargement de l’éditeur…</p></div>;

  const width = DEVICE_W[device];
  const zoom = Math.min(1, (stageW - 48) / width);
  const unpublished = pub.version === null || pub.version !== doc.version || save !== 'saved';
  const saveLabel = { saved: 'Enregistré', dirty: 'Modifications en attente…', saving: 'Enregistrement…', error: 'Échec de l’enregistrement', conflict: 'Modifié ailleurs' }[save];
  const applyTh = (next: typeof th) => { change((d) => applyThematique(d, next, th)); setPreviewing(null); setToast(`Thématique « ${next.name} » appliquée. Ctrl+Z pour revenir en arrière.`); };
  const current = PANELS.find((p) => p.id === panel)!;
  const step = STEP_OF[panel];
  const nextStep = STEPS.find((x) => x.n === step + 1);
  const devices = (
    <div className="se-devices" role="group" aria-label="Taille d’écran de l’aperçu">
      {(['desktop', 'tablet', 'mobile'] as Device[]).map((d) => (
        <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)} title={{ desktop: 'Ordinateur', tablet: 'Tablette', mobile: 'Mobile' }[d]}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={{ desktop: 'M3 5h18v11H3zM8 20h8M12 16v4', tablet: 'M6 3h12v18H6zM11 18h2', mobile: 'M8 3h8v18H8zM11 18h2' }[d]} /></svg>
          <span className="se-hide-sm">{{ desktop: 'Ordinateur', tablet: 'Tablette', mobile: 'Mobile' }[d]}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="se-full">
      {dialog}
      <header className="se-top">
        <Link href={`/espace/${id}`} className="se-back" aria-label="Retour à la gestion de l’événement">←</Link>
        <div className="se-title"><strong>{loaded.data.contest.name}</strong><span>Mini-site · {th.name}</span></div>
        <ol className="se-steps" aria-label="Étapes du mini-site">
          {STEPS.map((st) => (
            <li key={st.n}><button type="button" aria-current={STEP_OF[panel] === st.n ? 'step' : undefined} className={STEP_OF[panel] > st.n ? 'is-done' : ''} onClick={() => goPanel(st.first)}>
              <span>{st.n}</span>{st.label}</button></li>
          ))}
        </ol>
        {devices}
        <div className="se-history">
          <button type="button" onClick={() => setHist((h) => (h ? undo(h) : h))} disabled={!canUndo(hist!) || !canEdit} title="Annuler (Ctrl+Z)" aria-label="Annuler">↶</button>
          <button type="button" onClick={() => setHist((h) => (h ? redo(h) : h))} disabled={!canRedo(hist!) || !canEdit} title="Rétablir (Ctrl+Maj+Z)" aria-label="Rétablir">↷</button>
        </div>
        <span className={`se-save se-save-${save}`} role="status" title={saveMsg || undefined}>{canEdit ? saveLabel : 'Lecture seule'}</span>
        {canEdit && <button type="button" className="btn btn-ghost sm" onClick={() => persist()} disabled={save === 'saved' || save === 'saving'}>Enregistrer</button>}
        {isOwner && <button type="button" className="btn btn-primary sm" onClick={publish} disabled={busy || save === 'conflict'}>{busy ? 'Publication…' : unpublished ? 'Publier' : 'Publié'}</button>}
      </header>
      {(save === 'conflict' || save === 'error') && (
        <div className="se-alert" role="alert">{saveMsg} {save === 'conflict' && <button type="button" className="btn btn-ghost sm" onClick={() => load()}>Recharger</button>}{save === 'error' && <button type="button" className="btn btn-ghost sm" onClick={() => persist()}>Réessayer</button>}</div>
      )}
      <div className="se-body">
        <aside className="se-side" aria-label="Personnalisation">
          <nav className="se-rail" role="tablist" aria-orientation="vertical" aria-label="Rubriques">
            {PANELS.map((p, i) => (
              <div key={p.id} className="se-rail-item">
                {(i === 0 || STEP_OF[PANELS[i - 1]!.id] !== STEP_OF[p.id]) && <span className="se-rail-step" aria-hidden="true">{STEP_OF[p.id]}</span>}
                <button type="button" role="tab" aria-selected={panel === p.id} onClick={() => goPanel(p.id)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={p.icon} /></svg><span>{p.label}</span>
                </button>
              </div>
            ))}
          </nav>
          <div className="se-panel" role="tabpanel" aria-label={current.label}>
            <h2 className="se-panel-title">{{ identite: 'Identité', medias: 'Médias', thematique: 'Thématique', couleurs: 'Couleurs et typographie', fond: 'Arrière-plan', navigation: 'Navigation', sections: 'Sections et contenus', participants: 'Participants', classement: 'Classement', publication: 'Prévisualisation et publication' }[panel]}</h2>
            {panel === 'identite' && <IdentityPanel canEdit={canEdit} data={data} identity={identity} />}
            {panel === 'medias' && <><SiteMediaFields doc={doc} change={change} upload={upload} canEdit={canEdit} data={data} identity={identity} /><MediaPanel contestId={id} media={media} setMedia={setMedia} canEdit={canEdit} /></>}
            {panel === 'thematique' && <ThematiquePanel list={thList} current={th} previewing={previewing} canEdit={canEdit} onPreview={setPreviewing} onApply={applyTh}
              renderPreview={(t) => <ThematiqueLivePreview doc={doc} target={t} current={th} themes={loaded.themes} data={data} />} />}
            {panel === 'couleurs' && <ColorsPanel doc={doc} change={change} th={th} canEdit={canEdit} />}
            {panel === 'fond' && <BackgroundPanel doc={doc} change={change} th={th} upload={upload} canEdit={canEdit} />}
            {panel === 'navigation' && <NavPanel doc={doc} change={change} th={th} canEdit={canEdit} />}
            {panel === 'sections' && <SectionsPanel doc={doc} change={change} selected={selected} setSelected={setSelected} upload={upload} data={data} canEdit={canEdit} themeLayouts={theme.defaults.layouts} />}
            {panel === 'participants' && <ParticipantsPanel doc={doc} change={change} canEdit={canEdit} data={data} th={th} />}
            {panel === 'classement' && <RankingPanel doc={doc} change={change} canEdit={canEdit} data={data} th={th} />}
            {nextStep && <div className="se-next"><button type="button" className="btn btn-primary block" onClick={() => goPanel(nextStep.first)}>Étape suivante : {nextStep.label.toLowerCase()}</button></div>}
            {panel === 'publication' && <>
              <a className="btn btn-ghost block se-fullpreview" href={`/espace/${id}/site/apercu`} target="_blank" rel="noopener noreferrer">Ouvrir l’aperçu en plein écran (brouillon)</a>
              <div className="se-publish-box">
                <p className="se-hint">Vérifiez le rendu sur les trois tailles d’écran avant de publier. Vos modifications sont enregistrées automatiquement en brouillon ; le public ne les voit qu’après publication.</p>
                {devices}
                {isOwner ? <button type="button" className="btn btn-primary block" onClick={publish} disabled={busy || save === 'conflict'}>{busy ? 'Publication…' : unpublished ? 'Publier le site' : 'Site publié'}</button>
                  : <p className="se-hint">Seul le propriétaire de l’événement peut publier.</p>}
              </div>
              <SettingsPanel doc={doc} change={change} canEdit={canEdit} isOwner={isOwner} contestId={id} slug={data.contest.slug} website={loaded.website}
                published={pub} onUnpublished={() => { setPub({ version: null, at: null }); setToast('Le site public est revenu à la page standard.'); }} />
            </>}
          </div>
        </aside>
        <div className="se-stage" ref={stageRef}>
          {previewTh && (
            <div className="se-preview-bar" role="status">
              <span>Aperçu de la thématique <b>{previewTh.name}</b> — rien n’est encore modifié.</span>
              <button type="button" className="btn btn-ghost sm" onClick={() => setPreviewing(null)}>Annuler</button>
              {canEdit && <button type="button" className="btn btn-primary sm" onClick={() => applyTh(previewTh)}>Appliquer</button>}
            </div>
          )}
          <div className="se-device" style={{ width: width * zoom } as CSSProperties} data-device={device}>
            <div className="se-canvas" style={{ width, zoom } as CSSProperties} onClickCapture={onPreviewClick}>
              {selected && <style>{`.se-canvas [data-section-key="${selected.replace(/[^a-z0-9-]/g, '')}"]{outline:3px solid #2563EB;outline-offset:-3px}`}</style>}
              <SiteRenderer site={resolved} data={data} base={`/${data.contest.slug}`} preview />
            </div>
          </div>
          <p className="se-stage-note">Aperçu {device === 'desktop' ? 'ordinateur' : device === 'tablet' ? 'tablette' : 'mobile'} · {width} px · cliquez une section pour la modifier{pub.version !== null ? ` · publié le ${new Date(pub.at!).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'short', timeStyle: 'short' })}` : ' · jamais publié'}</p>
        </div>
      </div>
      {toast && <div className="se-toast" role="status">{toast}</div>}
      <div className="se-mobile-note">L’éditeur est conçu pour un écran d’ordinateur ou de tablette. Sur téléphone, l’aperçu reste consultable.</div>
    </div>
  );
}

/**
 * Vrai aperçu d'une thématique (capture 12) : le site de l'événement, avec ses vrais contenus, rendu dans cette
 * thématique puis réduit. Rendu seulement quand la carte devient visible, pour garder l'éditeur fluide.
 */
function ThematiqueLivePreview({ doc, target, current, themes, data }: { doc: Doc; target: Thematique; current: Thematique; themes: Theme[]; data: SiteData }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setVisible(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  const site = useMemo(() => {
    if (!visible) return null;
    const d = target.id === current.id ? doc : applyThematique(doc, target, current);
    const t = themes.find((x) => x.code === d.themeCode) ?? themes[0];
    return t ? resolveSite(t, d.settings, d.sections) : null;
  }, [visible, doc, target, current, themes]);
  return (
    <div className="se-th-live" ref={ref} aria-hidden="true" inert>
      {site ? <div className="se-th-live-canvas"><SiteRenderer site={site} data={data} base={`/${data.contest.slug}`} preview /></div> : <span className="se-th-live-wait" />}
    </div>
  );
}

export function ImageField({ label, value, onChange, upload, canEdit, hint }: { label: string; value: string | null | undefined; onChange: (k: string | null) => void; upload: Upload; canEdit: boolean; hint?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const src = mediaUrl(value ?? null);
  return (
    <div className="se-field se-image">
      <span className="se-label">{label}</span>
      <div className="se-image-row">
        <div className="se-thumb">{src ? <img src={src} alt="" /> : <span>Aucune</span>}</div>
        {canEdit && <div className="se-image-actions">
          <label className="btn btn-ghost sm">{busy ? 'Envoi…' : value ? 'Remplacer' : 'Choisir une image'}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
              setBusy(true); setErr('');
              try { onChange(await upload(f)); } catch (x) { setErr(x instanceof ApiError ? x.message : 'Envoi impossible'); } finally { setBusy(false); }
            }} />
          </label>
          {value && <button type="button" className="btn btn-link sm" onClick={() => onChange(null)}>Retirer</button>}
        </div>}
      </div>
      {hint && <small className="se-hint">{hint}</small>}
      {err && <small className="error">{err}</small>}
    </div>
  );
}

export type { Section };
