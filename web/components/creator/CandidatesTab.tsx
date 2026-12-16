'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { mediaUrl } from '../../lib/format';
import { uploadFile } from '../../lib/upload';
import { useCatalog } from '../../lib/catalog';
import { cleanProfile, type SetupField } from '../../lib/setup';
import { participantsLabel, parseBulk, publicUrls, type MyCandidate, type MyContest } from '../../lib/creator';
import PosterButton from '../CampaignPoster';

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
  const remove = (c: MyCandidate) => { if (window.confirm(`Supprimer « ${c.name} » ?`)) run(() => api(`${base}/${c.id}`, { method: 'DELETE' })); };
  const addCat = (e: React.FormEvent) => { e.preventDefault(); const n = newCat.trim(); if (!n) return; run(async () => { await api(`/contests/${contest.id}/categories`, { body: { name: n, sortOrder: cats.length } }); setNewCat(''); }); };
  const toggleCat = (c: Cat) => run(() => api(`/contests/${contest.id}/categories/${c.id}`, { method: 'PATCH', body: { isActive: !c.isActive } }));
  const posterUrl = (c: MyCandidate) => `${publicUrls(contest.slug).best}/c/${c.number}`;

  return (
    <section className="cands">
      {error && <p className="error" role="alert">{error}</p>}

      <div className="panel cands-cats">
        <div className="cands-cats-head"><h3>Catégories</h3><p className="muted small">Chaque catégorie a son onglet et son classement sur la page publique. Une catégorie retirée est seulement masquée : ses votes sont conservés.</p></div>
        <ul className="vc-chips">
          {cats.length === 0 && <li className="muted small">Aucune catégorie : un seul classement pour tous les {pl.toLowerCase()}.</li>}
          {cats.map((c) => <li key={c.id}><button type="button" className={c.isActive ? 'on' : ''} disabled={!canEdit || busy} onClick={() => toggleCat(c)}
            title={c.isActive ? 'Masquer cette catégorie' : 'Afficher cette catégorie'}>{c.isActive ? '✓' : '○'} {c.name}{c.candidatesCount ? ` · ${c.candidatesCount}` : ''}</button></li>)}
        </ul>
        {canEdit && <form className="vc-inline" onSubmit={addCat}>
          <input className="input" maxLength={80} value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Nouvelle catégorie (ex. Miss Élégance)" aria-label="Nouvelle catégorie" />
          <button className="btn btn-outline" type="submit" disabled={busy || !newCat.trim()}>Ajouter</button>
        </form>}
      </div>

      <div className="tablewrap"><table className="table">
        <thead><tr><th>N°</th><th>Photo</th><th>Nom</th>{activeCats.length > 0 && <th>Catégorie</th>}<th>Statut</th><th /></tr></thead>
        <tbody>
          {candidates.length === 0 && <tr><td colSpan={6} className="muted">Aucun {one.toLowerCase()} pour l&apos;instant.</td></tr>}
          {candidates.map((c) => (
            <tr key={c.id} className={c.isActive ? '' : 'off'}>
              <td>{c.number}</td>
              <td className="thumbcell">{mediaUrl(c.imageKey) ? <img className="thumb" src={mediaUrl(c.imageKey)!} alt="" width={48} height={48} /> : <span className="thumb ph0" aria-hidden>{c.name.slice(0, 1)}</span>}
                {canEdit && <label className="btn btn-ghost sm filebtn">{c.imageKey ? 'Changer' : 'Ajouter'}<input type="file" accept="image/*" hidden onChange={(e) => { photo(c, e.target.files?.[0]); e.target.value = ''; }} /></label>}</td>
              <td>{edit?.id === c.id
                ? <div className="stack cands-edit">
                    <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} aria-label="Nom" />
                    <input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} aria-label="Présentation" placeholder="Présentation" />
                    {fields.map((f) => <label key={f.key} className="field"><span>{f.label}</span>
                      <input className="input" type={f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'} value={edit.profile[f.key] ?? ''} placeholder={f.placeholder}
                        onChange={(e) => setEdit({ ...edit, profile: { ...edit.profile, [f.key]: e.target.value } })} /></label>)}
                  </div>
                : <><strong>{c.name}</strong>{c.description && <div className="muted small">{c.description}</div>}
                    {fields.some((f) => c.profile?.[f.key] != null) && <div className="muted small">{fields.filter((f) => c.profile?.[f.key] != null && f.type !== 'url').map((f) => `${f.label} : ${String(c.profile?.[f.key])}`).join(' · ')}</div>}</>}</td>
              {activeCats.length > 0 && <td>{edit?.id === c.id
                ? <select className="input" value={edit.categoryId} onChange={(e) => setEdit({ ...edit, categoryId: e.target.value })} aria-label="Catégorie">
                    <option value="">Aucune</option>{activeCats.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
                : catName(c.categoryId) ?? <span className="muted">—</span>}</td>}
              <td>{c.isActive ? 'Actif' : 'Désactivé'}</td>
              <td className="rowbtns">
                {edit?.id === c.id
                  ? <><button className="btn btn-primary sm" type="button" disabled={busy} onClick={save}>OK</button><button className="btn btn-ghost sm" type="button" onClick={() => setEdit(null)}>Annuler</button></>
                  : <>{live && c.isActive && <PosterButton input={{ eventName: contest.name, candidateName: c.name, number: c.number, category: catName(c.categoryId), imageKey: c.imageKey, bannerKey: contest.bannerKey, url: posterUrl(c), color }} className="btn btn-ghost sm" label="Affiche" />}
                      {canEdit && <button className="btn btn-ghost sm" type="button" onClick={() => setEdit({ id: c.id, name: c.name, description: c.description ?? '', categoryId: c.categoryId ?? '', profile: asText(c.profile) })}>Modifier</button>}
                      {canEdit && <button className="btn btn-ghost sm" type="button" disabled={busy} onClick={() => toggle(c)}>{c.isActive ? 'Désactiver' : 'Activer'}</button>}
                      {canEdit && isDraft && <button className="btn btn-ghost sm danger" type="button" disabled={busy} onClick={() => remove(c)}>Supprimer</button>}</>}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {!isDraft && <p className="muted small">Après publication, un {one.toLowerCase()} ne peut plus être supprimé (son historique de votes est conservé) : désactive-le à la place. « Affiche » crée une image avec sa photo, son numéro et un QR code qui mène à sa page de vote, à partager sur WhatsApp.</p>}
      {isDraft && <p className="muted small">Les affiches avec QR code seront disponibles dès la publication (le lien de vote n’existe pas avant).</p>}

      {canEdit && (
        <>
          <form className="panel" onSubmit={addOne}>
            <h3>Ajouter un {one.toLowerCase()}</h3>
            <label className="field"><span>Nom *</span><input className="input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field"><span>Présentation</span><input className="input" maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
            {activeCats.length > 0 && <label className="field"><span>Catégorie</span><select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Aucune</option>{activeCats.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>}
            <button className="btn btn-primary" type="submit" disabled={busy || !name.trim()}>Ajouter</button>
            <p className="muted small">Ajoute la photo et les détails ({fields.map((f) => f.label.toLowerCase()).slice(0, 3).join(', ') || 'présentation'}…) depuis la liste ci-dessus (JPEG, PNG ou WebP, 8 Mo maximum).</p>
          </form>
          <div className="panel">
            <h3>Importer une liste</h3>
            <p className="muted small">Un {one.toLowerCase()} par ligne : <code>Nom ; présentation (facultatif)</code>. Tu peux coller depuis Excel.{activeCats.length > 0 && ' La catégorie choisie ci-dessus s’applique à toute la liste.'}</p>
            <textarea className="input" rows={5} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Aïcha Mbarga ; Étudiante, 22 ans\nBrenda Tchoua'} aria-label="Liste à importer" />
            <button className="btn btn-outline" type="button" disabled={busy || !parseBulk(bulk).length} onClick={addBulk}>Importer {parseBulk(bulk).length || ''} {one.toLowerCase()}(s)</button>
          </div>
        </>
      )}
    </section>
  );
}
