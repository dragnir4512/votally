'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api, ApiError } from '../../lib/client';
import { uploadFile } from '../../lib/upload';
import { mediaUrl } from '../../lib/format';
import { resolveSite, type Media, type Section, type SiteData, type Theme } from '../../lib/site/model';
import { applyTheme, canRedo, canUndo, cleanDoc, commit, initHistory, redo, undo, withVersion, type Doc, type History } from '../../lib/site/editor-state';
import SiteRenderer from '../site/SiteRenderer';
import SectionsPanel from './SectionsPanel';
import DesignPanel from './DesignPanel';
import { MediaPanel, SettingsPanel, ThemesPanel } from './OtherPanels';

type Role = 'owner' | 'manager' | 'viewer';
interface Loaded {
  website: Doc & { publishedVersion: number | null; publishedAt: string | null; customDomain: string | null; domainToken: string | null; domainVerifiedAt: string | null; hasUnpublishedChanges: boolean };
  themes: Theme[]; data: SiteData; myRole: Role;
}
type Save = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';
type Panel = 'sections' | 'design' | 'themes' | 'media' | 'settings';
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
  const [panel, setPanel] = useState<Panel>('sections');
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
    if (!window.confirm('Publier ce design ? Il remplacera immédiatement la page publique de l’événement. (Les votes ne sont pas ouverts pour autant.)')) return;
    setBusy(true);
    try {
      if (!(await persist())) return;
      const r = await api<{ publishedVersion: number; publishedAt: string }>(`/contests/${id}/website/publish`, { method: 'POST', body: {} });
      setPub({ version: r.publishedVersion, at: r.publishedAt }); setToast('Site publié ✓');
    } catch (e) { setToast(e instanceof ApiError ? e.message : 'Publication impossible'); } finally { setBusy(false); }
  };

  // Sélection d'une section en cliquant dans l'aperçu
  const onPreviewClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest('[data-section-key]');
    if ((e.target as HTMLElement).closest('a')) e.preventDefault();      // pas de navigation dans l'aperçu
    if (el) { setSelected(el.getAttribute('data-section-key')); setPanel('sections'); }
  };
  useEffect(() => {
    if (!selected) return;
    document.querySelector(`.se-canvas [data-section-key="${CSS.escape(selected)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selected]);
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(''), 3500); return () => window.clearTimeout(t); }, [toast]);

  const theme = useMemo(() => loaded?.themes.find((t) => t.code === doc?.themeCode) ?? loaded?.themes[0], [loaded, doc?.themeCode]);
  const resolved = useMemo(() => (doc && theme ? resolveSite(theme, doc.settings, doc.sections) : null), [doc, theme]);
  const data = useMemo(() => (loaded ? { ...loaded.data, media } : null), [loaded, media]);

  if (error) return <div className="se-full se-center"><div className="panel"><h2>Éditeur indisponible</h2><p>{error}</p><Link className="btn btn-primary" href={`/espace/${id}`}>Retour</Link></div></div>;
  if (!loaded || !doc || !resolved || !data || !theme) return <div className="se-full se-center"><p className="muted">Chargement de l’éditeur…</p></div>;

  const width = DEVICE_W[device];
  const zoom = Math.min(1, (stageW - 48) / width);
  const unpublished = pub.version === null || pub.version !== doc.version || save !== 'saved';
  const saveLabel = { saved: 'Enregistré', dirty: 'Modifications en attente…', saving: 'Enregistrement…', error: 'Échec de l’enregistrement', conflict: 'Modifié ailleurs' }[save];

  return (
    <div className="se-full">
      <header className="se-top">
        <Link href={`/espace/${id}`} className="se-back" aria-label="Retour à la gestion de l’événement">←</Link>
        <div className="se-title"><strong>{loaded.data.contest.name}</strong><span>Mini-site · {theme.label.fr}</span></div>
        <div className="se-devices" role="group" aria-label="Taille d’écran de l’aperçu">
          {(['desktop', 'tablet', 'mobile'] as Device[]).map((d) => (
            <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)} title={{ desktop: 'Ordinateur', tablet: 'Tablette', mobile: 'Mobile' }[d]}>
              <span aria-hidden>{{ desktop: '🖥', tablet: '▭', mobile: '▯' }[d]}</span><span className="se-hide-sm">{{ desktop: 'Ordinateur', tablet: 'Tablette', mobile: 'Mobile' }[d]}</span>
            </button>
          ))}
        </div>
        <div className="se-history">
          <button type="button" onClick={() => setHist((h) => (h ? undo(h) : h))} disabled={!canUndo(hist!) || !canEdit} title="Annuler (Ctrl+Z)" aria-label="Annuler">↶</button>
          <button type="button" onClick={() => setHist((h) => (h ? redo(h) : h))} disabled={!canRedo(hist!) || !canEdit} title="Rétablir (Ctrl+Maj+Z)" aria-label="Rétablir">↷</button>
        </div>
        <span className={`se-save se-save-${save}`} role="status" title={saveMsg || undefined}>{canEdit ? saveLabel : 'Lecture seule'}</span>
        {canEdit && <button type="button" className="btn btn-ghost sm" onClick={() => persist()} disabled={save === 'saved' || save === 'saving'}>Enregistrer</button>}
        {isOwner && <button type="button" className="btn btn-primary sm" onClick={publish} disabled={busy || save === 'conflict'}>{busy ? 'Publication…' : unpublished ? 'Publier' : 'Publié ✓'}</button>}
      </header>
      {(save === 'conflict' || save === 'error') && (
        <div className="se-alert" role="alert">{saveMsg} {save === 'conflict' && <button type="button" className="btn btn-ghost sm" onClick={() => load()}>Recharger</button>}{save === 'error' && <button type="button" className="btn btn-ghost sm" onClick={() => persist()}>Réessayer</button>}</div>
      )}
      <div className="se-body">
        <aside className="se-side" aria-label="Personnalisation">
          <nav className="se-tabs" role="tablist">
            {([['sections', 'Sections'], ['design', 'Style'], ['themes', 'Thèmes'], ['media', 'Médias'], ['settings', 'Réglages']] as [Panel, string][]).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={panel === k} onClick={() => setPanel(k)}>{l}</button>
            ))}
          </nav>
          <div className="se-panel">
            {panel === 'sections' && <SectionsPanel doc={doc} change={change} selected={selected} setSelected={setSelected} upload={upload} data={data} canEdit={canEdit} themeLayouts={theme.defaults.layouts} />}
            {panel === 'design' && <DesignPanel doc={doc} change={change} theme={theme} upload={upload} canEdit={canEdit} contestLogoKey={typeof data.contest.theme?.logoKey === 'string' ? data.contest.theme.logoKey : null} contestBannerKey={data.contest.bannerKey} />}
            {panel === 'themes' && <ThemesPanel themes={loaded.themes} current={doc.themeCode} canEdit={canEdit} onApply={(code) => { change((d) => applyTheme(d, code)); setToast('Thème appliqué. Ctrl+Z pour revenir en arrière.'); }} />}
            {panel === 'media' && <MediaPanel contestId={id} media={media} setMedia={setMedia} canEdit={canEdit} />}
            {panel === 'settings' && <SettingsPanel doc={doc} change={change} canEdit={canEdit} isOwner={isOwner} contestId={id} slug={data.contest.slug} website={loaded.website}
              published={pub} onUnpublished={() => { setPub({ version: null, at: null }); setToast('Le site public est revenu à la page standard.'); }} />}
          </div>
        </aside>
        <div className="se-stage" ref={stageRef}>
          <div className="se-device" style={{ width: width * zoom } as CSSProperties} data-device={device}>
            <div className="se-canvas" style={{ width, zoom } as CSSProperties} onClickCapture={onPreviewClick}>
              {selected && <style>{`.se-canvas [data-section-key="${selected.replace(/[^a-z0-9-]/g, '')}"]{outline:3px solid #4f6bff;outline-offset:-3px}`}</style>}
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
