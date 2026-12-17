'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '../../lib/client';
import { passwordValid } from '../../lib/password';
import { useCooldown } from '../../lib/useCooldown';
import { CooldownNote, PasswordField } from '../../components/ui/Forms';

export default function MotDePasseOublie() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devCode, setDevCode] = useState('');
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const wait = useCooldown();
  const requestCode = async (e?: React.FormEvent) => {
    e?.preventDefault(); if (busy || wait.active) return; setBusy(true); setError(''); setMessage('');
    try {
      const r = await api<{ message: string; devCode?: string; retryAfter?: number }>('/auth/password/forgot', { body: identifier.trim().includes('@') ? { email: identifier.trim() } : { phone: identifier.trim() } });
      setMessage(r.message); setDevCode(r.devCode ?? ''); setStep('reset'); wait.start(r.retryAfter);
    } catch (err) { if (!wait.fromError(err)) setError(err instanceof ApiError ? err.message : 'Impossible de demander un code.'); }
    finally { setBusy(false); }
  };
  const reset = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api('/auth/password/reset', { body: { ...(identifier.trim().includes('@') ? { email: identifier.trim() } : { phone: identifier.trim() }), code, newPassword } });
      router.replace('/connexion?reset=1');
    } catch (err) { setError(err instanceof ApiError ? err.message : 'La réinitialisation a échoué.'); }
    finally { setBusy(false); }
  };
  return <div className="auth-forms">
    {step === 'request' ? <form className="panel auth-card" onSubmit={requestCode}>
      <span className="auth-eyebrow">RÉCUPÉRATION DU COMPTE</span><h1>Mot de passe oublié ?</h1>
      <p className="auth-intro">Le code est envoyé à l’adresse email ou au numéro de téléphone vérifié associé à ton compte.</p>
      <label className="field"><span>Email ou numéro de téléphone</span><input className="input" required type="text" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="vous@exemple.com ou +237 6…" /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <CooldownNote remaining={wait.remaining} label={wait.label}>Trop de demandes. Tu pourras réessayer dans</CooldownNote>
      <button className="btn btn-primary block" type="submit" disabled={busy || !identifier.trim() || wait.active}>{busy ? 'Envoi…' : wait.active ? `Réessayer dans ${wait.label}` : 'Recevoir un code'}</button>
      <p className="center small"><Link href="/connexion">Retour à la connexion</Link></p>
    </form> : <form className="panel auth-card" onSubmit={reset}>
      <span className="auth-eyebrow">NOUVEAU MOT DE PASSE</span><h1>Réinitialisez votre accès.</h1>
      <p className="auth-intro">{message}</p>
      {devCode && <p className="devhint">Mode développement : code {devCode}</p>}
      <label className="field"><span>Code à 6 chiffres</span><input className="input code" required inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
      <PasswordField label="Nouveau mot de passe" value={newPassword} onChange={setNewPassword} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary block" type="submit" disabled={busy || code.length !== 6 || !passwordValid(newPassword)}>{busy ? 'Modification…' : 'Modifier le mot de passe'}</button>
      <CooldownNote remaining={wait.remaining} label={wait.label} />
      <button className="btn btn-link block" type="button" disabled={busy || wait.active} onClick={() => requestCode()}>{busy ? 'Envoi…' : wait.active ? `Renvoyer un code (${wait.label})` : 'Renvoyer un code'}</button>
    </form>}
  </div>;
}
