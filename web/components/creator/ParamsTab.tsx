'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { MODULE_LABEL, useCatalog } from '../../lib/catalog';
import { eventModules, eventTypeName, isTicketingOnly, typesForFormat, type MyContest, type Role } from '../../lib/creator';
import TeamTab from './TeamTab';
import { AlertTriangle, Check, LayoutGrid, Trash2, Users } from 'lucide-react';
import { eventTypeIcon, typeLook } from '../../lib/eventIcons';
import { Panel, useConfirm } from '../ui/Kit';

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
  const { confirm, dialog } = useConfirm();
  const look = typeLook(contest.eventType);
  const TypeIcon = eventTypeIcon(contest.eventType);
  const modules = [...eventModules(contest)];

  const saveType = async () => {
    setBusy(true); setError(null); setSaved(false);
    try { await api(`/contests/${contest.id}`, { method: 'PATCH', body: { eventType: type } }); await reload(); setSaved(true); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  };
  const deleteDraft = async () => {
    if (!(await confirm({ title: 'Supprimer définitivement ce brouillon ?', message: 'L’événement, ses candidats et ses réglages seront effacés. Cette action est irréversible.', confirmLabel: 'Supprimer le brouillon', danger: true }))) return;
    try { await api(`/contests/${contest.id}`, { method: 'DELETE' }); router.push('/espace'); } catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur'); }
  };

  return (
    <section className="params">
      {dialog}
      <Panel icon={LayoutGrid} tone="brand" title="Type d’événement" description={canChangeType ? 'Modifiable tant que l’événement est un brouillon.' : contest.status === 'draft' ? 'Seul le propriétaire peut changer le type.' : 'Le type n’est plus modifiable après la publication.'}>
        <div className="type-current" style={{ ['--tc' as string]: look.color }}>
          <span className="type-current-icon"><TypeIcon size={26} aria-hidden="true" /></span>
          <div><strong>{eventTypeName(contest)}</strong><em>{look.tagline}</em></div>
        </div>
        {isTicketingOnly(contest)
          ? <p className="vk-note"><span>Format <b>billetterie seule</b>, choisi à la création et définitif : billetterie, mini-site, paiements et statistiques. Aucun vote.</span></p>
          : <><p className="params-label">Rubriques actives</p>
            <ul className="tc-modules">{modules.length ? modules.map((m) => <li key={m}><Check size={13} aria-hidden="true" /> {MODULE_LABEL[m]}</li>) : <li>Mini-site uniquement</li>}</ul>
            <p className="muted small">La billetterie s’active ou se désactive dans sa propre rubrique.</p></>}
        {canChangeType && (
          <div className="params-change">
            <label className="field"><span>Changer de type</span>
              <select className="input" value={type} onChange={(e) => { setType(e.target.value); setSaved(false); }} aria-label="Type d’événement">
                {(eventTypes ?? []).map((t) => <option key={t.code} value={t.code}>{t.label.fr}</option>)}
                {eventTypes && !eventTypes.some((t) => t.code === type) && <option value={type}>{eventTypeName(contest)}</option>}
              </select></label>
            {selected && !isTicketingOnly(contest) && type !== contest.eventType && <p className="muted small">Rubriques proposées : {[...selected.defaultModules, ...selected.allowedModules].map((m) => MODULE_LABEL[m]).join(', ') || 'mini-site uniquement'}.</p>}
            <button type="button" className="btn btn-outline" disabled={busy || type === contest.eventType} onClick={saveType}>{busy ? 'Enregistrement…' : 'Changer le type'}</button>
            {saved && <span className="vk-saved" role="status"><Check size={14} aria-hidden="true" /> Type enregistré.</span>}
          </div>)}
        {error && <p className="error" role="alert">{error}</p>}
      </Panel>
      {role !== 'viewer' && <Panel icon={Users} tone="info" title="Équipe" description="Les personnes qui t’aident à gérer cet événement."><TeamTab contestId={contest.id} isOwner={isOwner} /></Panel>}
      {isOwner && contest.status === 'draft' && (
        <Panel icon={AlertTriangle} tone="danger" title="Zone sensible" description="Supprimer le brouillon efface l’événement et ses candidats. Impossible après la publication." className="danger-zone">
          <button type="button" className="btn btn-ghost danger" onClick={deleteDraft}><Trash2 size={16} aria-hidden="true" /> Supprimer ce brouillon</button>
        </Panel>
      )}
    </section>
  );
}
