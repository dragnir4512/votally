'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { dateTime, xaf } from '../../lib/creator';
import { useMe } from '../../lib/session';
import { Categories, Commissions, Disputes, Events, EventTypes, Moderation, Organizers, Settings, Transactions, Users, Websites, type Can } from './modules';


function useList<T>(path: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const load = useCallback(() => api<{ items: T[] }>(path).then((r) => setItems(r.items)).catch(() => setItems([])), [path]);
  useEffect(() => { load(); }, [load]);
  return { items, load };
}
const msg = (e: unknown) => (e instanceof ApiError ? (e.details ?? e.message) : 'Erreur');

function Overview() {
  const [o, setO] = useState<Record<string, number> | null>(null);
  useEffect(() => { api<{ overview: Record<string, number> }>('/admin/overview').then((r) => setO(r.overview)); }, []);
  if (!o) return <p className="muted">Chargement…</p>;
  // L'API renvoie payoutsFailed7D (conversion snake_case → camelCase du chiffre) : on accepte les deux écritures.
  const value = (k: string) => o[k] ?? o[k.replace(/7d$/, '7D')] ?? 0;
  const cards: [string, string, boolean][] = [['pendingKyc', 'dossiers d\'identité à examiner', o.pendingKyc > 0], ['refundsDue', 'remboursements à faire', o.refundsDue > 0],
    ['openFraudFlags', 'alertes de fraude', o.openFraudFlags > 0], ['payoutsInFlight', 'retraits en cours', false], ['payoutsFailed7d', 'retraits échoués (7 j)', value('payoutsFailed7d') > 0],
    ['unprocessedWebhooks', 'notifications de paiement non traitées', o.unprocessedWebhooks > 0], ['activeContests', 'événements actifs', false]];
  return (
    <>
      <div className="stats">{cards.map(([k, label, warn]) => <div className={`stat${warn ? ' warn' : ''}`} key={k}><b>{value(k)}</b><span>{label}</span></div>)}</div>
      <p className={o.ledgerImbalanceXaf === 0 ? 'notice small' : 'error'}>{o.ledgerImbalanceXaf === 0 ? '✓ Grand livre équilibré (débits = crédits).' : `⚠ Grand livre déséquilibré de ${xaf(o.ledgerImbalanceXaf)} : à investiguer immédiatement.`}</p>
    </>
  );
}

function Kyc() {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const { items, load } = useList<any>(`/admin/kyc?status=${status}`);
  const [open, setOpen] = useState<{ kyc: any; documents: { label: string; key: string }[] } | null>(null);
  const [checked, setChecked] = useState(false); const [reason, setReason] = useState(''); const [error, setError] = useState<string | null>(null);
  const view = async (id: string) => { setError(null); setChecked(false); setReason(''); setOpen(await api(`/admin/kyc/${id}`)); };
  const act = async (kind: 'approve' | 'reject') => {
    try { await api(`/admin/kyc/${open!.kyc.id}/${kind}`, { body: kind === 'approve' ? { nameChecked: true } : { reason } }); setOpen(null); await load(); } catch (e) { setError(msg(e)); }
  };
  return (
    <section>
      <div className="tabs">{(['pending', 'approved', 'rejected'] as const).map((s) => <button key={s} className={status === s ? 'on' : ''} type="button" onClick={() => { setStatus(s); setOpen(null); }}>{{ pending: 'À examiner', approved: 'Validés', rejected: 'Refusés' }[s]}</button>)}</div>
      <div className="tablewrap"><table className="table"><thead><tr><th>Titulaire</th><th>Type</th><th>Compte</th><th>Déposé</th><th /></tr></thead>
        <tbody>{items?.length === 0 && <tr><td colSpan={5} className="muted">Aucun dossier.</td></tr>}
          {items?.map((k) => <tr key={k.id}><td>{k.legalName}</td><td>{k.type === 'individual' ? 'Personne' : 'Organisation'}</td><td>{k.fullName ?? k.email ?? k.phone}</td><td>{dateTime(k.submittedAt)}</td>
            <td><button type="button" className="btn btn-outline sm" onClick={() => view(k.id)}>Examiner</button></td></tr>)}</tbody></table></div>
      {open && (
        <div className="panel">
          <h3>{open.kyc.legalName}</h3>
          <p className="small">Compte VOTALLY : {open.kyc.fullName} · {open.kyc.email ?? open.kyc.phone}<br />
            Mobile Money : <strong>{open.kyc.payoutMethod === 'mtn_momo' ? 'MTN MoMo' : 'Orange Money'} {open.kyc.payoutPhone}</strong> au nom de <strong>{open.kyc.payoutAccountName}</strong>{open.kyc.niu && <> · NIU {open.kyc.niu}</>}</p>
          <p className="small muted">Chaque ouverture d&apos;une pièce est enregistrée dans le journal d&apos;audit.</p>
          <div className="docs">{open.documents.map((d) => <a key={d.key} className="btn btn-ghost sm" href={`/api/admin/files/${d.key}`} target="_blank" rel="noopener noreferrer">Ouvrir : {d.label}</a>)}</div>
          {open.kyc.status === 'pending' && (
            <>
              <label className="check-line"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> J&apos;ai vérifié que le <strong>nom du titulaire du compte Mobile Money correspond à la pièce d&apos;identité</strong>.</label>
              <div className="actions"><button type="button" className="btn btn-primary" disabled={!checked} onClick={() => act('approve')}>Valider le dossier</button></div>
              <label className="field"><span>Ou refuser, avec un motif clair pour l&apos;utilisateur</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Photo illisible, nom différent de la pièce…" /></label>
              <button type="button" className="btn btn-ghost danger" disabled={reason.trim().length < 5} onClick={() => act('reject')}>Refuser le dossier</button>
            </>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}

function Refunds() {
  const { items, load } = useList<any>('/admin/refunds'); const [error, setError] = useState<string | null>(null);
  const done = async (r: { id: string; kind: string; eventCancelled?: boolean }) => {
    const ticket = r.kind === 'ticket';
    const reason = window.prompt(`Motif du remboursement (${ticket ? 'l\'acheteur' : 'le votant'} doit déjà avoir été remboursé chez l'agrégateur) :`,
      ticket && r.eventCancelled ? 'Événement annulé, remboursé via agrégateur' : 'Remboursé via agrégateur');
    if (!reason) return;
    try { await api(ticket ? `/admin/ticket-payments/${r.id}/refund` : `/admin/payments/${r.id}/refund`, { body: { reason } }); await load(); } catch (e) { setError(msg(e)); }
  };
  return (
    <section>
      <p className="muted small">Paiements encaissés à rendre : votes qui n&apos;ont pas pu être comptés, billets payés trop tard ou billets d&apos;un événement annulé. <strong>Rembourse d&apos;abord la personne chez l&apos;agrégateur</strong>, puis valide ici pour passer l&apos;écriture comptable.</p>
      <div className="tablewrap"><table className="table"><thead><tr><th>Date</th><th>Type</th><th>Événement</th><th>Commande</th><th>Acheteur</th><th>Montant</th><th>Agrégateur</th><th /></tr></thead>
        <tbody>{items?.length === 0 && <tr><td colSpan={8} className="muted">Rien à rembourser.</td></tr>}
          {items?.map((r) => <tr key={r.id}><td>{dateTime(r.initiatedAt)}</td><td>{r.kind === 'ticket' ? (r.eventCancelled ? 'Billet · événement annulé' : 'Billet') : 'Vote'}</td><td>{r.contestName}</td><td><code>{r.orderReference}</code></td>
            <td>{r.kind === 'ticket' ? [r.buyerName, r.buyerPhoneMasked, r.buyerEmail].filter(Boolean).join(' · ') : '—'}</td><td>{xaf(r.amountXaf)}</td><td>{r.provider} · <code>{r.providerReference}</code></td>
            <td><button type="button" className="btn btn-outline sm" onClick={() => done(r)}>Marquer remboursé</button></td></tr>)}</tbody></table></div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Fraud() {
  const { items, load } = useList<any>('/admin/fraud?status=open');
  const review = async (id: number, status: 'confirmed' | 'dismissed') => { await api(`/admin/fraud/${id}/review`, { body: { status } }); await load(); };
  return (
    <section>
      <div className="tablewrap"><table className="table"><thead><tr><th>Concours</th><th>Règle</th><th>Score</th><th>Détails</th><th /></tr></thead>
        <tbody>{items?.length === 0 && <tr><td colSpan={5} className="muted">Aucune alerte ouverte.</td></tr>}
          {items?.map((f) => <tr key={f.id}><td>{f.contestName}</td><td><code>{f.rule}</code></td><td>{f.score}</td><td className="small">{JSON.stringify(f.details)}</td>
            <td className="rowbtns"><button type="button" className="btn btn-outline sm" onClick={() => review(f.id, 'confirmed')}>Confirmer</button><button type="button" className="btn btn-ghost sm" onClick={() => review(f.id, 'dismissed')}>Écarter</button></td></tr>)}</tbody></table></div>
      <p className="muted small">Les alertes sont créées par les règles anti-fraude (à venir). L&apos;invalidation d&apos;un vote se fait via l&apos;API : <code>POST /admin/votes/:id/invalidate</code>.</p>
    </section>
  );
}

function Payouts() {
  const { items } = useList<any>('/admin/payouts');
  return (
    <section><div className="tablewrap"><table className="table"><thead><tr><th>Date</th><th>Créateur</th><th>Montant</th><th>Statut</th><th>Détail</th></tr></thead>
      <tbody>{items?.length === 0 && <tr><td colSpan={5} className="muted">Aucun retrait en cours ou échoué.</td></tr>}
        {items?.map((p) => <tr key={p.id}><td>{dateTime(p.requestedAt)}</td><td>{p.fullName ?? p.email}</td><td>{xaf(p.amountXaf)} (reçu {xaf(p.netXaf)})</td><td>{p.status}</td>
          <td className="small">{p.provider && <div>{p.provider}{p.providerReference && <> · <code>{p.providerReference}</code></>}{p.providerStatus && <> · {p.providerStatus}{p.providerStatusDetail ? ` (${p.providerStatusDetail})` : ''}</>}</div>}
            {p.failureReason}{p.providerFailureCode && <> <code>{p.providerFailureCode}</code></>}
            {p.dispatchAttempts > 1 && <div className="muted">{p.dispatchAttempts} envois (même clé d’idempotence)</div>}</td></tr>)}</tbody></table></div></section>
  );
}

type Tab = 'overview' | 'users' | 'organizers' | 'kyc' | 'events' | 'categories' | 'eventTypes' | 'moderation' | 'websites'
  | 'transactions' | 'commissions' | 'refunds' | 'payouts' | 'disputes' | 'settings';
interface ModuleDef { key: Tab; label: string; group: string; perm: string | string[]; description: string; render: (can: Can) => React.ReactElement }

/** Modules de l'administration, regroupés ; chacun n'apparaît que si le rôle de l'équipe le permet (l'API vérifie aussi). */
const MODULES: ModuleDef[] = [
  { key: 'overview', label: 'Vue d’ensemble', group: 'Pilotage', perm: 'overview.read', description: 'Surveille les opérations sensibles et les indicateurs de contrôle de la plateforme.', render: () => <Overview /> },
  { key: 'users', label: 'Utilisateurs', group: 'Comptes', perm: 'users.read', description: 'Comptes, statut, rôle dans l’équipe VOTALLY.', render: (can) => <Users can={can} /> },
  { key: 'organizers', label: 'Organisateurs', group: 'Comptes', perm: 'users.read', description: 'Propriétaires d’événements, identité et solde dû.', render: () => <Organizers /> },
  { key: 'kyc', label: 'Identités', group: 'Comptes', perm: 'kyc.review', description: 'Examine les justificatifs et vérifie la concordance des informations avant validation.', render: () => <Kyc /> },
  { key: 'events', label: 'Événements', group: 'Événements', perm: 'events.read', description: 'Tous les événements, leur activité, la modération et le gel des fonds.', render: (can) => <Events can={can} /> },
  { key: 'categories', label: 'Catégories', group: 'Événements', perm: 'events.read', description: 'Catégories proposées aux organisateurs pour classer leurs événements.', render: (can) => <Categories can={can} /> },
  { key: 'eventTypes', label: 'Types d’événements', group: 'Événements', perm: 'events.read', description: 'Types proposés à la création, vocabulaire et rubriques actives.', render: (can) => <EventTypes can={can} /> },
  { key: 'moderation', label: 'Modération', group: 'Événements', perm: ['events.moderate', 'fraud.review'], description: 'Événements masqués et alertes de fraude.', render: (can) => <Moderation can={can} FraudPanel={Fraud} /> },
  { key: 'websites', label: 'Mini-sites', group: 'Événements', perm: 'events.read', description: 'Publication, thème et domaine des mini-sites.', render: () => <Websites /> },
  { key: 'transactions', label: 'Transactions', group: 'Finances', perm: 'finance.read', description: 'Paiements de votes (VT-) et de billets (TK-), séparés.', render: () => <Transactions /> },
  { key: 'commissions', label: 'Commissions', group: 'Finances', perm: 'finance.read', description: 'Commissions encaissées par VOTALLY, votes et billets séparés.', render: () => <Commissions /> },
  { key: 'refunds', label: 'Remboursements', group: 'Finances', perm: 'finance.read', description: 'Contrôle les paiements qui nécessitent une régularisation après remboursement chez l’agrégateur.', render: () => <Refunds /> },
  { key: 'payouts', label: 'Retraits', group: 'Finances', perm: 'finance.read', description: 'Suit les demandes de retrait et leurs statuts de traitement.', render: () => <Payouts /> },
  { key: 'disputes', label: 'Litiges', group: 'Finances', perm: 'disputes.read', description: 'Réclamations liées à une transaction, suivi et décision.', render: (can) => <Disputes can={can} /> },
  { key: 'settings', label: 'Paramètres globaux', group: 'Plateforme', perm: 'settings.read', description: 'Règles de la plateforme (seuils, délais) ; les commissions sont fixes.', render: (can) => <Settings can={can} /> },
];
const STAFF_LABEL: Record<string, string> = { super_admin: 'Super administrateur', finance: 'Finance', moderator: 'Modération', support: 'Support' };

export default function AdminPanel() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>('overview');
  const [access, setAccess] = useState<{ staffRole: string; permissions: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (me.role === 'admin') api<{ staffRole: string; permissions: string[] }>('/admin/me').then(setAccess).catch(() => setFailed(true)); }, [me.role]);
  if (me.role !== 'admin' || failed) return <div className="admin-denied"><div className="admin-denied-mark">!</div><p className="admin-kicker">Espace sécurisé</p><h2>Accès réservé</h2><p>Cette page est réservée aux administrateurs de VOTALLY.</p></div>;
  if (!access) return <p className="muted">Chargement…</p>;
  const can: Can = (p) => access.permissions.includes(p);
  const visible = MODULES.filter((m) => (Array.isArray(m.perm) ? m.perm.some(can) : can(m.perm)));
  const current = visible.find((m) => m.key === tab) ?? visible[0];
  const groups = [...new Set(visible.map((m) => m.group))];
  return (
    <div className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="admin-kicker">VOTALLY / CONTRÔLE DE LA PLATEFORME</p>
          <h1>Centre d’administration</h1>
          <p className="admin-intro">Comptes, événements, finances, litiges, modération et paramètres de la plateforme.</p>
        </div>
        <div className="admin-access"><span className="admin-access-dot" /> {STAFF_LABEL[access.staffRole] ?? 'Administrateur'}</div>
      </header>
      <nav className="admin-nav admin-nav-grouped" aria-label="Modules d’administration" role="tablist">
        {groups.map((g) => (
          <div key={g} className="admin-nav-group"><span className="admin-nav-group-label">{g}</span>
            {visible.filter((m) => m.group === g).map((m) => <button key={m.key} id={`admin-tab-${m.key}`} role="tab" aria-selected={current?.key === m.key} aria-controls="admin-module"
              tabIndex={current?.key === m.key ? 0 : -1} className={current?.key === m.key ? 'active' : ''} type="button" onClick={() => setTab(m.key)}><span>{m.label}</span></button>)}
          </div>))}
      </nav>
      {current && <section className="admin-module" id="admin-module" role="tabpanel" aria-labelledby={`admin-tab-${current.key}`}>
        <div className="admin-module-heading"><div><p className="admin-kicker">{current.group.toUpperCase()}  /  {current.label.toUpperCase()}</p><h2>{current.label}</h2><p>{current.description}</p></div></div>
        <div className="admin-module-content">{current.render(can)}</div>
      </section>}
      <footer className="admin-foot"><span>Administration</span><span>Accès selon le rôle · Les actions sensibles sont journalisées par le serveur.</span></footer>
    </div>
  );
}
