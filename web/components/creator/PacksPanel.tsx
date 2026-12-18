'use client';
import { useCallback, useEffect, useState } from 'react';
import { Layers, Plus, Trash2 } from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import { xaf, type MyContest, type Pack } from '../../lib/creator';
import { EmptyState, Panel, useConfirm } from '../ui/Kit';

/** Packs de votes d'un événement payant : chaque pack en carte, avec la remise calculée par rapport au prix unitaire. */
export default function PacksPanel({ contest, isOwner }: { contest: MyContest; isOwner: boolean }) {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [votes, setVotes] = useState(''); const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const load = useCallback(() => api<{ packs: Pack[] }>(`/contests/${contest.id}/packs`).then((r) => setPacks(r.packs)).catch(() => undefined), [contest.id]);
  useEffect(() => { load(); }, [load]);
  const unit = contest.votePriceXaf ?? 0;
  const saving = (count: number, total: number) => (unit > 0 && count > 0 ? Math.round((1 - total / (unit * count)) * 100) : 0);
  const preview = Number(votes) >= 2 && Number(price) > 0 ? saving(Number(votes), Number(price)) : null;

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try { await api(`/contests/${contest.id}/packs`, { body: { votesCount: Number(votes), priceXaf: Number(price) } }); setVotes(''); setPrice(''); await load(); }
    catch (err) { setError(err instanceof ApiError ? (err.code === 'conflict' ? 'Un pack de ce nombre de votes existe déjà.' : err.message) : 'Erreur'); }
  };
  const remove = async (p: Pack) => {
    if (!(await confirm({ title: `Retirer le pack de ${p.votesCount} votes ?`, message: 'Les votes déjà achetés avec ce pack restent comptés. Le pack ne sera simplement plus proposé.', confirmLabel: 'Retirer le pack', danger: true }))) return;
    try { await api(`/contests/${contest.id}/packs/${p.id}`, { method: 'DELETE' }); await load(); } catch (err) { setError(err instanceof ApiError ? err.message : 'Erreur'); }
  };

  return (
    <Panel icon={Layers} tone="brand" title="Packs de votes" description={`Prix unitaire : ${xaf(unit)}. Un pack vend plusieurs votes à prix réduit pour encourager les gros soutiens.`}>
      {dialog}
      {packs.length === 0
        ? <EmptyState compact icon={Layers} title="Aucun pack">Les votants paient alors chaque vote au prix unitaire.</EmptyState>
        : <ul className="pack-grid">
            <li className="pack-card is-unit"><span className="pack-count">1 vote</span><strong>{xaf(unit)}</strong><small>Prix unitaire</small></li>
            {packs.map((p) => {
              const off = saving(p.votesCount, p.priceXaf);
              return (
                <li key={p.id} className="pack-card">
                  {off > 0 && <span className="pack-off">-{off} %</span>}
                  <span className="pack-count">{p.votesCount} votes</span>
                  <strong>{xaf(p.priceXaf)}</strong>
                  <small>soit {xaf(Math.round(p.priceXaf / p.votesCount))} le vote</small>
                  {isOwner && <button type="button" className="pack-remove" onClick={() => remove(p)} aria-label={`Retirer le pack de ${p.votesCount} votes`}><Trash2 size={15} aria-hidden="true" /></button>}
                </li>);
            })}
          </ul>}
      {isOwner ? <form className="pack-form" onSubmit={add}>
        <label className="field"><span>Nombre de votes</span><input className="input" type="number" min={2} required value={votes} onChange={(e) => setVotes(e.target.value)} /></label>
        <label className="field"><span>Prix du pack (FCFA)</span><input className="input" type="number" min={1} required value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        <button className="btn btn-outline" type="submit"><Plus size={16} aria-hidden="true" /> Ajouter le pack</button>
        {preview != null && <p className={`pack-preview${preview > 0 ? ' is-good' : ' is-warn'}`} aria-live="polite">{preview > 0 ? `Remise de ${preview} % par rapport au prix unitaire.` : 'Attention : ce pack ne coûte pas moins cher que des votes à l’unité.'}</p>}
      </form> : <p className="muted small">Seul le propriétaire peut créer ou modifier les tarifs des packs.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </Panel>
  );
}
