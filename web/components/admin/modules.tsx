'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { dateTime, STATUS_LABEL, xaf } from '../../lib/creator';
import { MODULE_LABEL } from '../../lib/catalog';
import { TX_STATUS } from '../creator/FinancePanels';

/** Modules de l'administration ajoutés en phase 6. Chaque action est revérifiée par l'API selon le rôle. */
export type Can = (p: string) => boolean;
const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Erreur');
function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!path) return;
    try { setData(await api<T>(path)); setError(null); } catch (e) { setError(msg(e)); }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { data, error, load, setError };
}
const Err = ({ e }: { e: string | null }) => (e ? <p className="error" role="alert">{e}</p> : null);
const STAFF_LABEL: Record<string, string> = { super_admin: 'Super administrateur', finance: 'Finance', moderator: 'Modération', support: 'Support' };
const ACCOUNT_LABEL: Record<string, string> = { active: 'Actif', suspended: 'Suspendu', disabled: 'Désactivé' };
const KYC_LABEL: Record<string, string> = { none: 'Non soumis', pending: 'En attente', approved: 'Validé', rejected: 'Refusé' };

// ---------- Utilisateurs ----------
export function Users({ can }: { can: Can }) {
  const [term, setTerm] = useState(''); const [status, setStatus] = useState('');
  const { data, error, load, setError } = useLoad<{ users: any[] }>(`/admin/users?q=${encodeURIComponent(term)}${status ? `&status=${status}` : ''}`);
  const [reason, setReason] = useState<Record<string, string>>({});
  const act = async (id: string, kind: 'suspend' | 'disable' | 'reactivate') => {
    try { await api(`/admin/users/${id}/${kind}`, { body: kind === 'reactivate' ? {} : { reason: reason[id] ?? '' } }); await load(); } catch (e) { setError(msg(e)); }
  };
  const setRole = async (id: string, staffRole: string) => {
    try { await api(`/admin/users/${id}/staff-role`, { method: 'PATCH', body: { staffRole: staffRole || null } }); await load(); } catch (e) { setError(msg(e)); }
  };
  return (
    <section>
      <div className="two">
        <input className="input" placeholder="Rechercher (nom, e-mail, téléphone)" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Recherche" />
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut du compte">
          <option value="">Tous les statuts</option>{Object.entries(ACCOUNT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Compte</th><th>Rôle</th><th>Statut</th><th>Événements</th><th>Identité</th><th>Actions</th></tr></thead>
        <tbody>{data?.users.length === 0 && <tr><td colSpan={6} className="muted">Aucun compte.</td></tr>}
          {data?.users.map((u) => <tr key={u.id}>
            <td><strong>{u.fullName ?? '—'}</strong><div className="muted small">{u.email ?? u.phone}</div><div className="muted small">Inscrit le {dateTime(u.createdAt)}</div></td>
            <td>{can('staff.manage')
              ? <select className="input" value={u.staffRole ?? ''} onChange={(e) => setRole(u.id, e.target.value)} aria-label={`Rôle de ${u.fullName ?? u.email}`}>
                  <option value="">Organisateur</option>{Object.entries(STAFF_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              : (u.staffRole ? STAFF_LABEL[u.staffRole] : 'Organisateur')}</td>
            <td>{ACCOUNT_LABEL[u.accountStatus]}{u.accountStatusReason && <div className="muted small">{u.accountStatusReason}</div>}</td>
            <td>{u.eventsCount}</td><td>{KYC_LABEL[u.kycStatus] ?? u.kycStatus}</td>
            <td>{can('users.manage') && (!u.staffRole || can('staff.manage')) && (u.accountStatus === 'active'
              ? <div className="rowbtns"><input className="input" placeholder="Motif (5 caractères min.)" value={reason[u.id] ?? ''} onChange={(e) => setReason({ ...reason, [u.id]: e.target.value })} aria-label="Motif" />
                  <button type="button" className="btn btn-ghost sm" disabled={(reason[u.id] ?? '').trim().length < 5} onClick={() => act(u.id, 'suspend')}>Suspendre</button>
                  <button type="button" className="btn btn-ghost sm danger" disabled={(reason[u.id] ?? '').trim().length < 5} onClick={() => act(u.id, 'disable')}>Désactiver</button></div>
              : <button type="button" className="btn btn-outline sm" onClick={() => act(u.id, 'reactivate')}>Réactiver</button>)}</td>
          </tr>)}</tbody></table></div>
      <p className="muted small">Suspendre ou désactiver un compte ferme immédiatement ses sessions. Aucun compte n’est supprimé.</p>
    </section>
  );
}

// ---------- Organisateurs ----------
export function Organizers() {
  const [term, setTerm] = useState('');
  const { data, error } = useLoad<{ items: any[] }>(`/admin/organizers?q=${encodeURIComponent(term)}`);
  return (
    <section>
      <input className="input" placeholder="Rechercher un organisateur" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Recherche" />
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Organisateur</th><th>Événements</th><th>En cours</th><th>Identité</th><th>Compte</th><th className="num">Solde dû</th></tr></thead>
        <tbody>{data?.items.length === 0 && <tr><td colSpan={6} className="muted">Aucun organisateur.</td></tr>}
          {data?.items.map((o) => <tr key={o.id}><td><strong>{o.fullName ?? '—'}</strong><div className="muted small">{o.email ?? o.phone}</div></td><td>{o.eventsCount}</td><td>{o.liveEventsCount}</td>
            <td>{KYC_LABEL[o.kycStatus] ?? o.kycStatus}</td><td>{ACCOUNT_LABEL[o.accountStatus]}</td><td className="num">{xaf(Number(o.balanceXaf))}</td></tr>)}</tbody></table></div>
      <p className="muted small">Un organisateur est un compte propriétaire d’au moins un événement. Solde dû : montant que VOTALLY doit encore lui reverser (grand livre).</p>
    </section>
  );
}

// ---------- Événements ----------
export function Events({ can }: { can: Can }) {
  const [term, setTerm] = useState(''); const [status, setStatus] = useState('');
  const { data, error, load, setError } = useLoad<{ items: any[] }>(`/admin/events?q=${encodeURIComponent(term)}${status ? `&status=${status}` : ''}`);
  const [reason, setReason] = useState<Record<string, string>>({});
  const post = async (path: string, body: object) => { try { await api(path, { body }); await load(); } catch (e) { setError(msg(e)); } };
  return (
    <section>
      <div className="two">
        <input className="input" placeholder="Rechercher (nom, adresse, e-mail de l’organisateur)" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Recherche" />
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut"><option value="">Tous les statuts</option>
          {Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Événement</th><th>Type</th><th>Statut</th><th>Activité</th><th className="num">Ventes votes</th><th className="num">Ventes billets</th><th>Contrôles</th></tr></thead>
        <tbody>{data?.items.length === 0 && <tr><td colSpan={7} className="muted">Aucun événement.</td></tr>}
          {data?.items.map((c) => <tr key={c.id}>
            <td><strong>{c.name}</strong><div className="muted small">{c.slug} · {c.ownerName ?? c.ownerEmail}</div></td>
            <td>{c.eventTypeLabel?.fr}</td><td>{STATUS_LABEL[c.status as keyof typeof STATUS_LABEL]}</td>
            <td className="small">{c.participantsCount} participants · {Number(c.totalVotes).toLocaleString('fr-FR')} votes{c.ticketingEnabled ? ` · ${c.ticketsSold} billets` : ' · billetterie désactivée'}</td>
            <td className="num">{xaf(Number(c.voteGrossXaf))}</td><td className="num">{xaf(Number(c.ticketGrossXaf))}</td>
            <td className="small">
              {c.moderationHiddenAt ? <div className="error">Masqué : {c.moderationReason}</div> : <div>Visible</div>}
              {c.payoutFrozenAt ? <div className="error">Fonds gelés : {c.payoutFrozenReason}</div> : <div>Fonds normaux</div>}
              {(can('events.moderate') || can('finance.manage')) && <input className="input" placeholder="Motif (5 caractères min.)" value={reason[c.id] ?? ''} onChange={(e) => setReason({ ...reason, [c.id]: e.target.value })} aria-label="Motif" />}
              <div className="rowbtns">
                {can('events.moderate') && (c.moderationHiddenAt
                  ? <button type="button" className="btn btn-outline sm" onClick={() => post(`/admin/events/${c.id}/unhide`, {})}>Rétablir</button>
                  : <button type="button" className="btn btn-ghost sm danger" disabled={(reason[c.id] ?? '').trim().length < 5} onClick={() => post(`/admin/events/${c.id}/hide`, { reason: reason[c.id] })}>Masquer</button>)}
                {can('finance.manage') && (c.payoutFrozenAt
                  ? <button type="button" className="btn btn-outline sm" onClick={() => post(`/admin/contests/${c.id}/unfreeze`, {})}>Dégeler</button>
                  : <button type="button" className="btn btn-ghost sm" disabled={(reason[c.id] ?? '').trim().length < 5} onClick={() => post(`/admin/contests/${c.id}/freeze`, { reason: reason[c.id] })}>Geler les fonds</button>)}
              </div>
            </td>
          </tr>)}</tbody></table></div>
      <p className="muted small">Masquer : l’événement, son mini-site et ses achats disparaissent du public ; les billets déjà payés restent valides. Geler : bloque les retraits liés à l’événement.</p>
    </section>
  );
}

// ---------- Catégories ----------
export function Categories({ can }: { can: Can }) {
  const { data, error, load, setError } = useLoad<{ items: any[] }>('/admin/categories');
  const [code, setCode] = useState(''); const [label, setLabel] = useState('');
  const [edit, setEdit] = useState<Record<string, string>>({});
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api('/admin/categories', { body: { code, label } }); setCode(''); setLabel(''); await load(); } catch (err) { setError(msg(err)); }
  };
  const patch = async (c: string, body: object) => { try { await api(`/admin/categories/${c}`, { method: 'PATCH', body }); await load(); } catch (err) { setError(msg(err)); } };
  return (
    <section>
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Code</th><th>Libellé</th><th>Événements</th><th>État</th>{can('catalog.manage') && <th>Actions</th>}</tr></thead>
        <tbody>{data?.items.map((c) => <tr key={c.code} className={c.isActive ? '' : 'off'}><td><code>{c.code}</code></td>
          <td>{can('catalog.manage') ? <input className="input" value={edit[c.code] ?? c.label} onChange={(e) => setEdit({ ...edit, [c.code]: e.target.value })} aria-label={`Libellé ${c.code}`} /> : c.label}</td>
          <td>{c.eventsCount}</td><td>{c.isActive ? 'Active' : 'Désactivée'}</td>
          {can('catalog.manage') && <td className="rowbtns">
            <button type="button" className="btn btn-ghost sm" disabled={!edit[c.code] || edit[c.code] === c.label} onClick={() => patch(c.code, { label: edit[c.code] })}>Renommer</button>
            <button type="button" className="btn btn-ghost sm" onClick={() => patch(c.code, { isActive: !c.isActive })}>{c.isActive ? 'Désactiver' : 'Réactiver'}</button></td>}
        </tr>)}</tbody></table></div>
      {can('catalog.manage') && <form className="two" onSubmit={create}>
        <label className="field"><span>Code (définitif)</span><input className="input" required pattern="[a-z][a-z0-9_]{1,39}" value={code} onChange={(e) => setCode(e.target.value)} placeholder="gastronomie" /></label>
        <label className="field"><span>Libellé</span><input className="input" required minLength={2} maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Gastronomie" /></label>
        <button type="submit" className="btn btn-outline">Ajouter la catégorie</button>
      </form>}
      <p className="muted small">Une catégorie n’est jamais supprimée : désactivée, elle n’est plus proposée mais reste affichée sur les événements qui l’utilisent.</p>
    </section>
  );
}

// ---------- Types d'événements ----------
const MODULES = ['participants', 'categories', 'voting', 'results', 'ticketing'] as const;
type ModState = 'default' | 'allowed' | 'off';
function TypeEditor({ initial, onSave, isNew }: { initial?: any; isNew?: boolean; onSave: (body: any) => Promise<void> }) {
  const [code, setCode] = useState(initial?.code ?? '');
  const [fr, setFr] = useState(initial?.label?.fr ?? ''); const [en, setEn] = useState(initial?.label?.en ?? '');
  const [desc, setDesc] = useState(initial?.description?.fr ?? '');
  const [one, setOne] = useState(initial?.vocabulary?.participant?.fr ?? 'Participant'); const [many, setMany] = useState(initial?.vocabulary?.participant?.fr_pl ?? 'Participants');
  const [sort, setSort] = useState(String(initial?.sortOrder ?? 500));
  const [mods, setMods] = useState<Record<string, ModState>>(Object.fromEntries(MODULES.map((m) => [m,
    initial?.defaultModules?.includes(m) ? 'default' : initial?.allowedModules?.includes(m) ? 'allowed' : 'off'])));
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [ok, setOk] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null); setOk(false);
    try {
      await onSave({ ...(isNew ? { code } : {}), label: { fr, ...(en ? { en } : {}) }, description: desc ? { fr: desc } : {},
        vocabulary: { participant: { fr: one, fr_pl: many } }, sortOrder: Number(sort) || 0,
        defaultModules: MODULES.filter((m) => mods[m] === 'default'), allowedModules: MODULES.filter((m) => mods[m] === 'allowed') });
      setOk(true);
    } catch (err) { setError(msg(err)); } finally { setBusy(false); }
  };
  return (
    <form className="form" onSubmit={submit}>
      {isNew && <label className="field"><span>Code (définitif)</span><input className="input" required pattern="[a-z][a-z0-9_]{2,39}" value={code} onChange={(e) => setCode(e.target.value)} placeholder="salon_professionnel" /></label>}
      <div className="two">
        <label className="field"><span>Libellé (français)</span><input className="input" required minLength={2} maxLength={60} value={fr} onChange={(e) => setFr(e.target.value)} /></label>
        <label className="field"><span>Libellé (anglais)</span><input className="input" maxLength={60} value={en} onChange={(e) => setEn(e.target.value)} /></label>
      </div>
      <label className="field"><span>Description</span><input className="input" maxLength={300} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
      <div className="two">
        <label className="field"><span>Participant (singulier)</span><input className="input" required minLength={2} maxLength={40} value={one} onChange={(e) => setOne(e.target.value)} /></label>
        <label className="field"><span>Participants (pluriel)</span><input className="input" required minLength={2} maxLength={40} value={many} onChange={(e) => setMany(e.target.value)} /></label>
      </div>
      <fieldset className="field"><legend>Rubriques</legend>
        {MODULES.map((m) => <label key={m} className="check-line">{MODULE_LABEL[m]} :
          <select className="input" value={mods[m]} onChange={(e) => setMods({ ...mods, [m]: e.target.value as ModState })} aria-label={`Rubrique ${MODULE_LABEL[m]}`}>
            <option value="default">active par défaut</option><option value="allowed">proposée</option><option value="off">non proposée</option></select></label>)}
      </fieldset>
      <label className="field"><span>Ordre d’affichage</span><input className="input" type="number" min={0} max={10000} value={sort} onChange={(e) => setSort(e.target.value)} /></label>
      <button type="submit" className="btn btn-primary" disabled={busy}>{isNew ? 'Créer le type' : 'Enregistrer'}</button>
      {ok && <span className="muted small"> Enregistré.</span>}
      <Err e={error} />
    </form>
  );
}
export function EventTypes({ can }: { can: Can }) {
  const { data, error, load, setError } = useLoad<{ items: any[] }>('/admin/event-types');
  const [open, setOpen] = useState<string | null>(null);
  const toggle = async (t: any) => { try { await api(`/admin/event-types/${t.code}`, { method: 'PATCH', body: { isActive: !t.isActive } }); await load(); } catch (e) { setError(msg(e)); } };
  const mods = (list: string[]) => list.map((m) => MODULE_LABEL[m]).join(', ') || '—';
  return (
    <section>
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Type</th><th>Participants</th><th>Rubriques par défaut</th><th>Proposées</th><th>Événements</th><th>État</th>{can('catalog.manage') && <th />}</tr></thead>
        <tbody>{data?.items.map((t) => <tr key={t.code} className={t.isActive ? '' : 'off'}>
          <td><strong>{t.label.fr}</strong><div className="muted small"><code>{t.code}</code></div></td><td>{t.vocabulary?.participant?.fr_pl ?? '—'}</td>
          <td className="small">{mods(t.defaultModules)}</td><td className="small">{mods(t.allowedModules)}</td><td>{t.eventsCount}</td><td>{t.isActive ? 'Actif' : 'Désactivé'}</td>
          {can('catalog.manage') && <td className="rowbtns"><button type="button" className="btn btn-ghost sm" onClick={() => setOpen(open === t.code ? null : t.code)}>Modifier</button>
            {t.code !== 'contest' && <button type="button" className="btn btn-ghost sm" onClick={() => toggle(t)}>{t.isActive ? 'Désactiver' : 'Réactiver'}</button>}</td>}
        </tr>)}</tbody></table></div>
      {can('catalog.manage') && open && open !== '__new' && data && (
        <div className="panel"><h3>Modifier « {data.items.find((t) => t.code === open)?.label.fr} »</h3>
          <TypeEditor key={open} initial={data.items.find((t) => t.code === open)} onSave={async (b) => { await api(`/admin/event-types/${open}`, { method: 'PATCH', body: b }); await load(); }} /></div>)}
      {can('catalog.manage') && (open === '__new'
        ? <div className="panel"><h3>Nouveau type d’événement</h3><TypeEditor isNew onSave={async (b) => { await api('/admin/event-types', { body: b }); await load(); setOpen(null); }} /></div>
        : <button type="button" className="btn btn-outline" onClick={() => setOpen('__new')}>Ajouter un type d’événement</button>)}
      <p className="muted small">Un type n’est jamais supprimé. Désactivé, il n’est plus proposé à la création ; les événements existants le gardent. Le type « Concours » (type par défaut des concours existants) reste toujours actif. Les rubriques possibles sont celles qui existent dans la plateforme ; le mini-site est toujours inclus.</p>
    </section>
  );
}

// ---------- Transactions ----------
export function Transactions() {
  const [type, setType] = useState<'vote' | 'ticket'>('vote'); const [status, setStatus] = useState(''); const [term, setTerm] = useState(''); const [page, setPage] = useState(1);
  const { data, error } = useLoad<{ items: any[]; hasMore: boolean }>(`/admin/transactions?type=${type}&page=${page}&q=${encodeURIComponent(term)}${status ? `&status=${status}` : ''}`);
  return (
    <section>
      <div className="tabs" role="tablist" aria-label="Nature">{(['vote', 'ticket'] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={type === t} className={type === t ? 'on' : ''} onClick={() => { setType(t); setPage(1); }}>{t === 'vote' ? 'Votes (VT-)' : 'Billets (TK-)'}</button>)}</div>
      <div className="two">
        <input className="input" placeholder="Référence, référence agrégateur ou événement" value={term} onChange={(e) => { setTerm(e.target.value); setPage(1); }} aria-label="Recherche" />
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Statut"><option value="">Tous les statuts</option>
          {Object.entries(TX_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Date</th><th>Référence</th><th>Événement</th><th>Agrégateur</th><th>Statut</th><th className="num">Payé</th><th className="num">Commission</th><th className="num">Net organisateur</th></tr></thead>
        <tbody>{data?.items.length === 0 && <tr><td colSpan={8} className="muted">Aucune transaction.</td></tr>}
          {data?.items.map((t) => <tr key={t.paymentId}><td>{dateTime(t.initiatedAt)}</td><td><code>{t.orderReference}</code></td><td>{t.contestName}</td>
            <td className="small">{t.provider}<div className="muted">{t.providerReference ?? '—'}</div></td>
            <td>{TX_STATUS[t.status] ?? t.status}{t.needsRefund && <div className="error small">À rembourser</div>}</td><td className="num">{xaf(t.amountXaf)}</td>
            <td className="num">{xaf(t.commissionXaf)} <span className="muted small">({t.commissionRateBps / 100} %)</span></td><td className="num">{xaf(t.creatorNetXaf)}</td></tr>)}</tbody></table></div>
      <div className="actions"><button type="button" className="btn btn-ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button><span className="muted small">Page {page}</span>
        <button type="button" className="btn btn-ghost sm" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>Suivant</button></div>
    </section>
  );
}

// ---------- Commissions ----------
export function Commissions() {
  const { data, error } = useLoad<any>('/admin/commissions');
  if (error) return <Err e={error} />;
  if (!data) return <p className="muted">Chargement…</p>;
  return (
    <section>
      <div className="stats">
        <div className="stat"><b>{xaf(data.totals.votesXaf)}</b><span>commissions sur les votes ({data.rates.voteBps / 100} %)</span></div>
        <div className="stat"><b>{xaf(data.totals.ticketsXaf)}</b><span>commissions sur les billets ({data.rates.ticketBps / 100} %)</span></div>
        <div className="stat"><b>{xaf(data.totals.votesXaf + data.totals.ticketsXaf)}</b><span>total encaissé par VOTALLY</span></div>
      </div>
      <h3>Par mois (12 derniers mois)</h3>
      <div className="tablewrap"><table className="table"><thead><tr><th>Mois</th><th className="num">Votes</th><th className="num">Billets</th></tr></thead>
        <tbody>{data.monthly.length === 0 && <tr><td colSpan={3} className="muted">Aucune commission.</td></tr>}
          {data.monthly.map((m: any) => <tr key={m.month}><td>{m.month}</td><td className="num">{xaf(m.votesXaf)}</td><td className="num">{xaf(m.ticketsXaf)}</td></tr>)}</tbody></table></div>
      <h3>Principaux événements</h3>
      <div className="tablewrap"><table className="table"><thead><tr><th>Événement</th><th className="num">Votes</th><th className="num">Billets</th></tr></thead>
        <tbody>{data.events.map((e: any) => <tr key={e.id}><td>{e.name}</td><td className="num">{xaf(e.votesXaf)}</td><td className="num">{xaf(e.ticketsXaf)}</td></tr>)}</tbody></table></div>
      <p className="muted small">Montants lus dans le grand livre (comptes REVENUE:COMMISSION et REVENUE:COMMISSION:TICKETING), remboursements déduits. Les taux sont appliqués par le serveur et figés sur chaque commande.</p>
    </section>
  );
}

// ---------- Litiges ----------
const DISPUTE_STATUS: Record<string, string> = { open: 'Ouvert', investigating: 'En cours d’examen', resolved: 'Résolu', rejected: 'Rejeté' };
const TX_TYPE: Record<string, string> = { vote: 'Paiement de votes', ticket: 'Paiement de billets', payout: 'Retrait', other: 'Autre' };
function DisputeDetail({ id, can, onChange }: { id: string; can: Can; onChange: () => void }) {
  const { data, error, load, setError } = useLoad<{ dispute: any; notes: any[]; staff: any[] }>(`/admin/disputes/${id}`);
  const [note, setNote] = useState(''); const [resolution, setResolution] = useState('');
  const patch = async (body: object) => { try { await api(`/admin/disputes/${id}`, { method: 'PATCH', body }); await load(); onChange(); } catch (e) { setError(msg(e)); } };
  const addNote = async () => { try { await api(`/admin/disputes/${id}/notes`, { body: { body: note } }); setNote(''); await load(); } catch (e) { setError(msg(e)); } };
  if (!data) return <Err e={error} />;
  const d = data.dispute; const closed = d.status === 'resolved' || d.status === 'rejected';
  return (
    <div className="panel">
      <h3>{d.reference} — {d.subject}</h3>
      <p className="small">{TX_TYPE[d.transactionType]}{d.transactionReference && <> · <code>{d.transactionReference}</code></>}{d.contestName && <> · {d.contestName}</>}
        {d.paymentStatus && <> · paiement {TX_STATUS[d.paymentStatus] ?? d.paymentStatus} ({xaf(d.paymentAmountXaf)})</>}
        {d.payoutStatus && <> · retrait {d.payoutStatus} ({xaf(d.payoutAmountXaf)})</>}
        {d.payoutFrozenAt && <> · <span className="error">fonds de l’événement gelés</span></>}</p>
      <p className="small">Plaignant : {d.complainantName ?? '—'} {d.complainantContact && `(${d.complainantContact})`} · ouvert le {dateTime(d.openedAt)} par {d.openedByName ?? '—'}</p>
      <p>{d.description}</p>
      <p><b>Statut :</b> {DISPUTE_STATUS[d.status]}{d.resolution && <> — {d.resolution}</>}</p>
      <h4>Suivi</h4>
      <ul className="plain">{data.notes.length === 0 && <li className="muted">Aucune note.</li>}
        {data.notes.map((n) => <li key={n.id}><span className="muted small">{dateTime(n.createdAt)} · {n.authorName ?? n.authorEmail}</span><br />{n.body}</li>)}</ul>
      {can('disputes.manage') && <>
        <label className="field"><span>Ajouter une note</span><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button type="button" className="btn btn-ghost sm" disabled={note.trim().length < 2} onClick={addNote}>Ajouter la note</button>
        <label className="field"><span>Assigné à</span>
          <select className="input" value={d.assignedTo ?? ''} onChange={(e) => patch({ assignedTo: e.target.value || null })} aria-label="Assigné à">
            <option value="">Personne</option>{data.staff.map((s) => <option key={s.id} value={s.id}>{s.fullName ?? s.email} ({STAFF_LABEL[s.staffRole]})</option>)}</select></label>
        <div className="rowbtns">
          {d.status !== 'investigating' && <button type="button" className="btn btn-outline sm" onClick={() => patch({ status: 'investigating' })}>{closed ? 'Rouvrir' : 'Passer en examen'}</button>}
        </div>
        {!closed && <>
          <label className="field"><span>Résolution (obligatoire pour clore)</span><textarea className="input" rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} /></label>
          <div className="rowbtns">
            <button type="button" className="btn btn-primary sm" disabled={resolution.trim().length < 5} onClick={() => patch({ status: 'resolved', resolution })}>Marquer résolu</button>
            <button type="button" className="btn btn-ghost sm" disabled={resolution.trim().length < 5} onClick={() => patch({ status: 'rejected', resolution })}>Rejeter</button>
          </div></>}
        <p className="muted small">Un remboursement se fait chez l’agrégateur puis dans « Remboursements » ; un gel des fonds dans « Événements ». Le litige garde la trace de la décision.</p>
      </>}
      <Err e={error} />
    </div>
  );
}
export function Disputes({ can }: { can: Can }) {
  const [status, setStatus] = useState('');
  const { data, error, load, setError } = useLoad<{ items: any[] }>(`/admin/disputes${status ? `?status=${status}` : ''}`);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState({ transactionType: 'vote', transactionReference: '', complainantName: '', complainantContact: '', subject: '', description: '' });
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const body = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== '' || k === 'subject' || k === 'description'));
      const r = await api<{ dispute: { id: string } }>('/admin/disputes', { body });
      setForm({ ...form, transactionReference: '', complainantName: '', complainantContact: '', subject: '', description: '' }); await load(); setOpen(r.dispute.id);
    } catch (err) { setError(msg(err)); }
  };
  return (
    <section>
      <div className="tabs" role="tablist" aria-label="Statut">{[['', 'Tous'], ...Object.entries(DISPUTE_STATUS)].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Référence</th><th>Objet</th><th>Transaction</th><th>Événement</th><th>Statut</th><th>Assigné</th><th /></tr></thead>
        <tbody>{data?.items.length === 0 && <tr><td colSpan={7} className="muted">Aucun litige.</td></tr>}
          {data?.items.map((d) => <tr key={d.id}><td><code>{d.reference}</code><div className="muted small">{dateTime(d.openedAt)}</div></td><td>{d.subject}</td>
            <td className="small">{TX_TYPE[d.transactionType]}{d.transactionReference && <div><code>{d.transactionReference}</code></div>}</td><td>{d.contestName ?? '—'}</td>
            <td>{DISPUTE_STATUS[d.status]}</td><td>{d.assignedName ?? d.assignedEmail ?? '—'}</td>
            <td><button type="button" className="btn btn-outline sm" onClick={() => setOpen(open === d.id ? null : d.id)}>Ouvrir</button></td></tr>)}</tbody></table></div>
      {open && <DisputeDetail key={open} id={open} can={can} onChange={load} />}
      {can('disputes.manage') && (
        <form className="panel form" onSubmit={create}>
          <h3>Ouvrir un litige</h3>
          <div className="two">
            <label className="field"><span>Nature</span><select className="input" value={form.transactionType} onChange={(e) => setForm({ ...form, transactionType: e.target.value })}>
              {Object.entries(TX_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            {form.transactionType !== 'other' && <label className="field"><span>{form.transactionType === 'payout' ? 'Identifiant du retrait' : `Référence (${form.transactionType === 'vote' ? 'VT-…' : 'TK-…'}) ou référence agrégateur`}</span>
              <input className="input" required value={form.transactionReference} onChange={(e) => setForm({ ...form, transactionReference: e.target.value })} /></label>}
          </div>
          <div className="two">
            <label className="field"><span>Plaignant</span><input className="input" maxLength={120} value={form.complainantName} onChange={(e) => setForm({ ...form, complainantName: e.target.value })} /></label>
            <label className="field"><span>Contact du plaignant</span><input className="input" maxLength={160} value={form.complainantContact} onChange={(e) => setForm({ ...form, complainantContact: e.target.value })} /></label>
          </div>
          <label className="field"><span>Objet</span><input className="input" required minLength={5} maxLength={200} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></label>
          <label className="field"><span>Description</span><textarea className="input" required minLength={5} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <button type="submit" className="btn btn-primary">Ouvrir le litige</button>
        </form>)}
    </section>
  );
}

// ---------- Mini-sites ----------
export function Websites() {
  const [term, setTerm] = useState('');
  const { data, error } = useLoad<{ items: any[] }>(`/admin/websites?q=${encodeURIComponent(term)}`);
  return (
    <section>
      <input className="input" placeholder="Rechercher (événement, adresse, domaine)" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Recherche" />
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Événement</th><th>Thème</th><th>Publication</th><th>Domaine</th><th>Visibilité</th><th /></tr></thead>
        <tbody>{data?.items.length === 0 && <tr><td colSpan={6} className="muted">Aucun mini-site.</td></tr>}
          {data?.items.map((w) => <tr key={w.contestId}><td><strong>{w.name}</strong><div className="muted small">{w.ownerName ?? w.ownerEmail}</div></td><td>{w.themeCode}</td>
            <td className="small">{w.publishedVersion ? `Version ${w.publishedVersion} publiée le ${dateTime(w.publishedAt)}` : 'Non publié'}{w.draftVersion !== w.publishedVersion && <div className="muted">Brouillon v{w.draftVersion}</div>}</td>
            <td className="small">{w.customDomain ? `${w.customDomain} ${w.domainVerifiedAt ? '(vérifié)' : '(non vérifié)'}` : '—'}</td>
            <td>{w.moderationHiddenAt ? <span className="error">Masqué</span> : STATUS_LABEL[w.status as keyof typeof STATUS_LABEL]}</td>
            <td>{w.status !== 'draft' && !w.moderationHiddenAt && <a className="btn btn-ghost sm" href={`/${w.slug}`} target="_blank" rel="noopener noreferrer">Voir</a>}</td></tr>)}</tbody></table></div>
      <p className="muted small">Pour retirer un mini-site du public, masquez l’événement dans « Événements » (action de modération, réversible et journalisée).</p>
    </section>
  );
}

// ---------- Paramètres globaux ----------
export function Settings({ can }: { can: Can }) {
  const { data, error, load, setError } = useLoad<{ items: any[]; fixed: { ticketCommissionBps: number } }>('/admin/settings');
  const [edit, setEdit] = useState<Record<string, string>>({});
  const save = async (key: string) => { try { await api(`/admin/settings/${key}`, { method: 'PATCH', body: { value: Number(edit[key]) } }); setEdit({ ...edit, [key]: '' }); await load(); } catch (e) { setError(msg(e)); } };
  return (
    <section>
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Paramètre</th><th>Valeur</th><th>Modifié le</th>{can('settings.manage') && <th />}</tr></thead>
        <tbody>{data?.items.map((s) => <tr key={s.key}><td><strong>{s.bounds?.label ?? s.description ?? s.key}</strong><div className="muted small"><code>{s.key}</code></div></td>
          <td>{can('settings.manage') && s.editable
            ? <input className="input" type="number" min={s.bounds.min} max={s.bounds.max} placeholder={String(s.value)} value={edit[s.key] ?? ''} onChange={(e) => setEdit({ ...edit, [s.key]: e.target.value })} aria-label={s.key} />
            : <b>{String(s.value)}</b>}
            {s.editable && <div className="muted small">Entre {s.bounds.min} et {s.bounds.max}</div>}</td>
          <td className="small">{dateTime(s.updatedAt)}</td>
          {can('settings.manage') && <td>{s.editable ? <button type="button" className="btn btn-outline sm" disabled={!edit[s.key]} onClick={() => save(s.key)}>Enregistrer</button> : <span className="muted small">Non modifiable ici</span>}</td>}
        </tr>)}
          {data && <tr><td><strong>Commission sur les billets (points de base)</strong><div className="muted small">fixée dans le code et la base</div></td><td><b>{data.fixed.ticketCommissionBps}</b></td><td /><td><span className="muted small">Non modifiable ici</span></td></tr>}
        </tbody></table></div>
      <p className="muted small">Les taux de commission (8 % votes, 5 % billets, identiques pour tous les types) ne se modifient pas depuis l’administration. Chaque changement de paramètre est journalisé avec son auteur.</p>
    </section>
  );
}

// ---------- Modération (événements masqués + alertes de fraude) ----------
export function Moderation({ can, FraudPanel }: { can: Can; FraudPanel: () => React.ReactElement }) {
  const { data, error, load, setError } = useLoad<{ items: any[] }>('/admin/events');
  const hidden = data?.items.filter((c) => c.moderationHiddenAt) ?? [];
  const unhide = async (id: string) => { try { await api(`/admin/events/${id}/unhide`, { body: {} }); await load(); } catch (e) { setError(msg(e)); } };
  return (
    <section>
      <h3>Événements masqués</h3>
      <Err e={error} />
      <div className="tablewrap"><table className="table"><thead><tr><th>Événement</th><th>Motif</th><th>Depuis</th><th /></tr></thead>
        <tbody>{hidden.length === 0 && <tr><td colSpan={4} className="muted">Aucun événement masqué.</td></tr>}
          {hidden.map((c) => <tr key={c.id}><td>{c.name}<div className="muted small">{c.slug}</div></td><td>{c.moderationReason}</td><td>{dateTime(c.moderationHiddenAt)}</td>
            <td>{can('events.moderate') && <button type="button" className="btn btn-outline sm" onClick={() => unhide(c.id)}>Rétablir</button>}</td></tr>)}</tbody></table></div>
      <p className="muted small">Pour masquer un événement, utilisez « Événements » (motif obligatoire).</p>
      {can('fraud.review') && <><h3>Alertes de fraude</h3><FraudPanel /></>}
    </section>
  );
}
