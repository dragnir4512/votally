'use client';
import { useState } from 'react';
import { ImageIcon, LayoutTemplate, PenSquare, Trash2, Upload } from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import { mediaUrl } from '../../lib/format';
import { uploadFile } from '../../lib/upload';
import { formFromContest, isTicketingOnly, type MyContest } from '../../lib/creator';
import { Panel, useConfirm } from '../ui/Kit';
import ContestForm from './ContestForm';
import TicketingEventForm from './TicketingEventForm';

/**
 * Informations générales : identité de l'événement et formulaire.
 * Refonte (capture 20) : le nom, le logo et la bannière sont les mêmes données que dans l'éditeur du mini-site
 * (une seule source en base) ; quand un mini-site existe, sa couleur se règle dans l'éditeur.
 */
export default function SettingsTab({ contest, canEdit, isOwner, reload }: { contest: MyContest; canEdit: boolean; isOwner: boolean; reload: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'logo' | 'banner' | null>(null);
  const { confirm, dialog } = useConfirm();
  const logoKey = typeof contest.theme?.logoKey === 'string' ? contest.theme.logoKey : null;
  const siteEditorHref = contest.siteDraftVersion != null ? `/espace/${contest.id}/site` : undefined;

  const upload = async (kind: 'logo' | 'banner', file: File | undefined) => {
    if (!file) return; setError(null); setBusy(kind);
    try { await uploadFile(`/contests/${contest.id}/${kind}`, file); await reload(); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'L’image n’a pas pu être envoyée.'); }
    finally { setBusy(null); }
  };
  const remove = async (kind: 'logo' | 'banner') => {
    const label = kind === 'logo' ? 'le logo' : 'la bannière';
    if (!(await confirm({ title: `Retirer ${label} ?`, danger: true, confirmLabel: 'Retirer',
      message: `${kind === 'logo' ? 'Le logo' : 'La bannière'} disparaîtra aussi du mini-site et de la page publique. Vous pourrez en ajouter ${kind === 'logo' ? 'un autre' : 'une autre'} à tout moment.` }))) return;
    setError(null); setBusy(kind);
    try { await api(`/contests/${contest.id}/${kind}`, { method: 'DELETE' }); await reload(); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Erreur'); }
    finally { setBusy(null); }
  };

  if (!canEdit) return <p className="muted">Seuls le propriétaire et les gestionnaires peuvent modifier les paramètres.</p>;
  return (
    <section className="vk-stack">
      {dialog}
      <div className="vk-identity-grid">
        <Panel icon={ImageIcon} title="Logo de l’événement" description="Image carrée, recadrée automatiquement.">
          <div className="vk-identity-media">
            {logoKey ? <img className="vk-identity-logo" src={mediaUrl(logoKey) ?? undefined} alt="Logo de l’événement" />
              : <div className="vk-identity-empty vk-identity-logo" aria-hidden="true"><ImageIcon size={28} /></div>}
            <div className="vk-identity-actions">
              <label className={`vt-btn vt-btn-outline vt-btn-sm filebtn${busy === 'logo' ? ' is-busy' : ''}`}><Upload size={16} aria-hidden="true" />{logoKey ? 'Changer' : 'Ajouter un logo'}
                <input type="file" accept="image/*" hidden disabled={busy !== null} onChange={(e) => { void upload('logo', e.target.files?.[0]); e.target.value = ''; }} /></label>
              {logoKey && <button type="button" className="vt-btn vt-btn-ghost vt-btn-sm" disabled={busy !== null} onClick={() => void remove('logo')}><Trash2 size={16} aria-hidden="true" />Retirer</button>}
            </div>
          </div>
        </Panel>
        <Panel icon={LayoutTemplate} title="Bannière" description="Image large, idéalement 1600×600, recadrée automatiquement.">
          <div className="vk-identity-media vk-identity-media-wide">
            {contest.bannerKey ? <img className="vk-identity-banner" src={mediaUrl(contest.bannerKey)!} alt="Bannière de l’événement" />
              : <div className="vk-identity-empty vk-identity-banner" aria-hidden="true"><LayoutTemplate size={28} /></div>}
            <div className="vk-identity-actions">
              <label className={`vt-btn vt-btn-outline vt-btn-sm filebtn${busy === 'banner' ? ' is-busy' : ''}`}><Upload size={16} aria-hidden="true" />{contest.bannerKey ? 'Changer' : 'Ajouter une bannière'}
                <input type="file" accept="image/*" hidden disabled={busy !== null} onChange={(e) => { void upload('banner', e.target.files?.[0]); e.target.value = ''; }} /></label>
              {contest.bannerKey && <button type="button" className="vt-btn vt-btn-ghost vt-btn-sm" disabled={busy !== null} onClick={() => void remove('banner')}><Trash2 size={16} aria-hidden="true" />Retirer</button>}
            </div>
          </div>
        </Panel>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {siteEditorHref && (
        <p className="vk-shared-note"><PenSquare size={16} aria-hidden="true" />Le nom, le logo et la bannière sont partagés avec le mini-site : une modification ici s’y applique aussitôt, et inversement. La description et les coordonnées alimentent aussi le site, sauf si une section y a son propre texte.</p>
      )}
      <div className="panel">
        {isTicketingOnly(contest) ? (
          <TicketingEventForm contest={contest} isOwner={isOwner} submitLabel="Enregistrer" siteEditorHref={siteEditorHref} onSaved={() => reload()} />
        ) : (
          <ContestForm initial={formFromContest(contest)} locked={contest.status !== 'draft'} existingTheme={contest.theme} hasExistingPassword={contest.hasPassword} isOwner={isOwner} submitLabel="Enregistrer"
            siteEditorHref={siteEditorHref}
            onSubmit={async (body) => { await api(`/contests/${contest.id}`, { method: 'PATCH', body }); await reload(); }} />
        )}
      </div>
    </section>
  );
}
