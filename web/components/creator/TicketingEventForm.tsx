'use client';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { uploadFile } from '../../lib/upload';
import { mediaUrl } from '../../lib/format';
import { useCatalog } from '../../lib/catalog';
import { eventInfoOf, type MyContest } from '../../lib/creator';
import { SiteColorLink } from './ContestForm';

function L({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small className="muted">{hint}</small>}</label>;
}

type V = {
  name: string; organizerName: string; categoryCode: string; description: string; tagline: string; rules: string;
  date: string; startTime: string; doorsTime: string; venue: string; city: string; practicalInfo: string; instructions: string;
  contactEmail: string; contactPhone: string; websiteUrl: string; instagramUrl: string; facebookUrl: string;
  visibility: 'public' | 'private'; accessPassword: string; listedInDiscovery: boolean; defaultLocale: 'fr' | 'en'; primaryColor: string;
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const nz = (s: string) => (s.trim() === '' ? null : s.trim());

function initialValues(c?: MyContest): V {
  const sc = (c?.siteContent ?? {}) as Record<string, unknown>;
  const e = c ? eventInfoOf(c) : {};
  return {
    name: c?.name ?? '', organizerName: c?.organizerName ?? '', categoryCode: c?.categoryCode ?? '', description: c?.description ?? '',
    tagline: str(sc.tagline), rules: c?.rules ?? '',
    date: e.date ?? '', startTime: e.startTime ?? '', doorsTime: e.doorsTime ?? '', venue: e.venue ?? str(sc.location), city: e.city ?? '',
    practicalInfo: e.practicalInfo ?? '', instructions: e.instructions ?? '',
    contactEmail: str(sc.contactEmail), contactPhone: str(sc.contactPhone), websiteUrl: str(sc.websiteUrl), instagramUrl: str(sc.instagramUrl), facebookUrl: str(sc.facebookUrl),
    visibility: c?.visibility ?? 'public', accessPassword: '', listedInDiscovery: c?.listedInDiscovery !== false, defaultLocale: c?.defaultLocale ?? 'fr',
    primaryColor: typeof c?.theme?.primaryColor === 'string' ? (c.theme.primaryColor as string) : '#D71920',
  };
}

/**
 * Formulaire d'un événement en billetterie seule (création et modification) : identité, date, horaires, lieu,
 * présentation, contacts et accès. Aucun réglage de vote. Les informations de date et de lieu sont enregistrées
 * dans les réglages des billets (elles s'impriment sur les billets et s'affichent sur la page publique).
 */
export default function TicketingEventForm({ contest, eventType, isOwner = true, submitLabel, siteEditorHref, onSaved }:
  { contest?: MyContest; eventType?: string; isOwner?: boolean; submitLabel: string; siteEditorHref?: string; onSaved: (contestId: string) => Promise<void> | void }) {
  const { categories } = useCatalog();
  const [v, setV] = useState<V>(() => initialValues(contest));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof V>(k: K, val: V[K]) => { setV((x) => ({ ...x, [k]: val })); setSaved(false); };
  const editing = !!contest;
  // Affiche de l'événement : envoyée juste après l'enregistrement (l'événement doit exister pour la recevoir).
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  useEffect(() => {
    if (!image) { setPreview(null); return; }
    const url = URL.createObjectURL(image); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  const currentImage = preview ?? mediaUrl(contest?.bannerKey ?? null);
  const sendImage = async (id: string) => {
    if (!image) return true;
    try { await uploadFile(`/contests/${id}/banner`, image); setImage(null); return true; }
    catch (err) {
      setError(`${editing ? 'Les informations sont enregistrées' : 'L’événement est enregistré'}, mais l’image n’a pas pu être envoyée : ${err instanceof ApiError ? err.message : 'erreur réseau'}. Choisis une autre image ou continue sans image.`);
      return false;
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!editing && v.date && v.date < new Date().toISOString().slice(0, 10)) { setError('La date de l’événement est déjà passée.'); return; }
    if (v.visibility === 'private' && !contest?.hasPassword && v.accessPassword.trim().length < 4) {
      setError('Un mot de passe de 4 caractères minimum est obligatoire pour un événement privé.'); return;
    }
    const event = { date: nz(v.date), startTime: nz(v.startTime), doorsTime: nz(v.doorsTime), venue: nz(v.venue), city: nz(v.city),
      practicalInfo: nz(v.practicalInfo), instructions: nz(v.instructions) };
    const prevSite = (contest?.siteContent ?? {}) as Record<string, unknown>;
    const siteContent = { ...prevSite, tagline: nz(v.tagline), location: [nz(v.venue), nz(v.city)].filter(Boolean).join(', ') || null,
      contactEmail: nz(v.contactEmail), contactPhone: nz(v.contactPhone), websiteUrl: nz(v.websiteUrl), instagramUrl: nz(v.instagramUrl), facebookUrl: nz(v.facebookUrl) };
    const body: Record<string, unknown> = {
      name: v.name.trim(), organizerName: nz(v.organizerName), categoryCode: nz(v.categoryCode), description: nz(v.description), rules: nz(v.rules),
      siteContent, defaultLocale: v.defaultLocale, theme: { ...(contest?.theme ?? {}), primaryColor: v.primaryColor },
    };
    if (isOwner) {
      body.visibility = v.visibility; body.listedInDiscovery = v.listedInDiscovery;
      if (v.visibility === 'public') body.accessPassword = null; else if (v.accessPassword.trim()) body.accessPassword = v.accessPassword.trim();
    }
    setBusy(true);
    try {
      if (!editing) {
        // Déjà créé (l'envoi de l'image avait échoué) : on ne recrée pas l'événement, on retente seulement l'image.
        const id = createdId ?? (await api<{ contest: { id: string } }>('/contests', { body: { ...body, eventMode: 'ticketing_only', eventType, eventInfo: event } })).contest.id;
        setCreatedId(id);
        if (!(await sendImage(id))) return;
        await onSaved(id);
      } else {
        await api(`/contests/${contest!.id}`, { method: 'PATCH', body });
        // Réglages des billets : seules les informations de l'événement changent (apparence et logo conservés).
        const current = await api<{ settings: Record<string, unknown> }>(`/contests/${contest!.id}/ticket-settings`);
        await api(`/contests/${contest!.id}/ticket-settings`, { method: 'PUT', body: { ...current.settings, event } });
        if (!(await sendImage(contest!.id))) return;
        await onSaved(contest!.id);
      }
      setSaved(true);
    } catch (err) { setError(err instanceof ApiError ? err.message : 'Une erreur est survenue'); }
    finally { setBusy(false); }
  };

  return (
    <form className="form" onSubmit={submit}>
      <L label="Nom de l’événement *"><input className="input" required minLength={3} maxLength={120} value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="Concert de fin d’année 2026" /></L>
      <div className="two">
        <L label="Organisateur"><input className="input" maxLength={120} value={v.organizerName} onChange={(e) => set('organizerName', e.target.value)} placeholder="Nom de votre structure" /></L>
        <L label="Catégorie" hint="Sert à classer l’événement dans « Découvrir ».">
          <select className="input" value={v.categoryCode} onChange={(e) => set('categoryCode', e.target.value)} aria-label="Catégorie">
            <option value="">Aucune</option>
            {(categories ?? []).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </select>
        </L>
      </div>

      <section className="form-section" aria-labelledby="tk-image-heading">
        <div className="form-section-heading"><h2 id="tk-image-heading">Image de l’événement</h2><p>Votre affiche ou une photo : elle rend l’événement reconnaissable sur VOTALLY et en tête de sa page.</p></div>
        <div className="tk-image-field">
          {currentImage
            ? <img className="tk-image-preview" src={currentImage} alt="Aperçu de l’image de l’événement" />
            : <div className="tk-image-preview is-empty" aria-hidden="true">Aucune image</div>}
          <div>
            <label className="btn btn-outline sm filebtn">{currentImage ? 'Changer l’image' : 'Ajouter une image'}
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setImage(f); setError(null); setSaved(false); } }} /></label>
            {image && <button type="button" className="btn btn-ghost sm" disabled={busy} onClick={() => setImage(null)}>Retirer</button>}
            <small className="muted">Facultatif. JPEG, PNG ou WebP, 8 Mo maximum. Format paysage conseillé : l’image est recadrée en bandeau (1600 × 600).</small>
          </div>
        </div>
      </section>

      <section className="form-section" aria-labelledby="tk-when-heading">
        <div className="form-section-heading"><h2 id="tk-when-heading">Date et lieu</h2><p>Affichés sur la page publique et imprimés sur les billets.</p></div>
        <div className="two">
          <L label="Date de l’événement"><input className="input" type="date" value={v.date} onChange={(e) => set('date', e.target.value)} /></L>
          <div className="two">
            <L label="Début"><input className="input" type="time" value={v.startTime} onChange={(e) => set('startTime', e.target.value)} /></L>
            <L label="Ouverture des portes"><input className="input" type="time" value={v.doorsTime} onChange={(e) => set('doorsTime', e.target.value)} /></L>
          </div>
        </div>
        <div className="two">
          <L label="Lieu"><input className="input" maxLength={180} value={v.venue} onChange={(e) => set('venue', e.target.value)} placeholder="Palais des sports" /></L>
          <L label="Ville"><input className="input" maxLength={80} value={v.city} onChange={(e) => set('city', e.target.value)} placeholder="Yaoundé" /></L>
        </div>
        <L label="Infos pratiques" hint="Accès, parking, tenue… (600 caractères maximum)."><textarea className="input" rows={2} maxLength={600} value={v.practicalInfo} onChange={(e) => set('practicalInfo', e.target.value)} /></L>
        <L label="Consignes à l’entrée" hint="Imprimées sur le billet (pièce d’identité, objets interdits…)."><textarea className="input" rows={2} maxLength={600} value={v.instructions} onChange={(e) => set('instructions', e.target.value)} /></L>
      </section>

      <section className="form-section" aria-labelledby="tk-about-heading">
        <div className="form-section-heading"><h2 id="tk-about-heading">Présentation</h2><p>Ce que verra le public avant d’acheter.</p></div>
        <L label="Slogan"><input className="input" maxLength={180} value={v.tagline} onChange={(e) => set('tagline', e.target.value)} placeholder="Une soirée inoubliable" /></L>
        <L label="Description"><textarea className="input" rows={4} maxLength={5000} value={v.description} onChange={(e) => set('description', e.target.value)} /></L>
        <L label="Conditions de vente et d’accès" hint="Facultatif : remboursement, âge minimum…"><textarea className="input" rows={3} maxLength={20000} value={v.rules} onChange={(e) => set('rules', e.target.value)} /></L>
        <div className="two">
          <L label="Email de contact"><input className="input" type="email" maxLength={254} value={v.contactEmail} onChange={(e) => set('contactEmail', e.target.value)} /></L>
          <L label="Téléphone de contact"><input className="input" type="tel" maxLength={32} value={v.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} /></L>
        </div>
        <div className="two">
          <L label="Site web"><input className="input" type="url" maxLength={500} value={v.websiteUrl} onChange={(e) => set('websiteUrl', e.target.value)} placeholder="https://" /></L>
          <L label="Instagram"><input className="input" type="url" maxLength={500} value={v.instagramUrl} onChange={(e) => set('instagramUrl', e.target.value)} placeholder="https://" /></L>
        </div>
        <L label="Facebook"><input className="input" type="url" maxLength={500} value={v.facebookUrl} onChange={(e) => set('facebookUrl', e.target.value)} placeholder="https://" /></L>
      </section>

      <div className="two">
        <L label="Accès"><select className="input" disabled={!isOwner} value={v.visibility} onChange={(e) => set('visibility', e.target.value as V['visibility'])}>
          <option value="public">Public</option><option value="private">Privé (mot de passe)</option></select></L>
        {v.visibility === 'private' && <L label="Mot de passe" hint={contest?.hasPassword ? 'Laisser vide pour conserver le mot de passe actuel.' : 'Obligatoire pour un événement privé.'}>
          <input className="input" type="password" disabled={!isOwner} autoComplete="new-password" minLength={4} maxLength={100} required={!contest?.hasPassword} value={v.accessPassword} onChange={(e) => set('accessPassword', e.target.value)} /></L>}
      </div>
      {v.visibility === 'public' && (
        <label className="check-line">
          <input type="checkbox" disabled={!isOwner} checked={v.listedInDiscovery} onChange={(e) => set('listedInDiscovery', e.target.checked)} />
          <span><b>Afficher dans « Découvrir »</b><br /><small className="muted">L’événement publié apparaît dans la page Découvrir (filtre « Billetterie ») et sa catégorie sur VOTALLY.</small></span>
        </label>
      )}
      <div className="two">
        <L label="Langue par défaut"><select className="input" value={v.defaultLocale} onChange={(e) => set('defaultLocale', e.target.value as 'fr' | 'en')}>
          <option value="fr">Français</option><option value="en">English</option></select></L>
        {siteEditorHref ? <SiteColorLink color={v.primaryColor} href={siteEditorHref} />
          : <L label="Couleur principale"><input className="color" type="color" value={v.primaryColor} onChange={(e) => set('primaryColor', e.target.value)} /></L>}
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Enregistrement…' : createdId && image ? 'Réessayer l’envoi de l’image' : submitLabel}</button>
        {createdId && !editing && error && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setImage(null); setError(null); void onSaved(createdId); }}>Continuer sans image</button>}
        {saved && editing && <span className="ok-text" role="status">✓ Enregistré</span>}
      </div>
    </form>
  );
}
