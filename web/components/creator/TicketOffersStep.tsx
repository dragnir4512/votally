'use client';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { ticketPrice } from '../../lib/format';
import CommissionTerms from './CommissionTerms';

type Offer = { id: string; name: string; priceXaf: number; capacity: number | null; isActive: boolean };

/**
 * Création d'un événement en billetterie seule, dernière étape : offres de billets (nom, prix, quantité),
 * puis publication directe (billetterie ouverte + événement publié : il apparaît aussitôt sur VOTALLY avec sa
 * page standard, sans mini-site à concevoir) ou mise en attente en brouillon.
 */
export default function TicketOffersStep({ contestId, onDone }: { contestId: string; onDone: () => void }) {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [name, setName] = useState('Standard');
  const [price, setPrice] = useState('');
  const [capacity, setCapacity] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const r = await api<{ ticketTypes: Offer[] }>(`/contests/${contestId}/ticket-types`);
    setOffers(r.ticketTypes.filter((t) => t.isActive));
  };
  useEffect(() => { load().catch(() => setOffers([])); }, [contestId]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = Number(price); const cap = capacity.trim() ? Number(capacity) : null;
    if (!name.trim()) { setError('Donne un nom à l’offre (ex. Standard, VIP).'); return; }
    if (price.trim() === '' || !Number.isInteger(p) || p < 0) { setError('Indique le prix en FCFA (nombre entier), ou 0 pour un billet gratuit.'); return; }
    if (cap !== null && (!Number.isInteger(cap) || cap < 1)) { setError('La quantité doit être un nombre entier positif, ou vide pour ne pas limiter.'); return; }
    setBusy(true); setError(null);
    try {
      await api(`/contests/${contestId}/ticket-types`, { body: { name: name.trim(), priceXaf: p, capacity: cap, description: description.trim() || null, sortOrder: offers?.length ?? 0 } });
      setName(''); setPrice(''); setCapacity(''); setDescription('');
      await load();
    } catch (err) { setError(err instanceof ApiError ? err.message : 'Impossible d’ajouter l’offre.'); }
    finally { setBusy(false); }
  };

  const finish = async (publish: boolean) => {
    setBusy(true); setError(null);
    try {
      if (offers?.length) await api(`/contests/${contestId}/ticketing`, { method: 'PATCH', body: { enabled: true } });
      if (publish) await api(`/contests/${contestId}/actions/activate`, { method: 'POST', body: {} });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : publish ? 'Impossible de publier l’événement. Il reste enregistré en brouillon.' : 'Impossible d’ouvrir la billetterie.');
      setBusy(false);
    }
  };

  return (
    <div className="offers-quick">
      {offers && offers.length > 0 && (
        <ul className="offers-quick-list" aria-label="Offres créées">
          {offers.map((o) => <li key={o.id}><span><b>{o.name}</b><br /><small>{o.capacity ? `${o.capacity} places` : 'Quantité non limitée'}</small></span><b>{ticketPrice(o.priceXaf, 'fr')}</b></li>)}
        </ul>
      )}
      <form className="form" onSubmit={add} aria-label="Ajouter une offre de billet">
        <div className="two">
          <label className="field"><span>Nom de l’offre *</span><input className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Standard, VIP, Étudiant…" /></label>
          <div className="two">
            <label className="field"><span>Prix (FCFA) *</span><input className="input" type="number" min={0} step={1} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0 = gratuit" /></label>
            <label className="field"><span>Quantité</span><input className="input" type="number" min={1} step={1} inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Illimitée" /></label>
          </div>
        </div>
        <label className="field"><span>Ce que comprend l’offre</span><input className="input" maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Accès à la salle, placement libre…" /></label>
        <CommissionTerms scope="tickets" />
        <div className="actions"><button className="btn btn-outline" type="submit" disabled={busy}>{busy ? 'Ajout…' : 'Ajouter cette offre'}</button></div>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions create-flow-actions">
        <button type="button" className="btn btn-primary" disabled={busy || !offers?.length} onClick={() => finish(true)}>{busy ? 'Un instant…' : 'Publier et vendre les billets'}</button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => finish(false)}>Garder en brouillon</button>
      </div>
      <p className="muted small create-flow-footnote">Une fois publié, ton événement apparaît tout de suite sur VOTALLY (accueil et rubrique Billetterie) avec sa page prête à partager. Rien à concevoir : le mini-site reste une option. En brouillon, tu pourras publier plus tard depuis la page de gestion.</p>
    </div>
  );
}
