'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { MODULE_LABEL, useCatalog } from '../../lib/catalog';
import { eventModules, eventTypeName, isTicketingOnly, typesForFormat, type MyContest, type Role } from '../../lib/creator';
import TeamTab from './TeamTab';

/** Paramètres : type d'événement (brouillon), rubriques actives, équipe, suppression du brouillon. */
export default function ParamsTab({ contest, role, reload }: { contest: MyContest; role: Role; reload: () => Promise<void> }) {
  const router = useRouter();
  const { eventTypes: allTypes } = useCatalog();
  // Seuls les types compatibles avec le format de l'événement sont proposés (la base applique la même règle).
  const eventTypes = allTypes ? typesForFormat(allTypes, isTicketingOnly(contest) ? 'ticketing_only' : 'voting') : null;
  const isOwner = role === 'owner';
  const [type, setType] = useState(contest.eventType ?? 'contest');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [saved, setSaved] = useState(false);
  const canChangeType = isOwner && contest.status === 'draft';
  const selected = eventTypes?.find((t) => t.code === type);

  const saveType = async () => {
    setBusy(true); setError(null); setSaved(false);
    try { await api(`/contests/${contest.id}`, { method: 'PATCH', body: { eventType: type } }); await reload(); setSaved(true); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  };
  const deleteDraft = async () => {
    if (!window.confirm('Supprimer définitivement ce brouillon ?')) return;
    try { await api(`/contests/${contest.id}`, { method: 'DELETE' }); router.push('/espace'); } catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur'); }
  };

  return (
    <section>
      <div className="panel">
        <h3>Type d’événement</h3>
        {canChangeType ? (
          <>
            <label className="field"><span>Type</span>
              <select className="input" value={type} onChange={(e) => { setType(e.target.value); setSaved(false); }} aria-label="Type d’événement">
                {(eventTypes ?? []).map((t) => <option key={t.code} value={t.code}>{t.label.fr}</option>)}
                {eventTypes && !eventTypes.some((t) => t.code === type) && <option value={type}>{eventTypeName(contest)}</option>}
              </select></label>
            {selected && !isTicketingOnly(contest) && <p className="muted small">Rubriques proposées : {[...selected.defaultModules, ...selected.allowedModules].map((m) => MODULE_LABEL[m]).join(', ') || 'mini-site uniquement'}.</p>}
            <button type="button" className="btn btn-outline" disabled={busy || type === contest.eventType} onClick={saveType}>{busy ? 'Enregistrement…' : 'Changer le type'}</button>
            {saved && <span className="muted small"> Type enregistré.</span>}
          </>
        ) : (
          <p>{eventTypeName(contest)} <span className="muted small">— {contest.status === 'draft' ? 'seul le propriétaire peut changer le type.' : 'le type n’est plus modifiable après la publication.'}</span></p>
        )}
        {isTicketingOnly(contest)
          ? <p className="muted small">Format : <b>billetterie seule</b> (choisi à la création, définitif). Rubriques : billetterie, mini-site, paiements et statistiques. Aucun vote.</p>
          : <p className="muted small">Rubriques actives pour ce type : {[...eventModules(contest)].map((m) => MODULE_LABEL[m]).join(', ') || 'mini-site uniquement'}. La billetterie s’active ou se désactive dans sa rubrique.</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {role !== 'viewer' && <div className="panel"><h3>Équipe</h3><TeamTab contestId={contest.id} isOwner={isOwner} /></div>}
      {isOwner && contest.status === 'draft' && (
        <div className="panel danger-zone"><h3>Zone sensible</h3><button type="button" className="btn btn-ghost danger" onClick={deleteDraft}>Supprimer ce brouillon</button></div>
      )}
    </section>
  );
}
