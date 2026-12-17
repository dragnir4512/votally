'use client';
import { CheckCircle2, Clock, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { useCooldown } from '../../lib/useCooldown';
import { CooldownNote } from '../ui/Forms';
import { OperatorMark, OPERATOR_LABEL } from '../ui/Operator';
import { StatusPill, useConfirm } from '../ui/Kit';

export type Destination = { id: string; slot: 'primary' | 'secondary'; method: 'mtn_momo' | 'orange_money'; phoneMasked: string; accountName: string; verified: boolean };
const SLOT_LABEL = { primary: 'Numéro principal', secondary: 'Numéro secondaire' } as const;

/**
 * Numéros de retrait (capture 6) : un principal, un secondaire facultatif. Chacun est vérifié par un code envoyé
 * par SMS au numéro lui-même ; toute modification exige une nouvelle vérification (règle portée par la base).
 */
export default function PayoutDestinations({ onChange }: { onChange?: (list: Destination[]) => void }) {
  const [list, setList] = useState<Destination[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const r = await api<{ destinations: Destination[] }>('/me/payout-destinations'); setList(r.destinations); onChange?.(r.destinations); }
    catch { setError('Impossible de charger les numéros de retrait.'); }
  }, [onChange]);
  useEffect(() => { void load(); }, [load]);
  if (!list) return error ? <p className="error">{error}</p> : <p className="muted">Chargement des numéros…</p>;
  const primary = list.find((d) => d.slot === 'primary'), secondary = list.find((d) => d.slot === 'secondary');
  return (
    <div className="vk-dest-grid">
      <DestinationCard slot="primary" current={primary} onSaved={load} />
      {primary ? <DestinationCard slot="secondary" current={secondary} onSaved={load} />
        : <div className="vk-dest vk-dest-empty"><p className="muted small">Le numéro secondaire pourra être ajouté après l’enregistrement du numéro principal.</p></div>}
    </div>
  );
}

function DestinationCard({ slot, current, onSaved }: { slot: 'primary' | 'secondary'; current?: Destination; onSaved: () => Promise<void> }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'verify'>('view');
  const [form, setForm] = useState({ method: current?.method ?? 'mtn_momo', phone: '', accountName: '' });
  const [challenge, setChallenge] = useState(''); const [code, setCode] = useState(''); const [devCode, setDevCode] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const wait = useCooldown();
  const { confirm, dialog } = useConfirm();

  const run = async (fn: () => Promise<void>) => {
    if (busy) return; setBusy(true); setError(''); setMessage('');
    try { await fn(); } catch (e) { if (!wait.fromError(e)) setError(e instanceof ApiError ? e.message : 'Une erreur est survenue.'); } finally { setBusy(false); }
  };
  const sendCode = () => run(async () => {
    const r = await api<{ challenge: string; devCode?: string; retryAfter?: number; phoneMasked: string }>(`/me/payout-destinations/${slot}/challenge`, { body: {} });
    setChallenge(r.challenge); setDevCode(r.devCode ?? ''); setCode(''); wait.start(r.retryAfter); setMode('verify');
    setMessage(`Code envoyé par SMS au ${r.phoneMasked}.`);
  });
  const verify = () => run(async () => {
    await api(`/me/payout-destinations/${slot}/verify`, { body: { challenge, code } });
    setMode('view'); setChallenge(''); setCode(''); setDevCode(''); await onSaved(); setMessage('Numéro vérifié. Il peut recevoir des retraits.');
  });
  const save = async () => {
    if (current && !(await confirm({ title: 'Modifier ce numéro de retrait ?', confirmLabel: 'Modifier le numéro',
      message: <>Le numéro actuel ({current.phoneMasked}) sera remplacé. Le nouveau numéro devra être <strong>vérifié par code</strong> avant de recevoir un retrait.</> }))) return;
    await run(async () => {
      await api(`/me/payout-destinations/${slot}`, { method: 'PUT', body: { method: form.method, phone: form.phone, ...(form.accountName.trim() ? { accountName: form.accountName.trim() } : {}) } });
      await onSaved(); setMode('view'); setForm({ ...form, phone: '' });
      setMessage('Numéro enregistré. Vérifie-le maintenant pour pouvoir l’utiliser.');
    });
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Retirer le numéro secondaire ?', danger: true, confirmLabel: 'Retirer',
      message: 'Il ne pourra plus recevoir de retraits. Les retraits passés ne sont pas modifiés.' }))) return;
    await run(async () => { await api('/me/payout-destinations/secondary', { method: 'DELETE' }); await onSaved(); });
  };

  if (!current && mode === 'view') {
    return (
      <div className="vk-dest vk-dest-empty">
        <span className="vk-dest-slot">{SLOT_LABEL[slot]}</span>
        <p className="muted small">{slot === 'secondary' ? 'Facultatif : un second compte Mobile Money pour recevoir tes retraits, par exemple sur l’autre opérateur.' : 'Le numéro sur lequel tu reçois tes retraits.'}</p>
        <button className="vt-btn vt-btn-outline vt-btn-sm" type="button" onClick={() => setMode('edit')}><Plus size={16} aria-hidden="true" />Ajouter un numéro</button>
      </div>
    );
  }
  return (
    <div className={`vk-dest${current?.verified ? ' is-verified' : current ? ' is-pending' : ''}`}>
      {dialog}
      <div className="vk-dest-head">
        <span className="vk-dest-slot">{SLOT_LABEL[slot]}</span>
        {current && (current.verified ? <StatusPill tone="success">Vérifié</StatusPill> : <StatusPill tone="warning">En attente de vérification</StatusPill>)}
      </div>
      {current && mode !== 'edit' && (
        <div className="vk-dest-id">
          <OperatorMark method={current.method} />
          <div><strong>{current.phoneMasked}</strong><span>{OPERATOR_LABEL[current.method]} · {current.accountName}</span></div>
        </div>
      )}
      {mode === 'edit' && (
        <div className="vk-dest-form">
          <div className="vk-op-choice" role="radiogroup" aria-label="Opérateur">
            {(['mtn_momo', 'orange_money'] as const).map((m) => (
              <label key={m} className={form.method === m ? 'is-on' : ''}>
                <input type="radio" name={`op-${slot}`} checked={form.method === m} onChange={() => setForm({ ...form, method: m })} />
                <OperatorMark method={m} size="sm" /><span>{OPERATOR_LABEL[m]}</span>
              </label>
            ))}
          </div>
          <label className="field"><span>Numéro Mobile Money</span>
            <div className="phone"><span className="prefix">+237</span><input type="tel" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/[^\d\s+]/g, '') })} placeholder="6XX XXX XXX" /></div></label>
          <label className="field"><span>Nom du titulaire <small className="muted">(facultatif : nom de ton dossier par défaut)</small></span>
            <input className="input" value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} maxLength={160} /></label>
          <div className="vk-dest-actions">
            <button className="vt-btn vt-btn-primary vt-btn-sm" type="button" disabled={busy || form.phone.replace(/\D/g, '').length < 8} onClick={save}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
            <button className="vt-btn vt-btn-outline vt-btn-sm" type="button" disabled={busy} onClick={() => { setMode('view'); setError(''); }}>Annuler</button>
          </div>
        </div>
      )}
      {mode === 'verify' && (
        <div className="vk-dest-form">
          {devCode && <p className="devhint">Mode développement : code {devCode}</p>}
          <label className="field"><span>Code reçu par SMS</span><input className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
          <div className="vk-dest-actions">
            <button className="vt-btn vt-btn-primary vt-btn-sm" type="button" disabled={busy || code.length !== 6} onClick={verify}><ShieldCheck size={16} aria-hidden="true" />Valider le code</button>
            <button className="vt-btn vt-btn-outline vt-btn-sm" type="button" disabled={busy || wait.active} onClick={sendCode}>{wait.active ? `Renvoyer (${wait.label})` : 'Renvoyer le code'}</button>
            <button className="btn btn-link" type="button" onClick={() => setMode('view')}>Plus tard</button>
          </div>
        </div>
      )}
      {mode === 'view' && current && (
        <div className="vk-dest-actions">
          {!current.verified && <button className="vt-btn vt-btn-primary vt-btn-sm" type="button" disabled={busy || wait.active} onClick={sendCode}><ShieldCheck size={16} aria-hidden="true" />{wait.active ? `Nouveau code dans ${wait.label}` : 'Vérifier ce numéro'}</button>}
          <button className="vt-btn vt-btn-outline vt-btn-sm" type="button" disabled={busy} onClick={() => { setForm({ method: current.method, phone: '', accountName: '' }); setMode('edit'); }}><Pencil size={15} aria-hidden="true" />Modifier</button>
          {slot === 'secondary' && <button className="vt-btn vt-btn-outline vt-btn-sm vk-btn-quiet-danger" type="button" disabled={busy} onClick={remove}><Trash2 size={15} aria-hidden="true" />Retirer</button>}
        </div>
      )}
      <CooldownNote remaining={mode === 'view' ? 0 : wait.remaining} label={wait.label} />
      {message && <p className="vk-inline-ok" role="status">{current?.verified ? <CheckCircle2 size={16} aria-hidden="true" /> : <Clock size={16} aria-hidden="true" />}{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
