'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { ticketPrice } from '../../lib/format';
import { xaf } from '../../lib/creator';
import TicketScanner from './TicketScanner';
import TicketDesignPanel from './TicketDesignPanel';
import { CalendarClock, Eye, Globe, KeyRound, Tag, Ticket as TicketIcon, Users } from 'lucide-react';

type TicketType = {
  id: string; name: string; description: string | null; priceXaf: number;
  capacity: number | null; reservedOrSold: number; isActive: boolean;
  salesStartAt: string | null; salesEndAt: string | null;
  accessConditions: string | null; visibility: 'public' | 'code'; accessCode: string | null;
  minPerOrder: number; maxPerOrder: number | null; maxPerBuyer: number | null;
  accessStartsAt: string | null; accessEndsAt: string | null; sortOrder: number;
};
type TicketOrder = {
  reference: string; buyerName: string; buyerPhoneMasked: string; buyerEmail: string | null; status: string;
  subtotalXaf: number; feeXaf: number; totalXaf: number; commissionXaf: number; method: string | null;
  creatorNetXaf: number; needsRefund: boolean; createdAt: string; confirmedAt: string | null;
  ticketsIssued: number; ticketsUsed: number;
  items: { ticketType: string; quantity: number; unitPriceXaf: number }[];
};
type Ticketing = { ticketingEnabled: boolean; ticketingEnabledAt: string | null; status: string; activeTypes?: number };
type TypeStat = { id: string; name: string; priceXaf: number; capacity: number | null; isActive: boolean; sold: number; pending: number; checkedIn: number; remaining: number | null; revenueXaf?: number };
type Summary = {
  sold: number; checkedIn: number; pending: number; remaining: number | null; ordersConfirmed: number; ordersPending: number; buyers: number;
  grossXaf?: number; commissionXaf?: number; netXaf?: number; feesXaf?: number; refundsDue?: number;
};
type Day = { day: string; orders: number; tickets: number; revenueXaf?: number };
type CheckInRow = { ticketCode: string; checkedInAt: string; ticketType: string; buyerName: string; checkedInBy: string | null };

type Form = {
  name: string; description: string; price: string; capacity: string; salesStartAt: string; salesEndAt: string;
  accessConditions: string; visibility: 'public' | 'code'; accessCode: string; minPerOrder: string; maxPerOrder: string;
  maxPerBuyer: string; accessStartsAt: string; accessEndsAt: string; sortOrder: string;
};
const EMPTY: Form = {
  name: '', description: '', price: '5000', capacity: '', salesStartAt: '', salesEndAt: '', accessConditions: '',
  visibility: 'public', accessCode: '', minPerOrder: '1', maxPerOrder: '', maxPerBuyer: '', accessStartsAt: '', accessEndsAt: '', sortOrder: '0',
};
const ORDER_STATUS: Record<string, string> = {
  pending: 'En attente de paiement', confirmed: 'Payé', expired: 'Expiré', cancelled: 'Annulé', refunded: 'Remboursé',
};
const TZ = 'Africa/Douala';
const when = (v: string) => new Date(v).toLocaleString('fr-FR', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' });
/** <input type="datetime-local"> travaille en heure locale du navigateur ; l'API reçoit une date ISO. */
const toLocalInput = (v: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const int = (v: string) => (v.trim() === '' ? null : Number(v));
const digits = (v: string) => v.replace(/\D/g, '');

function formOf(t: TicketType): Form {
  return {
    name: t.name, description: t.description ?? '', price: String(t.priceXaf), capacity: t.capacity === null ? '' : String(t.capacity),
    salesStartAt: toLocalInput(t.salesStartAt), salesEndAt: toLocalInput(t.salesEndAt), accessConditions: t.accessConditions ?? '',
    visibility: t.visibility, accessCode: t.accessCode ?? '', minPerOrder: String(t.minPerOrder),
    maxPerOrder: t.maxPerOrder === null ? '' : String(t.maxPerOrder), maxPerBuyer: t.maxPerBuyer === null ? '' : String(t.maxPerBuyer),
    accessStartsAt: toLocalInput(t.accessStartsAt), accessEndsAt: toLocalInput(t.accessEndsAt), sortOrder: String(t.sortOrder),
  };
}

function payloadOf(f: Form) {
  return {
    name: f.name.trim(), description: f.description.trim() || null, priceXaf: Number(f.price), capacity: int(f.capacity),
    salesStartAt: fromLocalInput(f.salesStartAt), salesEndAt: fromLocalInput(f.salesEndAt),
    accessConditions: f.accessConditions.trim() || null, visibility: f.visibility,
    accessCode: f.visibility === 'code' ? f.accessCode.trim().toUpperCase() : null,
    minPerOrder: Number(f.minPerOrder || '1'), maxPerOrder: int(f.maxPerOrder), maxPerBuyer: int(f.maxPerBuyer),
    accessStartsAt: fromLocalInput(f.accessStartsAt), accessEndsAt: fromLocalInput(f.accessEndsAt), sortOrder: Number(f.sortOrder || '0'),
  };
}

export default function TicketsTab({ contestId, canEdit, isOwner, ticketingOnly = false, onChange }: {
  contestId: string; canEdit: boolean; isOwner: boolean;
  /** Événement en billetterie seule : textes sans référence au vote. */
  ticketingOnly?: boolean;
  /** Offres ou ouverture modifiées : l'espace recharge l'événement (conditions de publication). */
  onChange?: () => void;
}) {
  const [ticketing, setTicketing] = useState<Ticketing | null>(null);
  const [types, setTypes] = useState<TicketType[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [byType, setByType] = useState<TypeStat[]>([]);
  const [daily, setDaily] = useState<Day[]>([]);
  const [orders, setOrders] = useState<TicketOrder[]>([]);
  const [checkIns, setCheckIns] = useState<CheckInRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState('');
  const [filterQ, setFilterQ] = useState('');

  const loadOrders = useCallback(async () => {
    if (!isOwner) return;
    const qs = new URLSearchParams();
    if (filterStatus) qs.set('status', filterStatus);
    if (filterQ.trim()) qs.set('q', filterQ.trim());
    const r = await api<{ orders: TicketOrder[] }>(`/contests/${contestId}/ticket-orders${qs.toString() ? `?${qs.toString()}` : ''}`);
    setOrders(r.orders);
  }, [contestId, isOwner, filterStatus, filterQ]);

  const load = useCallback(async () => {
    try {
      const [t, typeResult, s, c] = await Promise.all([
        api<{ ticketing: Ticketing }>(`/contests/${contestId}/ticketing`),
        api<{ ticketTypes: TicketType[] }>(`/contests/${contestId}/ticket-types`),
        api<{ summary: Summary; byType: TypeStat[]; daily: Day[] }>(`/contests/${contestId}/ticketing/summary`),
        canEdit ? api<{ checkIns: CheckInRow[] }>(`/contests/${contestId}/tickets/check-ins`) : Promise.resolve({ checkIns: [] as CheckInRow[] }),
      ]);
      setTicketing(t.ticketing); setTypes(typeResult.ticketTypes);
      setSummary(s.summary); setByType(s.byType); setDaily(s.daily); setCheckIns(c.checkIns);
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Impossible de charger la billetterie.');
    } finally { setLoading(false); }
  }, [contestId, canEdit]);

  useEffect(() => { load(); }, [load]);
  // Filtres de la liste des acheteurs : rechargement différé pendant la saisie.
  useEffect(() => {
    const t = window.setTimeout(() => {
      loadOrders().catch((e) => setError(e instanceof ApiError ? e.message : 'Impossible de charger les ventes.'));
    }, 300);
    return () => window.clearTimeout(t);
  }, [loadOrders]);
  const refreshAll = useCallback(async () => { await Promise.all([load(), loadOrders().catch(() => undefined)]); }, [load, loadOrders]);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(ok); await refreshAll(); onChange?.(); } catch (e) { setError(e instanceof ApiError ? e.message : 'Opération impossible.'); } finally { setBusy(false); }
  };

  const toggleTicketing = () => {
    const enabled = !ticketing?.ticketingEnabled;
    return run(async () => { await api(`/contests/${contestId}/ticketing`, { method: 'PATCH', body: { enabled } }); },
      enabled ? 'Billetterie activée : les offres sont visibles sur le site de l’événement.' : 'Billetterie désactivée : plus aucune offre ni bouton d’achat sur le site. Les billets déjà vendus restent valables.');
  };

  const saveType = () => run(async () => {
    if (editing) await api(`/contests/${contestId}/ticket-types/${editing}`, { method: 'PATCH', body: payloadOf(form) });
    else await api(`/contests/${contestId}/ticket-types`, { body: payloadOf(form) });
    setForm(EMPTY); setEditing(null);
  }, editing ? 'Offre mise à jour.' : 'Offre créée.');

  const toggleType = (type: TicketType) => run(async () => {
    await api(`/contests/${contestId}/ticket-types/${type.id}`, { method: 'PATCH', body: { isActive: !type.isActive } });
  }, type.isActive ? 'Offre retirée de la vente.' : 'Offre remise en vente.');

  if (loading) return <div className="contest-loading"><span className="organizer-spinner" /><p>Chargement de la billetterie…</p></div>;

  const enabled = ticketing?.ticketingEnabled === true;
  const activeTypes = types.filter((t) => t.isActive).length;
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setNum = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: digits(e.target.value) }));
  const formValid = form.name.trim() && form.price.trim() !== '' && Number(form.price) >= 0 && (form.visibility === 'public' || /^[A-Z0-9-]{4,40}$/i.test(form.accessCode.trim()));
  const maxSold = Math.max(1, ...byType.map((t) => t.capacity ?? t.sold));

  return (
    <section className="creator-tickets">
      <div className="ticket-admin-intro">
        <div><span className="contest-kicker">Billetterie</span><h3>Billetterie de l’événement</h3><p>{ticketingOnly ? 'Le cœur de ton événement : offres, ventes, acheteurs et contrôle des entrées.' : 'Facultative et indépendante du vote : tu choisis de l’ouvrir ou non, à tout moment.'}</p></div>
        <button type="button" className="btn btn-ghost sm" onClick={() => { setLoading(true); refreshAll(); }}>Actualiser</button>
      </div>

      <div className={`panel contest-panel ticket-switch ${enabled ? 'is-on' : ''}`}>
        <div>
          <span className="contest-kicker">ÉTAT</span>
          <h3>{enabled ? 'Billetterie activée' : 'Billetterie désactivée'}</h3>
          <p>{enabled
            ? `Les offres publiques et le bouton d’achat apparaissent sur le mini-site${ticketing?.ticketingEnabledAt ? ` (ouverte le ${when(ticketing.ticketingEnabledAt)})` : ''}.${ticketingOnly ? '' : ' Le vote n’est pas affecté.'}`
            : ticketingOnly ? 'Aucun bouton d’achat n’est présenté au public. Prépare tes offres puis ouvre la billetterie : c’est nécessaire pour publier l’événement.'
              : 'Aucune page ni bouton d’achat n’est présenté au public. Tu peux préparer tes offres puis activer la billetterie. Le vote fonctionne normalement.'}</p>
          {!enabled && activeTypes === 0 && <p className="muted small">Crée au moins une offre active pour pouvoir activer la billetterie.</p>}
        </div>
        {canEdit && (
          <button type="button" className={enabled ? 'btn btn-ghost' : 'btn btn-primary'} disabled={busy || (!enabled && activeTypes === 0)} onClick={toggleTicketing}>
            {enabled ? 'Désactiver la billetterie' : 'Activer la billetterie'}
          </button>
        )}
      </div>

      {summary && (
        <div className="stats contest-stats ticket-admin-stats">
          <div className="stat contest-stat"><span>Billets vendus</span><b>{summary.sold}</b><small>{summary.buyers} acheteur(s) · {summary.ordersConfirmed} commande(s)</small></div>
          <div className="stat contest-stat"><span>Places restantes</span><b>{summary.remaining === null ? '∞' : summary.remaining}</b><small>{summary.pending} en cours de paiement</small></div>
          <div className="stat contest-stat"><span>Entrées validées</span><b>{summary.checkedIn}</b><small>sur {summary.sold} billet(s) vendu(s)</small></div>
          {isOwner && summary.grossXaf !== undefined && <div className="stat contest-stat"><span>Recettes billetterie</span><b>{xaf(summary.grossXaf)}</b><small>Net organisateur {xaf(summary.netXaf ?? 0)}</small></div>}
        </div>
      )}

      {isOwner && summary?.grossXaf !== undefined && (
        <div className="panel contest-panel ticket-admin-finance">
          <div className="contest-panel-heading"><div><span className="contest-kicker">Répartition</span><h3>Comptabilité billetterie</h3><p>Transactions « billet » (références TK-…) distinctes des votes (VT-…) : commission et comptes séparés.</p></div></div>
          <dl className="totals contest-finance-totals">
            <div><dt>Ventes confirmées (hors frais)</dt><dd>{xaf(summary.grossXaf)}</dd></div>
            <div><dt>Commission VOTALLY billetterie</dt><dd>− {xaf(summary.commissionXaf ?? 0)}</dd></div>
            <div><dt>Frais de paiement payés par les acheteurs</dt><dd>{xaf(summary.feesXaf ?? 0)}</dd></div>
            <div className="grand"><dt>Net organisateur</dt><dd>{xaf(summary.netXaf ?? 0)}</dd></div>
          </dl>
          {(summary.refundsDue ?? 0) > 0 && <p className="error small">{summary.refundsDue} paiement(s) arrivé(s) trop tard : montant inscrit au remboursement, aucun billet émis.</p>}
        </div>
      )}

      {byType.length > 0 && (
        <div className="panel contest-panel">
          <div className="contest-panel-heading"><div><span className="contest-kicker">Statistiques</span><h3>Par catégorie de billet</h3></div></div>
          <div className="ticket-bars">
            {byType.map((t) => (
              <div key={t.id} className="ticket-bar">
                <div><strong>{t.name}</strong> — {t.sold} vendu(s){t.capacity !== null ? ` / ${t.capacity}` : ''} · {t.checkedIn} entrée(s){t.remaining !== null ? ` · ${t.remaining} restante(s)` : ''}{isOwner && t.revenueXaf !== undefined ? ` · ${xaf(t.revenueXaf)}` : ''}</div>
                <div className="ticket-bar-track"><div className="ticket-bar-fill" style={{ width: `${Math.min(100, (t.sold / (t.capacity ?? maxSold)) * 100)}%` }} /></div>
              </div>
            ))}
          </div>
          {daily.length > 0 && (
            <div className="ticket-table-wrap" style={{ marginTop: 16 }}>
              <table className="ticket-table">
                <thead><tr><th>Jour</th><th>Commandes</th><th>Billets</th>{isOwner && <th>Recettes</th>}</tr></thead>
                <tbody>{[...daily].reverse().map((d) => <tr key={d.day}><td>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString('fr-FR')}</td><td>{d.orders}</td><td>{d.tickets}</td>{isOwner && <td>{xaf(d.revenueXaf ?? 0)}</td>}</tr>)}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <TicketDesignPanel contestId={contestId} canEdit={canEdit} />

      {canEdit && (
        <div className="panel contest-panel ticket-admin-create vk-offer">
          <div className="contest-panel-heading"><div><span className="contest-kicker">{editing ? 'Modifier l’offre' : 'Nouvelle offre'}</span><h3>{editing ? `Modifier « ${form.name} »` : 'Créer une catégorie de billet'}</h3><p>Nom libre (Standard, VIP, Pass journée…). Prix en FCFA. Les commandes passées gardent leur prix.</p></div></div>
          <div className="vk-offer-layout">
            <div className="vk-offer-fields">
              <fieldset className="vk-offer-group">
                <legend><Tag size={16} aria-hidden="true" />L’offre</legend>
                <div className="vk-offer-row">
                  <label className="vk-field">Nom<input className="input" value={form.name} onChange={set('name')} maxLength={120} placeholder="Pass VIP" /></label>
                  <label className="vk-field">Prix (FCFA)<input className="input" value={form.price} onChange={setNum('price')} inputMode="numeric" /><small>0 : billet gratuit, sans paiement.</small></label>
                </div>
                <div className="vk-price-presets" role="group" aria-label="Prix fréquents">
                  {[0, 2000, 5000, 10000, 25000, 50000].map((p) => <button key={p} type="button" aria-pressed={form.price.trim() !== '' && Number(form.price) === p} onClick={() => setForm((f) => ({ ...f, price: String(p) }))}>{ticketPrice(p, 'fr')}</button>)}
                </div>
                <label className="vk-field">Description<textarea className="input" rows={2} value={form.description} onChange={set('description')} maxLength={2000} placeholder="Accès à la soirée de gala, siège réservé" /></label>
              </fieldset>

              <fieldset className="vk-offer-group">
                <legend><Users size={16} aria-hidden="true" />Places</legend>
                <div className="vk-offer-row">
                  <label className="vk-field">Quantité disponible<input className="input" value={form.capacity} onChange={setNum('capacity')} inputMode="numeric" placeholder="Illimitée" /><small>Vide : sans limite de places.</small></label>
                  <label className="vk-field">Ordre d’affichage<input className="input" value={form.sortOrder} onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value.replace(/[^\d-]/g, '') }))} inputMode="numeric" /><small>Les plus petits numéros d’abord.</small></label>
                </div>
              </fieldset>

              <fieldset className="vk-offer-group">
                <legend><Eye size={16} aria-hidden="true" />Qui peut l’acheter ?</legend>
                <div className="vk-choice-cards" role="radiogroup" aria-label="Visibilité">
                  <label className={form.visibility === 'public' ? 'on' : ''}><input type="radio" name="ticket-visibility" value="public" checked={form.visibility === 'public'} onChange={() => setForm((f) => ({ ...f, visibility: 'public' }))} />
                    <Globe size={18} aria-hidden="true" /><span><b>Tout le monde</b><small>Affichée sur la page de l’événement</small></span></label>
                  <label className={form.visibility === 'code' ? 'on' : ''}><input type="radio" name="ticket-visibility" value="code" checked={form.visibility === 'code'} onChange={() => setForm((f) => ({ ...f, visibility: 'code' }))} />
                    <KeyRound size={18} aria-hidden="true" /><span><b>Sur code d’accès</b><small>Presse, invités, partenaires…</small></span></label>
                </div>
                {form.visibility === 'code' && <>
                  <label className="vk-field">Code d’accès<input className="input" value={form.accessCode} onChange={(e) => setForm((f) => ({ ...f, accessCode: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') }))} maxLength={40} placeholder="PRESSE2026" /></label>
                  <p className="muted small">Lien à partager : adresse de l’événement suivie de <code>?code={form.accessCode || 'CODE'}</code>, ou saisie du code dans la fenêtre d’achat.</p>
                </>}
              </fieldset>

              <details className="vk-offer-group vk-offer-more" open={Boolean(form.salesStartAt || form.salesEndAt || form.accessStartsAt || form.accessEndsAt || form.accessConditions || form.maxPerOrder || form.maxPerBuyer || (form.minPerOrder && form.minPerOrder !== '1'))}>
                <summary><CalendarClock size={16} aria-hidden="true" />Dates, conditions et limites <small>facultatif</small></summary>
                <div className="vk-offer-row">
                  <label className="vk-field">Début des ventes<input className="input" type="datetime-local" value={form.salesStartAt} onChange={set('salesStartAt')} /></label>
                  <label className="vk-field">Fin des ventes<input className="input" type="datetime-local" value={form.salesEndAt} onChange={set('salesEndAt')} /></label>
                  <label className="vk-field">Valable à partir du<input className="input" type="datetime-local" value={form.accessStartsAt} onChange={set('accessStartsAt')} /></label>
                  <label className="vk-field">Valable jusqu’au<input className="input" type="datetime-local" value={form.accessEndsAt} onChange={set('accessEndsAt')} /></label>
                </div>
                <label className="vk-field">Conditions d’accès<textarea className="input" rows={2} value={form.accessConditions} onChange={set('accessConditions')} maxLength={2000} placeholder="Pièce d’identité exigée · Entrée par la porte B · Valable le samedi uniquement" /></label>
                <div className="vk-offer-row vk-offer-row-3">
                  <label className="vk-field">Minimum par commande<input className="input" value={form.minPerOrder} onChange={setNum('minPerOrder')} inputMode="numeric" /></label>
                  <label className="vk-field">Maximum par commande<input className="input" value={form.maxPerOrder} onChange={setNum('maxPerOrder')} inputMode="numeric" placeholder="Sans limite (100)" /></label>
                  <label className="vk-field">Maximum par acheteur<input className="input" value={form.maxPerBuyer} onChange={setNum('maxPerBuyer')} inputMode="numeric" placeholder={form.price.trim() !== '' && Number(form.price) === 0 ? '10 (billet gratuit)' : 'Sans limite'} /></label>
                </div>
              </details>
            </div>

            <aside className="vk-offer-preview" aria-label="Aperçu de l’offre">
              <span className="vk-kicker">Aperçu</span>
              <div className="vk-offer-ticket">
                <TicketIcon size={20} aria-hidden="true" />
                <strong>{form.name.trim() || 'Nom de l’offre'}</strong>
                <span className="vk-offer-price">{form.price.trim() !== '' ? ticketPrice(Number(form.price), 'fr') : '— FCFA'}</span>
                {form.description.trim() && <p>{form.description.trim()}</p>}
                <small>{form.capacity ? `${Number(form.capacity).toLocaleString('fr-FR')} places` : 'Places illimitées'}{form.visibility === 'code' ? ' · sur code' : ''}</small>
              </div>
            </aside>
          </div>
          <div className="ticket-filters">
            <button type="button" className="btn btn-primary" disabled={busy || !formValid} onClick={saveType}>{busy ? 'Enregistrement…' : editing ? 'Enregistrer les modifications' : 'Créer l’offre'}</button>
            {editing && <button type="button" className="btn btn-ghost" onClick={() => { setEditing(null); setForm(EMPTY); }}>Annuler</button>}
            {!formValid && form.name.trim() && <small className="muted">{form.price.trim() !== '' ? 'Le code d’accès doit compter 4 à 40 caractères (lettres, chiffres, tirets).' : 'Indique un prix en FCFA, ou 0 pour un billet gratuit.'}</small>}
          </div>
        </div>
      )}

      <div className="panel contest-panel">
        <div className="contest-panel-heading"><div><span className="contest-kicker">Catalogue</span><h3>Offres de billets</h3><p>Une offre retirée de la vente n’est plus proposée ; les billets déjà vendus restent valables.</p></div></div>
        {types.length === 0 ? <p className="muted">Aucune offre n’a encore été créée.</p> : (
          <div className="ticket-admin-types">
            {types.map((type) => (
              <article key={type.id} className="ticket-admin-type">
                <div>
                  <strong>{type.name}</strong><span>{ticketPrice(type.priceXaf, 'fr')}{type.visibility === 'code' ? ` · réservée (code ${type.accessCode})` : ''}</span>
                  <small>{type.capacity === null ? `${type.reservedOrSold} vendu(s) ou réservé(s) · sans quota` : `${type.reservedOrSold} / ${type.capacity} places prises`}
                    {type.salesStartAt || type.salesEndAt ? ` · vente ${type.salesStartAt ? `du ${when(type.salesStartAt)} ` : ''}${type.salesEndAt ? `au ${when(type.salesEndAt)}` : ''}` : ''}
                    {type.maxPerOrder ? ` · max ${type.maxPerOrder}/commande` : ''}{type.maxPerBuyer ? ` · max ${type.maxPerBuyer}/acheteur` : ''}</small>
                </div>
                <span className={type.isActive ? 'ticket-status active' : 'ticket-status'}>{type.isActive ? 'En vente' : 'Retirée'}</span>
                {canEdit && <div className="ticket-filters" style={{ margin: 0 }}>
                  <button type="button" className="btn btn-ghost sm" disabled={busy} onClick={() => { setEditing(type.id); setForm(formOf(type)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Modifier</button>
                  <button type="button" className="btn btn-ghost sm" disabled={busy} onClick={() => toggleType(type)}>{type.isActive ? 'Retirer' : 'Remettre en vente'}</button>
                </div>}
              </article>
            ))}
          </div>
        )}
      </div>

      {canEdit && (
        <div className="panel contest-panel ticket-admin-checkin">
          <div className="contest-panel-heading"><div><span className="contest-kicker">CONTRÔLE DES ENTRÉES</span><h3>Scanner les billets</h3><p>Ouvre cet onglet sur le téléphone du personnel d’accueil. Un billet déjà validé est refusé.</p></div><span className="contest-panel-symbol">✓</span></div>
          <TicketScanner contestId={contestId} onCheckedIn={refreshAll} />
          {checkIns.length > 0 && (
            <div className="ticket-table-wrap" style={{ marginTop: 16 }}>
              <table className="ticket-table">
                <thead><tr><th>Heure</th><th>Billet</th><th>Catégorie</th><th>Titulaire</th><th>Contrôlé par</th></tr></thead>
                <tbody>{checkIns.map((c) => <tr key={c.ticketCode}><td>{when(c.checkedInAt)}</td><td>{c.ticketCode}</td><td>{c.ticketType}</td><td>{c.buyerName}</td><td>{c.checkedInBy ?? '—'}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {isOwner && (
        <div className="panel contest-panel">
          <div className="contest-panel-heading">
            <div><span className="contest-kicker">VENTES</span><h3>Historique et acheteurs</h3><p>500 commandes les plus récentes. L’export contient une ligne par billet.</p></div>
            <a className="btn btn-ghost sm" href={`/api/contests/${contestId}/ticket-sales.csv`}>Exporter les ventes (CSV)</a>
          </div>
          <div className="ticket-filters">
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} aria-label="Filtrer par statut">
              <option value="">Tous les statuts</option>
              {Object.entries(ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input value={filterQ} onChange={(e) => setFilterQ(e.target.value)} placeholder="Nom, e-mail, téléphone, référence" aria-label="Rechercher un acheteur" />
          </div>
          {orders.length === 0 ? <p className="muted">Aucune commande pour ces critères.</p> : (
            <div className="ticket-table-wrap">
              <table className="ticket-table">
                <thead><tr><th>Date</th><th>Acheteur</th><th>Billets</th><th>Total</th><th>Statut</th><th>Entrées</th></tr></thead>
                <tbody>{orders.map((o) => (
                  <tr key={o.reference}>
                    <td>{when(o.createdAt)}<br /><small className="muted">{o.reference}</small></td>
                    <td>{o.buyerName}<br /><small className="muted">{o.buyerPhoneMasked}{o.buyerEmail ? ` · ${o.buyerEmail}` : ''}</small></td>
                    <td>{o.items.map((i) => `${i.quantity} × ${i.ticketType}`).join(', ')}</td>
                    <td>{o.totalXaf === 0 ? 'Gratuit' : <>{xaf(o.totalXaf)}<br /><small className="muted">net {xaf(o.creatorNetXaf)}</small></>}</td>
                    <td><span className={o.needsRefund ? 'ticket-status refund' : o.status === 'confirmed' ? 'ticket-status active' : 'ticket-status'}>{o.needsRefund ? 'Remboursement dû' : o.status === 'confirmed' && o.totalXaf === 0 ? 'Confirmé' : ORDER_STATUS[o.status] ?? o.status}</span></td>
                    <td>{o.ticketsIssued ? `${o.ticketsUsed} / ${o.ticketsIssued}` : '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {notice && <p className="notice small" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
