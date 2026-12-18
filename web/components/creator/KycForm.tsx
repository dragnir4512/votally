'use client';
import { useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { uploadFile } from '../../lib/upload';
import { Building2, Check, FileUp, User } from 'lucide-react';
import { OperatorMark, OPERATOR_LABEL } from '../ui/Operator';

/** Zone de dépôt d'un fichier : remplace le bouton natif « Choose File » (non traduit, peu lisible). */
function FileDrop({ label, file, onFile, required }: { label: string; file: File | null; onFile: (f: File | null) => void; required?: boolean }) {
  return (
    <label className={`vk-drop${file ? ' has-file' : ''}`}>
      <span className="vk-drop-label">{label}{required && ' *'}</span>
      <span className="vk-drop-box">
        {file ? <Check size={20} aria-hidden="true" /> : <FileUp size={20} aria-hidden="true" />}
        <span><strong>{file ? file.name : 'Choisir un fichier'}</strong><small>{file ? `${Math.max(1, Math.round(file.size / 1024))} Ko · cliquer pour remplacer` : 'Photo nette ou PDF'}</small></span>
      </span>
      <input className="sr-only" type="file" accept="image/*,application/pdf" required={required} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
    </label>
  );
}

export default function KycForm({ onSubmitted }: { onSubmitted: () => void }) {
  const [type, setType] = useState<'individual' | 'organization'>('individual');
  const [f, setF] = useState({ legalName: '', idDocumentType: 'cni', niu: '', payoutMethod: 'mtn_momo', payoutPhone: '', payoutAccountName: '' });
  const [idFile, setIdFile] = useState<File | null>(null); const [orgFile, setOrgFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const id = await uploadFile<{ key: string }>('/me/kyc/documents?kind=id', idFile!, 'document');
      const org = type === 'organization' && orgFile ? await uploadFile<{ key: string }>('/me/kyc/documents?kind=org', orgFile, 'document') : null;
      await api('/me/kyc', { body: { type, legalName: f.legalName, idDocumentType: f.idDocumentType, idDocumentKey: id.key,
        organizationDocKeys: org ? { 'Récépissé ou RCCM': org.key } : {}, niu: f.niu.trim() || null,
        payoutMethod: f.payoutMethod, payoutPhone: f.payoutPhone, payoutAccountName: f.payoutAccountName || f.legalName } });
      onSubmitted();
    } catch (err) { setError(err instanceof ApiError ? (err.details ?? err.message) : 'Erreur'); } finally { setBusy(false); }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <h3>Vérifier mon identité</h3>
      <p className="muted small">Obligatoire une seule fois, avant le premier retrait. Tes pièces sont stockées de façon privée et ne sont consultées que par l&apos;équipe VOTALLY pour cette vérification. Réponse sous 48 h ouvrées.</p>
      <div className="role-cards" role="radiogroup" aria-label="Je suis">
        {([['individual', User, 'Personne', 'J’organise en mon nom : pièce d’identité seulement.'], ['organization', Building2, 'Organisation', 'Association, entreprise ou comité : pièce du représentant et récépissé ou RCCM.']] as const).map(([v, I, t, d]) => (
          <label key={v} className={`role-card${type === v ? ' is-on' : ''}`}>
            <input type="radio" name="t" className="sr-only" checked={type === v} onChange={() => setType(v)} />
            <span className="role-card-icon"><I size={18} aria-hidden="true" /></span>
            <span><strong>{t}</strong><small>{d}</small></span>
            {type === v && <Check className="role-card-check" size={16} aria-hidden="true" />}
          </label>))}
      </div>
      <label className="field"><span>{type === 'individual' ? 'Nom et prénom (comme sur la pièce)' : 'Nom du représentant (comme sur la pièce)'}</span><input className="input" required minLength={3} value={f.legalName} onChange={(e) => set('legalName', e.target.value)} /></label>
      <div className="two">
        <label className="field"><span>Pièce</span><select className="input" value={f.idDocumentType} onChange={(e) => set('idDocumentType', e.target.value)}><option value="cni">Carte nationale d&apos;identité</option><option value="passport">Passeport</option></select></label>
        <FileDrop label="Photo ou scan de la pièce" file={idFile} onFile={setIdFile} required />
      </div>
      {type === 'organization' && (
        <div className="two">
          <FileDrop label="Récépissé de déclaration ou RCCM" file={orgFile} onFile={setOrgFile} required />
          <label className="field"><span>NIU</span><input className="input" value={f.niu} onChange={(e) => set('niu', e.target.value)} /></label>
        </div>
      )}
      <fieldset className="group"><legend>Numéro principal de retrait (Mobile Money)</legend>
        <div className="vk-op-choice" role="radiogroup" aria-label="Opérateur">
          {(['mtn_momo', 'orange_money'] as const).map((m) => (
            <label key={m} className={f.payoutMethod === m ? 'is-on' : ''}>
              <input type="radio" name="kyc-op" checked={f.payoutMethod === m} onChange={() => set('payoutMethod', m)} />
              <OperatorMark method={m} size="sm" /><span>{OPERATOR_LABEL[m]}</span>
            </label>))}
        </div>
        <div className="two">
          <label className="field"><span>Numéro</span><input className="input" type="tel" required value={f.payoutPhone} onChange={(e) => set('payoutPhone', e.target.value)} placeholder="677000000" /></label>
        </div>
        <label className="field"><span>Nom du titulaire du compte</span><input className="input" value={f.payoutAccountName} onChange={(e) => set('payoutAccountName', e.target.value)} placeholder={f.legalName || 'Doit correspondre à ta pièce'} />
          <small className="muted">Le compte doit être à ton nom : sinon la demande sera refusée. Après l’envoi, tu vérifieras ce numéro avec un code reçu par SMS ; tu pourras aussi ajouter un numéro secondaire.</small></label>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary" type="submit" disabled={busy || !idFile || (type === 'organization' && !orgFile)}>{busy ? 'Envoi…' : 'Envoyer mon dossier'}</button>
    </form>
  );
}
