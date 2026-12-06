'use client';

import './ticket-design.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { uploadFile } from '../../lib/upload';
import { mediaUrl } from '../../lib/format';
import { LAYOUT_CHOICES, ticketFontsHref, type TicketEventInfo, type TicketLook, type TicketSettings } from '../../lib/ticket-look';
import TicketArt from '../ticket/TicketArt';

type Payload = {
  settings: TicketSettings; look: TicketLook; event: TicketEventInfo;
  inherited: { venue: string | null; siteLogoKey: string | null }; contest: { name: string; slug: string };
};
type EventField = keyof TicketSettings['event'];

const EMPTY: TicketSettings = { event: {}, logoKey: null, design: {} };
const norm = (s: TicketSettings): TicketSettings => ({ event: { ...s.event }, logoKey: s.logoKey ?? null, design: { ...s.design } });
const isCustom = (s: TicketSettings) => Object.values(s.design).some((v) => v) || !!s.logoKey;
/** Ce qu'on envoie : champs vides retirés, pour garder un JSON propre et reprendre les valeurs automatiques. */
function clean(s: TicketSettings, custom: boolean): TicketSettings {
  const strip = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')) as T;
  return { event: strip(s.event), logoKey: custom ? s.logoKey ?? null : null, design: custom ? strip(s.design) : {} };
}

/** Réglages du billet : informations de l'événement, personnalisation facultative, aperçu en direct. */
export default function TicketDesignPanel({ contestId, canEdit }: { contestId: string; canEdit: boolean }) {
  const [data, setData] = useState<Payload | null>(null);
  const [draft, setDraft] = useState<TicketSettings>(EMPTY);
  const [custom, setCustom] = useState(false);
  const [preview, setPreview] = useState<{ look: TicketLook; event: TicketEventInfo } | null>(null);
  const [device, setDevice] = useState<'mobile' | 'desktop'>('desktop');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    api<Payload>(`/contests/${contestId}/ticket-settings`).then((r) => {
      const s = norm(r.settings);
      setData(r); setDraft(s); setCustom(isCustom(s)); setPreview({ look: r.look, event: r.event });
      setSaved(JSON.stringify(clean(s, isCustom(s))));
    }).catch((e) => setError(e instanceof ApiError ? e.message : 'Impossible de charger les réglages du billet.'));
  }, [contestId]);

  const body = useMemo(() => clean(draft, custom), [draft, custom]);
  const dirty = data !== null && JSON.stringify(body) !== saved;

  // Aperçu en direct : l'API calcule l'apparence finale (thématique + site + réglages), sans rien enregistrer.
  const seq = useRef(0);
  useEffect(() => {
    if (!data) return;
    const n = ++seq.current;
    const t = window.setTimeout(() => {
      api<Payload>(`/contests/${contestId}/ticket-settings/preview`, { body }).then((r) => {
        if (n === seq.current) { setPreview({ look: r.look, event: r.event }); setError(''); }
      }).catch((e) => { if (n === seq.current && e instanceof ApiError && e.status === 400) setError(e.details || e.message); });
    }, 250);
    return () => window.clearTimeout(t);
  }, [body, contestId, data]);

  const fontHref = preview ? ticketFontsHref(preview.look) : null;

  const setEvent = (k: EventField) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, event: { ...d.event, [k]: e.target.value } }));
  const setDesign = (k: keyof TicketSettings['design'], v: string | null) => setDraft((d) => ({ ...d, design: { ...d.design, [k]: v } }));

  const upload = (target: 'logoKey' | 'backgroundImageKey' | 'artImageKey') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setUploading(target); setError('');
    try {
      const { key } = await uploadFile<{ key: string }>(`/contests/${contestId}/website/assets`, file);
      if (target === 'logoKey') setDraft((d) => ({ ...d, logoKey: key })); else setDesign(target, key);
    } catch (err) { setError(err instanceof ApiError ? err.message : 'Envoi de l’image impossible.'); } finally { setUploading(null); }
  };

  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await api<Payload>(`/contests/${contestId}/ticket-settings`, { method: 'PUT', body });
      const s = norm(r.settings);
      setData(r); setDraft(s); setPreview({ look: r.look, event: r.event }); setSaved(JSON.stringify(clean(s, custom)));
      setNotice('Billet enregistré : les prochains téléchargements utiliseront ces réglages, y compris pour les billets déjà vendus.');
    } catch (e) { setError(e instanceof ApiError ? (e.details || e.message) : 'Enregistrement impossible.'); } finally { setBusy(false); }
  };

  const specimen = async () => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/contests/${contestId}/ticket-settings/specimen.pdf`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw new ApiError(j?.error?.message ?? 'Aperçu PDF impossible', 'error', res.status); }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url; link.target = '_blank'; link.rel = 'noopener'; link.download = 'billet-exemple.pdf';
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Aperçu PDF impossible.'); } finally { setBusy(false); }
  };

  const resetDesign = () => { setCustom(false); setDraft((d) => ({ ...d, logoKey: null, design: {} })); };

  if (!data) return <div className="panel contest-panel">{error ? <p className="error" role="alert">{error}</p> : <p className="muted">Chargement des réglages du billet…</p>}</div>;

  const ev = draft.event;
  const d = draft.design;
  const look = preview?.look ?? data.look;
  const ro = !canEdit;
  const imageField = (target: 'logoKey' | 'backgroundImageKey' | 'artImageKey', label: string, hint: string, value: string | null | undefined, clear: () => void) => (
    <div className="tkd-image">
      <div className="tkd-image-thumb">{value ? <img src={mediaUrl(value)!} alt="" /> : <span>Aucune</span>}</div>
      <div>
        <strong>{label}</strong><small>{hint}</small>
        {!ro && <div className="tkd-row">
          <label className="btn btn-ghost sm">{uploading === target ? 'Envoi…' : value ? 'Remplacer' : 'Choisir une image'}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={upload(target)} disabled={!!uploading} />
          </label>
          {value && <button type="button" className="btn btn-ghost sm" onClick={clear}>Retirer</button>}
        </div>}
      </div>
    </div>
  );

  return (
    <div className="panel contest-panel tkd">
      {fontHref && <link rel="stylesheet" href={fontHref} />}
      <div className="contest-panel-heading">
        <div>
          <span className="contest-kicker">BILLET</span>
          <h3>Billet de l’événement</h3>
          <p>Le billet reprend automatiquement le logo, les couleurs et la typographie de ton mini-site. Complète les informations de l’événement ; la personnalisation est facultative.</p>
        </div>
      </div>

      <div className="tkd-grid">
        <div className="tkd-form">
          <fieldset disabled={ro}>
            <legend>Informations de l’événement</legend>
            <p className="muted small">Ces informations figurent sur chaque billet. La date de l’événement est distincte de la date d’achat, ajoutée automatiquement.</p>
            <div className="tkd-fields">
              <label>Date de l’événement<input type="date" value={ev.date ?? ''} onChange={setEvent('date')} /></label>
              <label>Heure de début<input type="time" value={ev.startTime ?? ''} onChange={setEvent('startTime')} /></label>
              <label>Ouverture des portes<input type="time" value={ev.doorsTime ?? ''} onChange={setEvent('doorsTime')} /></label>
              <label>Ville<input value={ev.city ?? ''} onChange={setEvent('city')} maxLength={80} placeholder="Yaoundé" /></label>
              <label className="wide">Lieu / adresse
                <input value={ev.venue ?? ''} onChange={setEvent('venue')} maxLength={180} placeholder={data.inherited.venue ?? 'Palais des Congrès, salle A'} />
                {data.inherited.venue && !ev.venue && <small>Repris du mini-site : « {data.inherited.venue} »</small>}
              </label>
              <label className="wide">Informations pratiques<textarea rows={2} value={ev.practicalInfo ?? ''} onChange={setEvent('practicalInfo')} maxLength={600} placeholder="Parking gratuit · Accès PMR par l’entrée B" /></label>
              <label className="wide">Consignes d’entrée<textarea rows={2} value={ev.instructions ?? ''} onChange={setEvent('instructions')} maxLength={600} placeholder="Pièce d’identité exigée · Tenue de soirée" /></label>
            </div>
          </fieldset>

          <fieldset disabled={ro}>
            <legend>Personnalisation du billet</legend>
            <label className="tkd-switch">
              <input type="checkbox" checked={custom} onChange={(e) => (e.target.checked ? setCustom(true) : resetDesign())} />
              <span><strong>Personnaliser l’apparence</strong><small>{custom ? 'Tes choix remplacent ceux du mini-site sur le billet uniquement.' : `Billet automatique : thématique, couleurs et logo du mini-site.`}</small></span>
            </label>
            {custom && (
              <>
                <div className="tkd-layouts" role="radiogroup" aria-label="Mise en page">
                  {LAYOUT_CHOICES.map((l) => (
                    <button key={l.id} type="button" role="radio" aria-checked={look.layout === l.id} className={`tkd-layout${look.layout === l.id ? ' is-on' : ''}`} onClick={() => setDesign('layout', l.id)}>
                      <span className={`tkd-layout-mini is-${l.id}`} aria-hidden="true" style={{ ['--p' as string]: look.colors.primary, ['--a' as string]: look.colors.accent }}><i /><b /><b /><em /></span>
                      <strong>{l.label}</strong><small>{l.hint}</small>
                    </button>
                  ))}
                </div>
                <div className="tkd-fields">
                  <label>Couleur principale
                    <span className="tkd-color"><input type="color" value={d.primary ?? look.colors.primary} onChange={(e) => setDesign('primary', e.target.value.toUpperCase())} />{d.primary ?? 'Du mini-site'}</span>
                  </label>
                  <label>Couleur d’accent
                    <span className="tkd-color"><input type="color" value={d.accent ?? look.colors.accent} onChange={(e) => setDesign('accent', e.target.value.toUpperCase())} />{d.accent ?? 'Du mini-site'}</span>
                  </label>
                  {(d.primary || d.accent) && <button type="button" className="btn btn-ghost sm tkd-reset" onClick={() => setDraft((x) => ({ ...x, design: { ...x.design, primary: null, accent: null } }))}>Reprendre les couleurs du site</button>}
                  <label className="wide">Texte personnalisé<input value={d.customText ?? ''} onChange={(e) => setDesign('customText', e.target.value)} maxLength={140} placeholder="Tenue de soirée exigée · Merci de votre soutien" /></label>
                </div>
                {imageField('logoKey', 'Logo du billet', data.inherited.siteLogoKey ? 'Par défaut, le logo du mini-site est utilisé.' : 'Aucun logo sur le mini-site : tu peux en ajouter un pour le billet.', draft.logoKey, () => setDraft((x) => ({ ...x, logoKey: null })))}
                {imageField('backgroundImageKey', 'Image de fond', look.layout === 'affiche' ? 'Assombrie pour garder le texte lisible.' : 'Utilisée avec la mise en page « Affiche ».', d.backgroundImageKey, () => setDesign('backgroundImageKey', null))}
                {imageField('artImageKey', 'Élément graphique', 'Petit visuel carré (emblème, trophée, couronne…).', d.artImageKey, () => setDesign('artImageKey', null))}
              </>
            )}
            <p className="muted small">Le nom de l’événement, la date, le lieu, le type de billet, le titulaire, la référence et le QR code figurent toujours sur le billet : ils ne peuvent pas être masqués.</p>
          </fieldset>
        </div>

        <aside className="tkd-preview" aria-label="Aperçu du billet">
          <div className="tkd-preview-head">
            <strong>Aperçu</strong>
            <div className="tkd-seg" role="group" aria-label="Format de l’aperçu">
              <button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>Ordinateur</button>
              <button type="button" aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}>Mobile</button>
            </div>
          </div>
          <div className={`tkd-stage is-${device}`}>
            {preview && (
              <TicketArt look={preview.look} event={preview.event} specimen data={{
                contestName: data.contest.name, ticketType: 'Standard', buyerName: 'Prénom Nom', ticketCode: 'VTL-EXEMPLE',
                orderReference: 'TK-EXEMPLE', purchasedAt: new Date().toISOString(), qrPayload: 'VOTALLY-SPECIMEN-NON-VALABLE', index: 0, total: 1,
              }} />
            )}
          </div>
          <p className="muted small">Acheteur fictif et QR code de démonstration, refusé à l’entrée.</p>
          <button type="button" className="btn btn-ghost sm" disabled={busy} onClick={specimen}>Voir l’exemple en PDF</button>
        </aside>
      </div>

      {canEdit && (
        <div className="tkd-actions">
          <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={save}>{busy ? 'Enregistrement…' : 'Enregistrer le billet'}</button>
          {dirty && <span className="muted small">Modifications non enregistrées : l’aperçu les montre, les billets ne changent qu’après l’enregistrement.</span>}
        </div>
      )}
      {notice && <p className="notice small" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
