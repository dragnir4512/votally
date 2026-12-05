'use client';
import { useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { uploadFile } from '../../lib/upload';
import { fontStack, type Media, type Theme } from '../../lib/site/model';
import { setSetting, type Doc } from '../../lib/site/editor-state';
import type { Change } from './SiteEditor';

// ---------- Bibliothèque de thèmes ----------
export function ThemesPanel({ themes, current, onApply, canEdit }: { themes: Theme[]; current: string; onApply: (code: string) => void; canEdit: boolean }) {
  return (
    <div className="se-themes">
      <p className="se-intro">Chaque thème change la structure visuelle complète du site (mise en page des sections, typographie, rythme). Vos contenus et votre logo sont conservés ; ensuite, tout reste personnalisable dans l’onglet Style.</p>
      <ul>
        {themes.map((t) => {
          const c = t.defaults.design.colors;
          return (
            <li key={t.code} className={t.code === current ? 'is-current' : ''}>
              <div className="se-theme-preview" style={{ background: c.background, color: c.text }} aria-hidden>
                <span className="se-theme-bar" style={{ background: c.primary }} />
                <b style={{ fontFamily: fontStack(t.defaults.design.fonts.heading), textTransform: t.defaults.design.headingCase === 'upper' ? 'uppercase' : undefined }}>{t.label.fr}</b>
                <span className="se-theme-dots"><i style={{ background: c.primary }} /><i style={{ background: c.accent }} /><i style={{ background: c.surface, border: `1px solid ${c.text}22` }} /></span>
                <span className="se-theme-btn" style={{ background: c.primary, borderRadius: t.defaults.design.buttonStyle === 'pill' || t.defaults.design.buttonStyle === 'gradient' ? 99 : t.defaults.design.buttonStyle === 'sharp' ? 0 : 6 }} />
              </div>
              <div className="se-theme-info"><b>{t.label.fr}</b><small>{t.description.fr}</small><small className="muted">{t.defaults.design.fonts.heading} · {t.defaults.design.fonts.body}</small></div>
              {t.code === current ? <span className="se-badge">Thème actuel</span>
                : canEdit && <button type="button" className="btn btn-outline sm" onClick={() => onApply(t.code)}>Appliquer</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- Médiathèque (enregistrée immédiatement, hors brouillon) ----------
export function MediaPanel({ contestId, media, setMedia, canEdit }: { contestId: string; media: Media[]; setMedia: (m: Media[] | ((m: Media[]) => Media[])) => void; canEdit: boolean }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [caption, setCaption] = useState('');
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setError('');
    try { await fn(); } catch (e) { setError(e instanceof ApiError ? e.message : 'Action impossible'); } finally { setBusy(''); }
  };
  const photos = media.filter((m) => m.kind === 'photo');
  const videos = media.filter((m) => m.kind === 'video');
  return (
    <div className="se-media">
      <p className="se-intro">Les médias alimentent les sections Galerie photos et Galerie vidéos. Ils sont enregistrés tout de suite et visibles sur le site publié.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <fieldset className="se-group"><legend>Photos ({photos.length})</legend>
        {canEdit && <label className="btn btn-primary block">{busy === 'photo' ? 'Envoi en cours…' : 'Ajouter des photos'}
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={!!busy} onChange={(e) => {
            const files = [...(e.target.files ?? [])]; e.target.value = '';
            run('photo', async () => { for (const f of files.slice(0, 20)) { const r = await uploadFile<{ media: Media }>(`/contests/${contestId}/media/photos`, f); setMedia((m) => [...m, r.media]); } });
          }} />
        </label>}
        <ul className="se-media-grid">
          {photos.map((m) => (
            <li key={m.id}>
              <img src={`/api/media/${m.uploadKey}`} alt="" loading="lazy" />
              <input className="input" placeholder="Légende" defaultValue={m.caption ?? ''} maxLength={300} disabled={!canEdit}
                onBlur={(e) => e.target.value !== (m.caption ?? '') && run('cap', async () => { const r = await api<{ media: Media }>(`/contests/${contestId}/media/${m.id}`, { method: 'PATCH', body: { caption: e.target.value || null } }); setMedia((all) => all.map((x) => (x.id === m.id ? r.media : x))); })} />
              {canEdit && <button type="button" className="btn btn-link sm danger" onClick={() => run('del', async () => { await api(`/contests/${contestId}/media/${m.id}`, { method: 'DELETE' }).catch((e) => { if (!(e instanceof ApiError && e.code === 'empty_response')) throw e; }); setMedia((all) => all.filter((x) => x.id !== m.id)); })}>Retirer</button>}
            </li>
          ))}
        </ul>
      </fieldset>
      <fieldset className="se-group"><legend>Vidéos ({videos.length})</legend>
        <p className="se-hint">Liens YouTube, Vimeo, Facebook, TikTok ou Instagram. Les vidéos ne sont pas hébergées par VOTALLY.</p>
        {canEdit && <form className="se-video-form" onSubmit={(e) => { e.preventDefault(); run('video', async () => { const r = await api<{ media: Media }>(`/contests/${contestId}/media/videos`, { method: 'POST', body: { url: url.trim(), caption: caption.trim() || null } }); setMedia((m) => [...m, r.media]); setUrl(''); setCaption(''); }); }}>
          <input className="input" type="url" required placeholder="https://www.youtube.com/watch?v=…" value={url} onChange={(e) => setUrl(e.target.value)} />
          <input className="input" placeholder="Légende (facultatif)" maxLength={300} value={caption} onChange={(e) => setCaption(e.target.value)} />
          <button className="btn btn-outline sm" disabled={busy === 'video'}>{busy === 'video' ? 'Ajout…' : 'Ajouter la vidéo'}</button>
        </form>}
        <ul className="se-video-list">{videos.map((m) => <li key={m.id}><span><b>{m.caption || 'Vidéo'}</b><small>{m.videoUrl}</small></span>
          {canEdit && <button type="button" className="btn btn-link sm danger" onClick={() => run('del', async () => { await api(`/contests/${contestId}/media/${m.id}`, { method: 'DELETE' }).catch((e) => { if (!(e instanceof ApiError && e.code === 'empty_response')) throw e; }); setMedia((all) => all.filter((x) => x.id !== m.id)); })}>Retirer</button>}</li>)}</ul>
      </fieldset>
    </div>
  );
}

// ---------- Réglages : navigation, référencement, adresse et domaine, publication ----------
type Website = { customDomain: string | null; domainToken: string | null; domainVerifiedAt: string | null };
export function SettingsPanel({ doc, change, canEdit, isOwner, contestId, slug, website, published, onUnpublished }: {
  doc: Doc; change: Change; canEdit: boolean; isOwner: boolean; contestId: string; slug: string; website: Website;
  published: { version: number | null; at: string | null }; onUnpublished: () => void;
}) {
  const nav = doc.settings.nav ?? {}; const seo = doc.settings.seo ?? {};
  const disabled = !canEdit;
  const [domain, setDomain] = useState(website.customDomain ?? '');
  const [dns, setDns] = useState<{ domain: string | null; token: string | null; verified: boolean }>({ domain: website.customDomain, token: website.domainToken, verified: !!website.domainVerifiedAt });
  const [msg, setMsg] = useState('');
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'votally.com';
  const act = async (fn: () => Promise<void>) => { setMsg(''); try { await fn(); } catch (e) { setMsg(e instanceof ApiError ? (e.details || e.message) : 'Action impossible'); } };
  return (
    <div className="se-settings">
      <fieldset className="se-group"><legend>Menu</legend>
        <label className="se-toggle"><input type="checkbox" checked={nav.sticky !== false} disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['nav', 'sticky'], e.target.checked))} /><span>En-tête fixé en haut pendant le défilement</span></label>
        <label className="se-toggle"><input type="checkbox" checked={!!nav.showLang} disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['nav', 'showLang'], e.target.checked))} /><span>Sélecteur de langue FR / EN</span></label>
        <label className="se-field"><span className="se-label">Bouton du menu</span>
          <select className="input" value={nav.ctaTarget ?? ''} disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['nav', 'ctaTarget'], e.target.value))}>
            <option value="">Automatique</option><option value="vote">Voter</option><option value="tickets">Billetterie</option><option value="ranking">Classement</option><option value="none">Aucun bouton</option>
          </select></label>
        <label className="se-field"><span className="se-label">Texte du bouton</span><input className="input" maxLength={40} value={nav.ctaLabel ?? ''} placeholder="Automatique" disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['nav', 'ctaLabel'], e.target.value), 'ctaLabel')} /></label>
      </fieldset>

      <fieldset className="se-group"><legend>Référencement et partage</legend>
        <label className="se-field"><span className="se-label">Titre pour Google ({(seo.title ?? '').length}/70)</span><input className="input" maxLength={70} value={seo.title ?? ''} placeholder="Nom de l’événement" disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['seo', 'title'], e.target.value), 'seoTitle')} /></label>
        <label className="se-field"><span className="se-label">Description ({(seo.description ?? '').length}/170)</span><textarea className="input" rows={3} maxLength={170} value={seo.description ?? ''} placeholder="Accroche ou description de l’événement" disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['seo', 'description'], e.target.value), 'seoDesc')} /></label>
        <label className="se-toggle"><input type="checkbox" checked={!!seo.noIndex} disabled={disabled} onChange={(e) => change((d) => setSetting(d, ['seo', 'noIndex'], e.target.checked))} /><span>Masquer le site des moteurs de recherche</span></label>
        <div className="se-serp" aria-label="Aperçu dans Google"><small>{slug}.{root}</small><b>{seo.title || doc.settings.identity?.siteName || slug}</b><p>{seo.description || 'Description de l’événement…'}</p></div>
      </fieldset>

      <fieldset className="se-group"><legend>Adresse du site</legend>
        <p className="se-hint">Adresse personnalisée incluse : <b>https://{slug}.{root}</b> (modifiable dans Configuration tant que l’événement n’est pas publié).</p>
        {isOwner ? <>
          <label className="se-field"><span className="se-label">Domaine personnalisé (facultatif)</span><input className="input" value={domain} placeholder="monevenement.cm" onChange={(e) => setDomain(e.target.value)} /></label>
          <div className="se-row">
            <button type="button" className="btn btn-outline sm" onClick={() => act(async () => { const r = await api<{ customDomain: string | null; domainToken: string | null }>(`/contests/${contestId}/website/domain`, { method: 'PUT', body: { domain: domain.trim() || null } }); setDns({ domain: r.customDomain, token: r.domainToken, verified: false }); })}>{domain.trim() ? 'Enregistrer le domaine' : 'Retirer le domaine'}</button>
            {dns.domain && !dns.verified && <button type="button" className="btn btn-primary sm" onClick={() => act(async () => { await api(`/contests/${contestId}/website/domain/verify`, { method: 'POST', body: {} }); setDns((x) => ({ ...x, verified: true })); })}>Vérifier</button>}
          </div>
          {dns.domain && (dns.verified ? <p className="se-ok">✓ {dns.domain} est vérifié.</p> : <div className="se-dns">
            <p>Chez votre registraire, ajoutez :</p>
            <code>TXT  _votally.{dns.domain}  →  {dns.token}</code>
            <code>CNAME  {dns.domain}  →  sites.{root}</code>
            <p className="se-hint">Puis cliquez sur Vérifier. La propagation DNS peut prendre quelques heures.</p>
          </div>)}
        </> : <p className="se-hint">Seul le propriétaire peut configurer un domaine personnalisé.</p>}
      </fieldset>

      <fieldset className="se-group"><legend>Publication</legend>
        <p className="se-hint">{published.version ? `Version publiée : n° ${published.version}.` : 'Le design n’a jamais été publié : le public voit la page standard de l’événement.'} Publier le site ne change pas l’ouverture des votes.</p>
        {isOwner && published.version && <button type="button" className="btn btn-ghost sm danger" onClick={() => act(async () => {
          if (!window.confirm('Revenir à la page standard ? Votre brouillon est conservé et pourra être republié.')) return;
          await api(`/contests/${contestId}/website/unpublish`, { method: 'POST', body: {} }); onUnpublished();
        })}>Dépublier ce design</button>}
      </fieldset>
      {msg && <p className="error" role="alert">{msg}</p>}
    </div>
  );
}
