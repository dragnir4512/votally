'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { ROLE_LABEL, type Member, type Role } from '../../lib/creator';
import { Check, Copy, Eye, Link2, ShieldCheck, UserCog, UserMinus, Users } from 'lucide-react';
import { EmptyState, StatusPill, useConfirm } from '../ui/Kit';

const ROLE_INFO: Record<'manager' | 'viewer', { icon: typeof Eye; title: string; text: string }> = {
  manager: { icon: UserCog, title: 'Gestionnaire', text: 'Gère les candidats, le contenu et le suivi. Pas d’accès aux tarifs, aux paramètres structurants ni aux montants.' },
  viewer: { icon: Eye, title: 'Observateur', text: 'Consulte les candidats, le classement et les indicateurs. Aucune modification, aucune donnée financière.' },
};
const initials = (m: Member) => (m.fullName ?? m.email ?? '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('');

export default function TeamTab({ contestId, isOwner }: { contestId: string; isOwner: boolean }) {
  const [members, setMembers] = useState<Member[]>([]);
  const { confirm, dialog } = useConfirm();
  const [role, setRole] = useState<'manager' | 'viewer'>('viewer');
  const [link, setLink] = useState(''); const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null); const [busyMember, setBusyMember] = useState('');
  const load = useCallback(() => api<{ members: Member[] }>(`/contests/${contestId}/members`).then((r) => setMembers(r.members)).catch((e) => setError(e instanceof ApiError ? e.message : 'Impossible de charger les membres.')), [contestId]);
  useEffect(() => { load(); }, [load]);

  const invite = async () => {
    setError(null); setCopied(false);
    try { const r = await api<{ inviteToken: string }>(`/contests/${contestId}/members/invite`, { body: { role } }); setLink(`${window.location.origin}/invitation?token=${r.inviteToken}`); await load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Erreur lors de la création du lien.'); }
  };
  const changeRole = async (m: Member, nextRole: 'manager' | 'viewer') => {
    if (m.role === nextRole) return;
    setError(null); setBusyMember(m.id);
    try { await api(`/contests/${contestId}/members/${m.id}`, { method: 'PATCH', body: { role: nextRole } }); await load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Impossible de modifier ce rôle.'); }
    finally { setBusyMember(''); }
  };
  const revoke = async (m: Member) => {
    if (!(await confirm({ title: 'Retirer cet accès ?', message: `${m.fullName ?? m.email ?? 'Cette personne'} ne pourra plus ouvrir la gestion de cet événement.`, confirmLabel: 'Retirer l’accès', danger: true }))) return;
    setError(null);
    try { await api(`/contests/${contestId}/members/${m.id}`, { method: 'DELETE' }); await load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Impossible de retirer cet accès.'); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { window.prompt('Copie ce lien', link); } };

  return (
    <section className="team">
      {dialog}
      {members.length === 0
        ? <EmptyState compact icon={Users} title="Aucun collaborateur pour le moment">Invite un gestionnaire pour t’aider, ou un observateur pour suivre l’événement.</EmptyState>
        : <ul className="team-list">{members.map((m) => (
          <li key={m.id}>
            <span className={`team-avatar is-${m.role}`} aria-hidden="true">{m.status === 'active' ? initials(m) : <Link2 size={16} />}</span>
            <div className="team-who"><strong>{m.fullName ?? m.email ?? 'Invitation en attente'}</strong>{m.fullName && m.email && <small>{m.email}</small>}</div>
            <StatusPill tone={m.status === 'active' ? 'success' : 'warning'}>{m.status === 'active' ? 'Actif' : 'Invitation en attente'}</StatusPill>
            <div className="team-role">{isOwner && m.role !== 'owner'
              ? <select className="input" aria-label={`Rôle de ${m.email ?? 'ce membre'}`} value={m.role} disabled={busyMember === m.id} onChange={(e) => changeRole(m, e.target.value as 'manager' | 'viewer')}>
                  <option value="viewer">Observateur</option><option value="manager">Gestionnaire</option></select>
              : <span className="team-role-label">{m.role === 'owner' && <ShieldCheck size={14} aria-hidden="true" />}{ROLE_LABEL[m.role as Role]}</span>}</div>
            {isOwner && (m.role !== 'owner'
              ? <button type="button" className="btn btn-ghost sm danger" onClick={() => revoke(m)}><UserMinus size={14} aria-hidden="true" /> Retirer</button>
              : <span />)}
          </li>))}</ul>}
      {isOwner ? (
        <div className="team-invite">
          <h4>Inviter quelqu’un</h4>
          <div className="role-cards" role="radiogroup" aria-label="Rôle de la personne invitée">
            {(['manager', 'viewer'] as const).map((r) => { const I = ROLE_INFO[r].icon; return (
              <label key={r} className={`role-card${role === r ? ' is-on' : ''}`}>
                <input type="radio" name="invite-role" value={r} checked={role === r} onChange={() => setRole(r)} className="sr-only" />
                <span className="role-card-icon"><I size={18} aria-hidden="true" /></span>
                <span><strong>{ROLE_INFO[r].title}</strong><small>{ROLE_INFO[r].text}</small></span>
                {role === r && <Check className="role-card-check" size={16} aria-hidden="true" />}
              </label>); })}
          </div>
          <button type="button" className="btn btn-primary" onClick={invite}><Link2 size={16} aria-hidden="true" /> Créer un lien d’invitation</button>
          {link && <div className="notice team-link"><p className="small">Lien valable 7 jours, à envoyer par WhatsApp ou email. La personne doit se connecter (ou créer un compte) pour l’accepter.</p>
            <div className="team-link-row"><input className="input" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Lien d'invitation" />
            <button type="button" className="btn btn-outline" onClick={copy}>{copied ? <><Check size={15} aria-hidden="true" /> Lien copié</> : <><Copy size={15} aria-hidden="true" /> Copier le lien</>}</button></div></div>}
        </div>
      ) : <p className="muted small">Seul le propriétaire peut inviter, modifier les rôles ou retirer des collaborateurs.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
