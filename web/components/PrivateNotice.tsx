'use client';
import { Lock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { api, ApiError } from '../lib/client';
import { PasswordField } from './ui/Forms';

/** Événement privé : l'invité saisit le mot de passe donné par l'organisateur, puis la page demandée s'affiche. */
export default function PrivateNotice({ slug }: { slug: string }) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opening, startOpening] = useTransition();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !password.trim()) return;
    setBusy(true); setError('');
    try {
      await api(`/public/contests/${encodeURIComponent(slug)}/access`, { body: { password: password.trim() } });
      startOpening(() => router.refresh());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Une erreur est survenue.');
    } finally { setBusy(false); }
  };
  const waiting = busy || opening;
  return (
    <main className="empty private-gate">
      <Lock size={32} aria-hidden="true" />
      <h1>Événement privé</h1>
      <p className="muted">Saisis le mot de passe donné par l’organisateur. <span lang="en">This event is private: enter the password from the organizer.</span></p>
      <form onSubmit={submit}>
        <PasswordField value={password} onChange={setPassword} autoComplete="off" showRules={false} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary block" type="submit" disabled={waiting || !password.trim()}>{waiting ? 'Ouverture…' : 'Entrer'}</button>
      </form>
    </main>
  );
}
