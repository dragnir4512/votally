'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { xaf, type MyContest, type Pack } from '../../lib/creator';

/** Packs de votes d'un événement payant (déplacés depuis la configuration vers la rubrique « Votes »). */
export default function PacksPanel({ contest, isOwner }: { contest: MyContest; isOwner: boolean }) {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [votes, setVotes] = useState(''); const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<{ packs: Pack[] }>(`/contests/${contest.id}/packs`).then((r) => setPacks(r.packs)).catch(() => undefined), [contest.id]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try { await api(`/contests/${contest.id}/packs`, { body: { votesCount: Number(votes), priceXaf: Number(price) } }); setVotes(''); setPrice(''); await load(); }
    catch (err) { setError(err instanceof ApiError ? (err.code === 'conflict' ? 'Un pack de ce nombre de votes existe déjà.' : err.message) : 'Erreur'); }
  };
  const remove = async (p: Pack) => { await api(`/contests/${contest.id}/packs/${p.id}`, { method: 'DELETE' }); await load(); };

  return (
    <div className="panel">
      <h3>Packs de votes</h3>
      <p className="muted small">Prix unitaire : {xaf(contest.votePriceXaf)}. Un pack offre une remise (ex. 10 votes pour 900 FCFA).</p>
      <ul className="plain">{packs.length === 0 && <li className="muted">Aucun pack.</li>}
        {packs.map((p) => <li key={p.id}><strong>{p.votesCount} votes</strong> — {xaf(p.priceXaf)} {isOwner && <button type="button" className="btn btn-ghost sm danger" onClick={() => remove(p)}>Retirer</button>}</li>)}</ul>
      {isOwner ? <form className="two" onSubmit={add}>
        <label className="field"><span>Nombre de votes</span><input className="input" type="number" min={2} required value={votes} onChange={(e) => setVotes(e.target.value)} /></label>
        <label className="field"><span>Prix du pack (FCFA)</span><input className="input" type="number" min={1} required value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        <button className="btn btn-outline" type="submit">Ajouter le pack</button>
      </form> : <p className="muted small">Seul le propriétaire peut créer ou modifier les tarifs des packs.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
