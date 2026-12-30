'use client';
import { Mail, Phone, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { useCooldown } from '../../lib/useCooldown';
import { CooldownNote } from '../ui/Forms';
import { IconTile, Panel, StatusPill } from '../ui/Kit';
import { ShieldCheck } from 'lucide-react';

type Contacts = { email: string | null; emailVerified: boolean; phone: string | null; phoneVerified: boolean };

/** Coordonnées du compte (connexion et confirmation des retraits) : chaque ajout est vérifié par code. */
export default function ContactChannels() {
  const [contacts, setContacts] = useState<Contacts | null>(null);
  const [channel, setChannel] = useState<'email' | 'sms'>('sms');
  const [target, setTarget] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const wait = useCooldown();
  const load = async () => { const r = await api<{ contacts: Contacts }>('/me/contacts'); setContacts(r.contacts); };
  useEffect(() => { void load().catch(() => setError('Impossible de charger les coordonnées.')); }, []);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return; setBusy(true); setError(''); setMessage('');
    try { await fn(); } catch (e) { if (!wait.fromError(e)) setError(e instanceof ApiError ? e.message : 'Une erreur est survenue.'); } finally { setBusy(false); }
  };
  const request = () => run(async () => {
    const r = await api<{ challenge: string; devCode?: string; message: string; retryAfter?: number }>('/me/contacts/challenge', { body: { channel, target, currentPassword: password } });
    setChallenge(r.challenge); setDevCode(r.devCode ?? ''); setMessage(r.message); wait.start(r.retryAfter);
  });
  const verify = () => run(async () => {
    await api('/me/contacts/verify', { body: { challenge, code } });
    setChallenge(''); setCode(''); setTarget(''); setPassword(''); setDevCode(''); setMessage('Coordonnée ajoutée et vérifiée.'); await load();
  });
  const pick = (c: 'email' | 'sms') => { setChannel(c); setChallenge(''); setCode(''); setError(''); };
  return (
    <Panel icon={ShieldCheck} tone="info" kicker="Sécurité du compte" title="Canaux de contact"
      description="Ils servent à la connexion en deux étapes et à la confirmation des retraits. Ajoute une deuxième coordonnée pour pouvoir choisir.">
      {!contacts ? <p className="muted">{error || 'Chargement des coordonnées…'}</p> : <>
        <div className="vk-contacts">
          <ContactRow icon={Mail} label="Email" value={contacts.email} verified={contacts.emailVerified} />
          <ContactRow icon={Phone} label="Téléphone" value={contacts.phone} verified={contacts.phoneVerified} />
        </div>
        <div className="vk-add-contact">
          <div className="vk-seg" role="tablist" aria-label="Type de coordonnée">
            <button type="button" role="tab" aria-selected={channel === 'email'} className={channel === 'email' ? 'is-on' : ''} onClick={() => pick('email')}><Mail size={15} aria-hidden="true" />{contacts.email ? 'Changer d’email' : 'Ajouter un email'}</button>
            <button type="button" role="tab" aria-selected={channel === 'sms'} className={channel === 'sms' ? 'is-on' : ''} onClick={() => pick('sms')}><Phone size={15} aria-hidden="true" />{contacts.phone ? 'Changer de téléphone' : 'Ajouter un téléphone'}</button>
          </div>
          {!challenge ? <>
            <label className="field"><span>{channel === 'email' ? 'Adresse email' : 'Numéro de téléphone'}</span><input className="input" type={channel === 'email' ? 'email' : 'tel'} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={channel === 'email' ? 'vous@exemple.com' : '+237 6XX XXX XXX'} /></label>
            <label className="field"><span>Mot de passe actuel</span><input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <p className="muted small">Il confirme que c’est bien toi : ces coordonnées reçoivent les codes de connexion et de retrait.</p>
            <CooldownNote remaining={wait.remaining} label={wait.label} />
            <button className="vt-btn vt-btn-dark vt-btn-sm" type="button" disabled={busy || !target.trim() || !password || wait.active} onClick={request}><Plus size={16} aria-hidden="true" />{wait.active ? `Nouveau code dans ${wait.label}` : 'Recevoir un code de vérification'}</button>
          </> : <>
            <p className="muted small">Code envoyé à {target}. Saisis-le pour valider cette coordonnée.</p>
            {devCode && <p className="devhint">Mode développement : code {devCode}</p>}
            <label className="field"><span>Code à 6 chiffres</span><input className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
            <div className="vk-dest-actions">
              <button className="vt-btn vt-btn-primary vt-btn-sm" type="button" disabled={busy || code.length !== 6} onClick={verify}>Valider</button>
              <button className="vt-btn vt-btn-outline vt-btn-sm" type="button" disabled={busy || wait.active} onClick={request}>{wait.active ? `Renvoyer (${wait.label})` : 'Renvoyer le code'}</button>
              <button className="btn btn-link" type="button" onClick={() => setChallenge('')}>Modifier</button>
            </div>
          </>}
          {message && <p className="notice" role="status">{message}</p>}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      </>}
    </Panel>
  );
}

function ContactRow({ icon, label, value, verified }: { icon: typeof Mail; label: string; value: string | null; verified: boolean }) {
  return (
    <div className="vk-contact">
      <IconTile icon={icon} tone={value && verified ? 'success' : 'neutral'} />
      <div><span className="vk-contact-label">{label}</span><strong>{value ?? 'Non renseigné'}</strong></div>
      {value ? (verified ? <StatusPill tone="success">Vérifié</StatusPill> : <StatusPill tone="warning">À vérifier</StatusPill>) : null}
    </div>
  );
}
