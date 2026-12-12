'use client';
import { useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { mediaUrl } from '../../lib/format';
import { uploadFile } from '../../lib/upload';
import { formFromContest, isTicketingOnly, type MyContest } from '../../lib/creator';
import ContestForm from './ContestForm';
import TicketingEventForm from './TicketingEventForm';

/** Informations générales : identité visuelle et formulaire de l'événement (les packs sont dans « Votes », la suppression dans « Paramètres »). */
export default function SettingsTab({ contest, canEdit, isOwner, reload }: { contest: MyContest; canEdit: boolean; isOwner: boolean; reload: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const logo = async (file: File | undefined) => {
    if (!file) return; setError(null);
    try { await uploadFile(`/contests/${contest.id}/logo`, file); await reload(); } catch (err) { setError(err instanceof ApiError ? err.message : 'Erreur'); }
  };

  const banner = async (file: File | undefined) => {
    if (!file) return; setError(null);
    try { await uploadFile(`/contests/${contest.id}/banner`, file); await reload(); } catch (err) { setError(err instanceof ApiError ? err.message : 'Erreur'); }
  };

  if (!canEdit) return <p className="muted">Seuls le propriétaire et les gestionnaires peuvent modifier les paramètres.</p>;
  return (
    <section>
      <div className="panel">
        <h3>Logo de l’événement</h3>
        {typeof contest.theme?.logoKey === 'string' && <img className="contest-logo-preview" src={mediaUrl(contest.theme.logoKey) ?? undefined} alt="Logo de l’événement" />}
        <label className="btn btn-outline sm filebtn">{typeof contest.theme?.logoKey === 'string' ? 'Changer le logo' : 'Ajouter un logo'}<input type="file" accept="image/*" hidden onChange={(e) => { logo(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <p className="muted small">Image carrée, recadrée automatiquement en WebP.</p>
      </div>
      <div className="panel">
        <h3>Bannière</h3>
        {contest.bannerKey && <img className="bannerprev" src={mediaUrl(contest.bannerKey)!} alt="Bannière de l’événement" />}
        <label className="btn btn-outline sm filebtn">{contest.bannerKey ? 'Changer la bannière' : 'Ajouter une bannière'}<input type="file" accept="image/*" hidden onChange={(e) => { banner(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <p className="muted small">Image large (idéalement 1600×600). Recadrée automatiquement.</p>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="panel">
        {isTicketingOnly(contest) ? (
          <TicketingEventForm contest={contest} isOwner={isOwner} submitLabel="Enregistrer" onSaved={() => reload()} />
        ) : (
        <ContestForm initial={formFromContest(contest)} locked={contest.status !== 'draft'} existingTheme={contest.theme} hasExistingPassword={contest.hasPassword} isOwner={isOwner} submitLabel="Enregistrer"
          onSubmit={async (body) => { await api(`/contests/${contest.id}`, { method: 'PATCH', body }); await reload(); }} />
        )}
      </div>

    </section>
  );
}
