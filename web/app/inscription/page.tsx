'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { passwordValid } from '../../lib/password';
import { useCooldown } from '../../lib/useCooldown';
import { CooldownNote, PasswordField } from '../../components/ui/Forms';

export default function Inscription() {
  const router = useRouter();
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [by, setBy] = useState<'email' | 'phone'>('email');
  const [f, setF] = useState({ fullName: '', contact: '', password: '', accept: false });
  const [code, setCode] = useState(''); const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  // Deux comptes à rebours distincts : la limite d'inscription (par appareil) et le délai entre deux codes.
  const formWait = useCooldown(), codeWait = useCooldown();
  const target = { [by]: f.contact.trim() };
  const run = async (fn: () => Promise<void>, wait: ReturnType<typeof useCooldown>) => {
    if (busy) return;                                         // évite les doubles envois (double clic, Entrée répétée)
    setBusy(true); setError(null); setInfo(null);
    try { await fn(); }
    catch (e) { if (!wait.fromError(e)) setError(e instanceof ApiError ? (e.details ?? e.message) : 'Erreur'); }
    finally { setBusy(false); }
  };

  const register = (e: React.FormEvent) => { e.preventDefault(); void run(async () => {
    const r = await api<{ devCode?: string; retryAfter?: number }>('/auth/register', { body: { ...target, password: f.password, fullName: f.fullName.trim(), acceptTerms: f.accept } });
    setDevCode(r.devCode ?? null); codeWait.start(r.retryAfter); setStep('code'); }, formWait); };
  const verify = (e: React.FormEvent) => { e.preventDefault(); void run(async () => { await api('/auth/verify', { body: { ...target, code } }); router.replace('/espace/bienvenue'); }, codeWait); };
  const resend = () => run(async () => {
    const r = await api<{ devCode?: string; message: string; retryAfter?: number }>('/auth/resend-code', { body: target });
    setDevCode(r.devCode ?? null); codeWait.start(r.retryAfter); setInfo('Si ton adresse est correcte, un nouveau code vient d’être envoyé.');
  }, codeWait);

  return (
    <div className="auth-forms">
      {step === 'form' ? (
        <form className="panel auth-card" onSubmit={register}>
          <span className="auth-eyebrow">ÉTAPE 1 SUR 2 · VOTRE COMPTE</span><h1>Créez votre compte.</h1><p className="auth-intro">Lancez et gérez vos événements depuis un espace unique.</p>
          <div className="tabs"><button type="button" className={by === 'email' ? 'on' : ''} onClick={() => setBy('email')}>Email</button>
            <button type="button" className={by === 'phone' ? 'on' : ''} onClick={() => setBy('phone')}>Téléphone</button></div>
          <label className="field"><span>Nom complet</span><input className="input" required minLength={2} autoComplete="name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></label>
          <label className="field"><span>{by === 'email' ? 'Email' : 'Téléphone (Mobile Money de préférence)'}</span>
            <input className="input" required type={by === 'email' ? 'email' : 'tel'} autoComplete={by === 'email' ? 'email' : 'tel'} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} placeholder={by === 'email' ? 'vous@exemple.com' : '690000000'} /></label>
          <PasswordField value={f.password} onChange={(password) => setF({ ...f, password })} />
          <label className="check-line"><input type="checkbox" checked={f.accept} onChange={(e) => setF({ ...f, accept: e.target.checked })} /> <span>J&apos;accepte les <Link href="/legal/conditions" target="_blank">conditions d&apos;utilisation</Link> et la <Link href="/legal/confidentialite" target="_blank">politique de confidentialité</Link>.</span></label>
          {error && <p className="error" role="alert">{error}</p>}
          <CooldownNote remaining={formWait.remaining} label={formWait.label}>Trop de tentatives d’inscription depuis cet appareil. Tu pourras réessayer dans</CooldownNote>
          <button className="btn btn-primary block" type="submit" disabled={busy || !f.accept || !passwordValid(f.password) || formWait.active}>
            {busy ? 'Envoi…' : formWait.active ? `Réessayer dans ${formWait.label}` : 'Recevoir mon code'}</button>
          <p className="center small">Déjà inscrit ? <Link href="/connexion">Se connecter</Link></p>
        </form>
      ) : (
        <form className="panel auth-card" onSubmit={verify}>
          <span className="auth-eyebrow">ÉTAPE 2 SUR 2 · VÉRIFICATION</span><h1>Vérifiez votre identité.</h1><p className="auth-intro">Une dernière étape avant d’accéder à votre espace.</p>
          <p className="muted">Saisis le code à 6 chiffres envoyé à <strong>{f.contact}</strong>.</p>
          {devCode && <p className="devhint">Mode test : code {devCode}</p>}
          <input className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Code de vérification" />
          {error && <p className="error" role="alert">{error}</p>}
          {info && <p className="notice" role="status">{info}</p>}
          <button className="btn btn-primary block" type="submit" disabled={busy || code.length !== 6}>Valider</button>
          <CooldownNote remaining={codeWait.remaining} label={codeWait.label} />
          <button className="btn btn-link block" type="button" disabled={busy || codeWait.active} onClick={resend}>
            {codeWait.active ? `Renvoyer le code (${codeWait.label})` : 'Renvoyer le code'}</button>
          <button className="btn btn-link block" type="button" onClick={() => { setStep('form'); setCode(''); setError(null); }}>Modifier mes informations</button>
        </form>
      )}
    </div>
  );
}
