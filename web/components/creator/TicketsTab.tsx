'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { xaf } from '../../lib/creator';

type TicketType = {
  id: string; name: string; description: string | null; priceXaf: number;
  capacity: number | null; reservedOrSold: number; isActive: boolean;
  salesStartAt: string | null; salesEndAt: string | null;
};
type TicketOrder = {
  reference: string; buyerName: string; buyerPhoneMasked: string; status: string;
  subtotalXaf: number; feeXaf: number; totalXaf: number; commissionXaf: number;
  creatorNetXaf: number; needsRefund: boolean; createdAt: string; items: { ticketType: string; quantity: number; unitPriceXaf: number }[];
};

export default function TicketsTab({ contestId, canEdit, isOwner }: {
  contestId: string; canEdit: boolean; isOwner: boolean;
}) {
  const [types, setTypes] = useState<TicketType[]>([]);
  const [orders, setOrders] = useState<TicketOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('5000');
  const [capacity, setCapacity] = useState('');
  const [qrToken, setQrToken] = useState('');
  const [checkInResult, setCheckInResult] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [typeResult, orderResult] = await Promise.all([
        api<{ ticketTypes: TicketType[] }>(`/contests/${contestId}/ticket-types`),
        isOwner ? api<{ orders: TicketOrder[] }>(`/contests/${contestId}/ticket-orders`) : Promise.resolve({ orders: [] as TicketOrder[] }),
      ]);
      setTypes(typeResult.ticketTypes);
      setOrders(orderResult.orders);
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Impossible de charger la billetterie.');
    } finally { setLoading(false); }
  }, [contestId, isOwner]);

  useEffect(() => { load(); }, [load]);

  const createType = async () => {
    if (!name.trim() || !Number.isSafeInteger(Number(price)) || Number(price) < 1) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/contests/${contestId}/ticket-types`, {
        body: {
          name: name.trim(), description: description.trim() || null,
          priceXaf: Number(price), capacity: capacity.trim() ? Number(capacity) : null,
        },
      });
      setName(''); setDescription(''); setPrice('5000'); setCapacity('');
      setNotice('Type de billet créé.');
      await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Création impossible.'); }
    finally { setBusy(false); }
  };

  const toggleType = async (type: TicketType) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/contests/${contestId}/ticket-types/${type.id}`, {
        method: 'PATCH', body: { isActive: !type.isActive },
      });
      await load();
      setNotice(type.isActive ? 'Type de billet désactivé.' : 'Type de billet réactivé.');
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Modification impossible.'); }
    finally { setBusy(false); }
  };

  const checkIn = async () => {
    if (!qrToken.trim() || busy) return;
    setBusy(true); setError(''); setCheckInResult('');
    try {
      const result = await api<{ checkIn: { status: string; ticketCode?: string } }>(
        `/contests/${contestId}/tickets/check-in`, { body: { qrToken: qrToken.trim() } },
      );
      setCheckInResult(`Entrée validée — ${result.checkIn.ticketCode ?? 'billet'}`);
      setQrToken('');
      await load();
    } catch (e) {
      const message = e instanceof ApiError ? e.message : 'Validation impossible.';
      setError(message);
    } finally { setBusy(false); }
  };

  if (loading) return <div className="contest-loading"><span className="organizer-spinner" /><p>Chargement de la billetterie…</p></div>;

  const confirmedOrders = orders.filter((order) => order.status === 'confirmed');
  const gross = confirmedOrders.reduce((sum, order) => sum + order.subtotalXaf, 0);
  const commission = confirmedOrders.reduce((sum, order) => sum + order.commissionXaf, 0);
  const net = confirmedOrders.reduce((sum, order) => sum + order.creatorNetXaf, 0);
  const sold = types.reduce((sum, type) => sum + Number(type.reservedOrSold ?? 0), 0);

  return (
    <section className="creator-tickets">
      <div className="ticket-admin-intro">
        <div><span className="contest-kicker">BILLETTERIE</span><h3>Ventes et accès à l’événement</h3><p>Configure les tarifs, suis les commandes et valide les billets à l’entrée.</p></div>
        <button type="button" className="btn btn-ghost sm" onClick={load}>Actualiser</button>
      </div>

      <div className="stats contest-stats ticket-admin-stats">
        <div className="stat contest-stat"><span>Types de billets</span><b>{types.length}</b><small>Offres configurées</small></div>
        <div className="stat contest-stat"><span>Places réservées / vendues</span><b>{sold}</b><small>Selon les commandes actives</small></div>
        {isOwner && <>
          <div className="stat contest-stat"><span>Ventes confirmées</span><b>{xaf(gross)}</b><small>Hors frais prestataire</small></div>
          <div className="stat contest-stat"><span>Solde organisateur</span><b>{xaf(net)}</b><small>Après commission billetterie</small></div>
        </>}
      </div>

      {isOwner && (
        <div className="panel contest-panel ticket-admin-finance">
          <div className="contest-panel-heading"><div><span className="contest-kicker">RÉPARTITION</span><h3>Commission billetterie</h3><p>Calcul distinct de la commission sur les votes.</p></div><span className="contest-panel-symbol">5%</span></div>
          <dl className="totals contest-finance-totals">
            <div><dt>Ventes confirmées</dt><dd>{xaf(gross)}</dd></div>
            <div><dt>Commission VOTALLY (5 %)</dt><dd>− {xaf(commission)}</dd></div>
            <div className="grand"><dt>Net organisateur</dt><dd>{xaf(net)}</dd></div>
          </dl>
        </div>
      )}

      {canEdit && (
        <div className="panel contest-panel ticket-admin-create">
          <div className="contest-panel-heading"><div><span className="contest-kicker">NOUVELLE OFFRE</span><h3>Créer un type de billet</h3><p>Le prix est exprimé en FCFA. La capacité est facultative pour une vente sans quota.</p></div></div>
          <div className="ticket-admin-form">
            <label>Nom du billet<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Entrée standard" maxLength={120} /></label>
            <label>Prix (FCFA)<input value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} inputMode="numeric" /></label>
            <label>Capacité (facultatif)<input value={capacity} onChange={(e) => setCapacity(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="Illimitée" /></label>
            <label className="ticket-admin-description">Description (facultatif)<input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} placeholder="Accès général à l’événement" /></label>
          </div>
          <button type="button" className="btn btn-primary" disabled={busy || !name.trim() || Number(price) < 1 || (capacity !== '' && Number(capacity) < 1)} onClick={createType}>{busy ? 'Enregistrement…' : 'Créer le billet'}</button>
        </div>
      )}

      <div className="panel contest-panel">
        <div className="contest-panel-heading"><div><span className="contest-kicker">CATALOGUE</span><h3>Types de billets</h3><p>Les billets désactivés ne sont plus proposés au public.</p></div></div>
        {types.length === 0 ? <p className="muted">Aucun type de billet n’a encore été créé.</p> : (
          <div className="ticket-admin-types">
            {types.map((type) => (
              <article key={type.id} className="ticket-admin-type">
                <div><strong>{type.name}</strong><span>{xaf(type.priceXaf)}</span><small>{type.capacity === null ? `${type.reservedOrSold} vendu(s) / sans quota` : `${type.reservedOrSold} / ${type.capacity} places utilisées`}</small></div>
                <span className={type.isActive ? 'ticket-status active' : 'ticket-status'}>{type.isActive ? 'En vente' : 'Désactivé'}</span>
                {canEdit && <button type="button" className="btn btn-ghost sm" disabled={busy} onClick={() => toggleType(type)}>{type.isActive ? 'Désactiver' : 'Réactiver'}</button>}
              </article>
            ))}
          </div>
        )}
      </div>

      {canEdit && (
        <div className="panel contest-panel ticket-admin-checkin">
          <div className="contest-panel-heading"><div><span className="contest-kicker">CONTRÔLE D’ACCÈS</span><h3>Valider un billet</h3><p>Scanne le QR code avec un lecteur connecté comme clavier, ou colle son jeton ici.</p></div><span className="contest-panel-symbol">✓</span></div>
          <div className="ticket-checkin-row">
            <input value={qrToken} onChange={(e) => setQrToken(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') checkIn(); }} placeholder="Jeton QR du billet" autoComplete="off" />
            <button type="button" className="btn btn-primary" disabled={busy || qrToken.trim().length < 32} onClick={checkIn}>{busy ? 'Vérification…' : 'Valider l’entrée'}</button>
          </div>
          {checkInResult && <p className="ticket-checkin-success" role="status">{checkInResult}</p>}
        </div>
      )}

      {isOwner && (
        <div className="panel contest-panel">
          <div className="contest-panel-heading"><div><span className="contest-kicker">COMMANDES</span><h3>Dernières ventes</h3><p>Historique des commandes de billets.</p></div></div>
          {orders.length === 0 ? <p className="muted">Aucune commande pour le moment.</p> : (
            <div className="ticket-admin-orders">
              {orders.map((order) => (
                <article key={order.reference} className="ticket-admin-order">
                  <div><strong>{order.buyerName}</strong><span>{order.buyerPhoneMasked} · {order.reference}</span><small>{new Date(order.createdAt).toLocaleString('fr-FR', { timeZone: 'Africa/Douala' })}</small></div>
                  <div className="ticket-order-amount"><strong>{xaf(order.totalXaf)}</strong><span className={order.needsRefund ? 'ticket-status refund' : order.status === 'confirmed' ? 'ticket-status active' : 'ticket-status'}>{order.needsRefund ? 'Remboursement à traiter' : order.status}</span></div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {notice && <p className="notice small" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
