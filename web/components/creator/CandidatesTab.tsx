'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { mediaUrl } from '../../lib/format';
import { uploadFile } from '../../lib/upload';
import { useCatalog } from '../../lib/catalog';
import { cleanProfile, type SetupField } from '../../lib/setup';
import { participantsLabel, parseBulk, publicUrls, type MyCandidate, type MyContest } from '../../lib/creator';
import PosterButton from '../CampaignPoster';
import { Camera, Check, CheckCircle2, ClipboardList, Eye, EyeOff, Image as ImageIcon, Info, Pencil, Plus, Search, Tag, Tags, Trash2, Upload, UserPlus, Users } from 'lucide-react';
import { EmptyState, IconTile, Panel, StatusPill, useConfirm } from '../ui/Kit';

interface Cat { id: string; name: string; isActive: boolean; candidatesCount?: number }
interface Edit { id: string; name: string; description: string; categoryId: string; profile: Record<string, string> }

const asText = (p: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(p ?? {}).map(([k, v]) => [k, v == null ? '' : String(v)]));

/**
 * Participants d'un événement : catégories (Miss, Mister, Meilleur artiste…), fiches adaptées au type d'événement
 * et affiche de campagne avec QR code pour chaque participant (16/12/2026).
 */
export default function CandidatesTab({ contest, candidates, canEdit, reload }: { contest: MyContest; candidates: MyCandidate[]; canEdit: boolean; reload: () => Promise<void> }) {
  const { eventTypes } = useCatalog();
  const fields: SetupField[] = eventTypes?.find((t) => t.code === contest.eventType)?.setup?.fields ?? [];
  const [cats, setCats] = useState<Cat[]>([]);
  const [newCat, setNewCat] = useState('');
  const [name, setName] = useState(''); const [desc, setDesc] = useState(''); const [cat, setCat] = useState(''); const [bulk, setBulk] = useState('');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const base = `/contests/${contest.id}/candidates`;
  const isDraft = contest.status === 'draft';
  const pl = participantsLabel(contest); const one = participantsLabel(contest, false);
  const activeCats = cats.filter((c) => c.isActive);
  const catName = (id: string | null | undefined) => cats.find((c) => c.id === id)?.name ?? null;
  const color = typeof contest.theme?.primaryColor === 'string' ? contest.theme.primaryColor : '#D71920';
  const live = contest.status !== 'draft';

  const loadCats = useCallback(async () => {
    try { setCats((await api<{ categories: Cat[] }>(`/contests/${contest.id}/categories`)).categories); } catch { setCats([]); }
  }, [contest.id]);
  useEffect(() => { loadCats(); }, [loadCats]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); await Promise.all([reload(), loadCats()]); } catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  };

  const addOne = (e: React.FormEvent) => { e.preventDefault(); run(async () => { await api(base, { body: { name: name.trim(), description: desc.trim() || null, categoryId: cat || null } }); setName(''); setDesc(''); }); };
  const addBulk = () => { const list = parseBulk(bulk); if (!list.length) return; run(async () => { await api(base, { body: list.map((c) => ({ ...c, categoryId: cat || null })) }); setBulk(''); }); };
  const save = () => edit && run(async () => {
    await api(`${base}/${edit.id}`, { method: 'PATCH', body: { name: edit.name.trim(), description: edit.description.trim() || null, categoryId: edit.categoryId || null,
      profile: { ...Object.fromEntries(Object.entries(candidates.find((c) => c.id === edit.id)?.profile ?? {}).filter(([k]) => !fields.some((f) => f.key === k))), ...cleanProfile(fields, edit.profile) } } });
    setEdit(null);
  });
  const photo = (c: MyCandidate, file: File | undefined) => file && run(() => uploadFile(`${base}/${c.id}/image`, file));
  const toggle = (c: MyCandidate) => run(() => api(`${base}/${c.id}`, { method: 'PATCH', body: { isActive: !c.isActive } }));
  const { confirm, dialog } = useConfirm();
  const remove = async (c: MyCandidate) => {
    if (await confirm({ title: `Supprimer « ${c.name} » ?`, message: 'Sa fiche et sa photo seront supprimées. Possible uniquement tant que l’événement n’est pas publié.', confirmLabel: 'Supprimer', danger: true }))
      run(() => api(`${base}/${c.id}`, { method: 'DELETE' }));
  };
  const addCat = (e: React.FormEvent) => { e.preventDefault(); const n = newCat.trim(); if (!n) return; run(async () => { await api(`/contests/${contest.id}/categories`, { body: { name: n, sortOrder: cats.length } }); setNewCat(''); }); };
  const toggleCat = (c: Cat) => run(() => api(`/contests/${contest.id}/categories/${c.id}`, { method: 'PATCH', body: { isActive: !c.isActive } }));
  const posterUrl = (c: MyCandidate) => `${publicUrls(contest.slug).best}/c/${c.number}`;

  const [filter, setFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const shown = candidates.filter((c) => (filter === 'all' || (filter === 'none' ? !c.categoryId : c.categoryId === filter))
    && (!query.trim() || `${c.number} ${c.name}`.toLowerCase().includes(query.trim().toLowerCase())));
  const activeCount = candidates.filter((c) => c.isActive).length;
  const withPhoto = candidates.filter((c) => c.imageKey).length;

  return (
    <section className="cands">
      {dialog}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="cands-summary" aria-label="Résumé">
        <span><Users size={16} aria-hidden="true" /><b>{candidates.length}</b> {candidates.length > 1 ? pl.toLowerCase() : one.toLowerCase()}</span>
        <span className="is-ok"><CheckCircle2 size={16} aria-hidden="true" /><b>{activeCount}</b> actif{activeCount > 1 ? 's' : ''}</span>
        <span className={withPhoto < candidates.length ? 'is-warn' : 'is-ok'}><ImageIcon size={16} aria-hidden="true" /><b>{withPhoto}/{candidates.length}</b> avec photo</span>
        {cats.length > 0 && <span><Tags size={16} aria-hidden="true" /><b>{activeCats.length}</b> catégorie{activeCats.length > 1 ? 's' : ''}</span>}
      </div>

      <Panel icon={Tags} tone="brand" title="Catégories" className="cands-cats"
        description="Chaque catégorie a son onglet et son classement sur la page publique. Une catégorie masquée garde ses votes.">
        <ul className="vc-chips">
          {cats.length === 0 && <li className="muted small">Aucune catégorie : un seul classement pour tous les {pl.toLowerCase()}.</li>}
          {cats.map((c) => <li key={c.id}><button type="button" className={c.isActive ? 'on' : ''} disabled={!canEdit || busy} onClick={() => toggleCat(c)} aria-pressed={c.isActive}
            title={c.isActive ? 'Masquer cette catégorie' : 'Afficher cette catégorie'}>{c.isActive ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />} {c.name}{c.candidatesCount ? ` · ${c.candidatesCount}` : ''}</button></li>)}
        </ul>
        {canEdit && <form className="vc-inline" onSubmit={addCat}>
          <input className="input" maxLength={80} value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Nouvelle catégorie (ex. Miss Élégance)" aria-label="Nouvelle catégorie" />
          <button className="btn btn-outline" type="submit" disabled={busy || !newCat.trim()}><Plus size={16} aria-hidden="true" /> Ajouter</button>
        </form>}
      </Panel>

      {candidates.length > 0 && <div className="cands-toolbar">
        {activeCats.length > 0 && <div className="vk-seg" role="tablist" aria-label="Filtrer par catégorie">
          <button type="button" role="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')}>Tous</button>
          {activeCats.map((k) => <button key={k.id} type="button" role="tab" aria-selected={filter === k.id} onClick={() => setFilter(k.id)}>{k.name}</button>)}
          {candidates.some((c) => !c.categoryId) && <button type="button" role="tab" aria-selected={filter === 'none'} onClick={() => setFilter('none')}>Sans catégorie</button>}
        </div>}
        {candidates.length > 6 && <label className="cands-search"><Search size={16} aria-hidden="true" /><input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nom ou numéro" aria-label={`Rechercher un ${one.toLowerCase()}`} /></label>}
      </div>}

      {candidates.length === 0
        ? <EmptyState icon={UserPlus} title={`Aucun ${one.toLowerCase()} pour l’instant`}>{canEdit ? `Ajoute-les un par un ou colle une liste depuis Excel, juste en dessous.` : `Le propriétaire n’a pas encore ajouté de ${pl.toLowerCase()}.`}</EmptyState>
        : shown.length === 0
          ? <EmptyState compact icon={Search} title="Aucun résultat">Essaie un autre nom, un autre numéro ou une autre catégorie.</EmptyState>
          : <ul className="cand-grid">
          {shown.map((c) => {
            const img = mediaUrl(c.imageKey);
            const details = fields.filter((f) => c.profile?.[f.key] != null && String(c.profile?.[f.key]).trim() !== '' && f.type !== 'url');
            const editing = edit?.id === c.id;
            return (
            <li key={c.id} className={`cand-card${c.isActive ? '' : ' is-off'}${editing ? ' is-editing' : ''}`}>
              <div className="cand-photo" style={{ ['--cc' as string]: color }}>
                {img ? <img src={img} alt={`Photo de ${c.name}`} loading="lazy" /> : <span className="cand-initial" aria-hidden="true">{c.name.slice(0, 1)}</span>}
                <span className="cand-num">N° {c.number}</span>
                {canEdit && <label className="cand-photo-btn" title={img ? 'Changer la photo' : 'Ajouter une photo'}>
                  <Camera size={15} aria-hidden="true" /><span>{img ? 'Changer la photo' : 'Ajouter une photo'}</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { photo(c, e.target.files?.[0]); e.target.value = ''; }} />
                </label>}
              </div>
              <div className="cand-body">
                {editing
                  ? <div className="stack cands-edit">
                      <label className="field"><span>Nom</span><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} aria-label="Nom" /></label>
                      <label className="field"><span>Présentation</span><textarea className="input" rows={2} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} aria-label="Présentation" placeholder="Présentation" /></label>
                      {activeCats.length > 0 && <label className="field"><span>Catégorie</span><select className="input" value={edit.categoryId} onChange={(e) => setEdit({ ...edit, categoryId: e.target.value })} aria-label="Catégorie">
                        <option value="">Aucune</option>{activeCats.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>}
                      {fields.map((f) => <label key={f.key} className="field"><span>{f.label}</span>
                        <input className="input" type={f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'} value={edit.profile[f.key] ?? ''} placeholder={f.placeholder}
                          onChange={(e) => setEdit({ ...edit, profile: { ...edit.profile, [f.key]: e.target.value } })} /></label>)}
                    </div>
                  : <>
                      <div className="cand-head">
                        <h4>{c.name}</h4>
                        <StatusPill tone={c.isActive ? 'success' : 'neutral'}>{c.isActive ? 'Actif' : 'Désactivé'}</StatusPill>
                      </div>
                      {catName(c.categoryId) && <span className="cand-cat"><Tag size={12} aria-hidden="true" /> {catName(c.categoryId)}</span>}
                      {details.length > 0 && <ul className="cand-facts">{details.map((f) => <li key={f.key}><span>{f.label}</span><b>{String(c.profile?.[f.key])}</b></li>)}</ul>}
                      {c.description && <p className="cand-desc">{c.description}</p>}
                    </>}
              </div>
              <div className="cand-actions">
                {editing
                  ? <><button className="btn btn-primary sm" type="button" disabled={busy} onClick={save}><Check size={15} aria-hidden="true" /> Enregistrer</button><button className="btn btn-ghost sm" type="button" onClick={() => setEdit(null)}>Annuler</button></>
                  : <>{live && c.isActive && <PosterButton input={{ eventName: contest.name, candidateName: c.name, number: c.number, category: catName(c.categoryId), imageKey: c.imageKey, bannerKey: contest.bannerKey, url: posterUrl(c), color }} className="btn btn-ghost sm" label="Affiche" />}
                      {canEdit && <button className="btn btn-ghost sm" type="button" onClick={() => setEdit({ id: c.id, name: c.name, description: c.description ?? '', categoryId: c.categoryId ?? '', profile: asText(c.profile) })}><Pencil size={14} aria-hidden="true" /> Modifier</button>}
                      {canEdit && <button className="btn btn-ghost sm" type="button" disabled={busy} onClick={() => toggle(c)}>{c.isActive ? <><EyeOff size={14} aria-hidden="true" /> Désactiver</> : <><Eye size={14} aria-hidden="true" /> Activer</>}</button>}
                      {canEdit && isDraft && <button className="btn btn-ghost sm danger" type="button" disabled={busy} onClick={() => remove(c)}><Trash2 size={14} aria-hidden="true" /> Supprimer</button>}</>}
              </div>
            </li>);
          })}
        </ul>}
      <p className="vk-note"><Info size={15} aria-hidden="true" />{isDraft
        ? <span>Les affiches avec QR code seront disponibles dès la publication (le lien de vote n’existe pas avant). Photos : JPEG, PNG ou WebP, 8 Mo maximum.</span>
        : <span>Après publication, un {one.toLowerCase()} ne peut plus être supprimé (son historique de votes est conservé) : désactive-le à la place. « Affiche » crée une image avec sa photo, son numéro et un QR code vers sa page de vote, à partager sur WhatsApp.</span>}</p>

      {canEdit && (
        <div className="cands-add">
          <form className="panel" onSubmit={addOne}>
            <div className="cands-add-head"><IconTile icon={UserPlus} tone="brand" /><div><h3>Ajouter un {one.toLowerCase()}</h3><p className="muted small">La photo et les détails ({fields.map((f) => f.label.toLowerCase()).slice(0, 3).join(', ') || 'présentation'}) s’ajoutent ensuite sur sa carte.</p></div></div>
            <label className="field"><span>Nom *</span><input className="input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field"><span>Présentation</span><input className="input" maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
            {activeCats.length > 0 && <label className="field"><span>Catégorie</span><select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Aucune</option>{activeCats.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>}
            <button className="btn btn-primary" type="submit" disabled={busy || !name.trim()}><Plus size={16} aria-hidden="true" /> Ajouter</button>
          </form>
          <div className="panel">
            <div className="cands-add-head"><IconTile icon={ClipboardList} tone="info" /><div><h3>Importer une liste</h3><p className="muted small">Un {one.toLowerCase()} par ligne : <code>Nom ; présentation (facultatif)</code>. Tu peux coller depuis Excel.{activeCats.length > 0 && ' La catégorie choisie dans le formulaire d’ajout s’applique à toute la liste.'}</p></div></div>
            <textarea className="input" rows={5} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Aïcha Mbarga ; Étudiante, 22 ans\nBrenda Tchoua'} aria-label="Liste à importer" />
            <button className="btn btn-outline" type="button" disabled={busy || !parseBulk(bulk).length} onClick={addBulk}><Upload size={16} aria-hidden="true" /> Importer {parseBulk(bulk).length || ''} {one.toLowerCase()}(s)</button>
          </div>
        </div>
      )}
    </section>
  );
}
