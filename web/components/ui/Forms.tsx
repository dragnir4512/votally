'use client';
import { Check, Clock, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { PASSWORD_HINT, passwordChecks } from '../../lib/password';

/** Champ mot de passe commun (inscription, réinitialisation) : affichage optionnel et règles cochées pendant la saisie. */
export function PasswordField({ label = 'Mot de passe', value, onChange, autoComplete = 'new-password', showRules = true }: {
  label?: string; value: string; onChange: (v: string) => void; autoComplete?: string; showRules?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="field vt-password">
      <label htmlFor="vt-password-input"><span>{label}</span></label>
      <div className="vt-password-box">
        <input id="vt-password-input" className="input" required type={visible ? 'text' : 'password'} autoComplete={autoComplete} value={value}
          onChange={(e) => onChange(e.target.value)} aria-describedby="vt-password-rules" />
        <button type="button" className="vt-password-toggle" onClick={() => setVisible((v) => !v)} aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {showRules && (
        <ul className="vt-password-rules" id="vt-password-rules" aria-label={PASSWORD_HINT}>
          {passwordChecks(value).map((c) => <li key={c.label} className={c.ok ? 'is-ok' : ''}><Check size={14} aria-hidden="true" />{c.label}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Message de délai avant un nouveau code : le bouton correspondant est désactivé pendant ce temps. */
export function CooldownNote({ remaining, label, children }: { remaining: number; label: string; children?: React.ReactNode }) {
  if (remaining <= 0) return null;
  return (
    <p className="vt-cooldown" role="status" aria-live="polite">
      <Clock size={16} aria-hidden="true" />
      <span>{children ?? 'Tu pourras demander un nouveau code dans'} <strong>{label}</strong>.</span>
    </p>
  );
}
