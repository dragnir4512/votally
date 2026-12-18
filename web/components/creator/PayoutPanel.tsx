'use client';
import { ArrowDownToLine, Hourglass, Lock, Mail, MessageSquareText, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/client';
import { dateTime, PAYOUT_STATUS, xaf, type Balance, type PayoutRow } from '../../lib/creator';
import { useCooldown } from '../../lib/useCooldown';
import { CooldownNote } from '../ui/Forms';
import { StatTile, StatusPill, type Tone } from '../ui/Kit';
import { OperatorMark, OPERATOR_LABEL } from '../ui/Operator';
import type { Destination } from './PayoutDestinations';

const STATUS_TONE: Record<string, Tone> = { requested: 'info', processing: 'info', succeeded: 'success', failed: 'danger', cancelled: 'neutral' };

/** Solde et retraits : choix du numéro vérifié, code de confirmation par email ou SMS, historique. */
export default function PayoutPanel({ destinations }: { destinations: Destination[] }) {
  const [bal, setBal] = useState<Balance | null>(null); const [rows, setRows] = useState<PayoutRow[]>([]);
  const [amount, setAmount] = useState(''); const [quote, setQuote] = useState<{ feeXaf: number; netXaf: number } | null>(null);
  const [step, setStep] = useState<'amount' | 'code'>('amount'); const [code, setCode] = useState(''); const [devCode, setDevCode] = useState<string | null>(null);
  const [challenge, setChallenge] = useState(''); const [channel, setChannel] = useState<'email' | 'sms'>('sms');
  const [available, setAvailable] = useState<{ email: boolean; sms: boolean }>({ email: false, sms: false });
  const verified = destinations.filter((d) => d.verified);
  const [destinationId, setDestinationId] = useState<string>('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null);
  const wait = useCooldown();
  const amountN = Number(amount.replace(/\s/g, '')) || 0;
  const destination = verified.find((d) => d.id === destinationId) ?? verified[0];

  const load = useCallback(async () => {
    const [b, p] = await Promise.all([api<{ balance: Balance }>('/me/balance'), api<{ payouts: PayoutRow[] }>('/payouts')]);
    setBal(b.balance); setRows(p.payouts);
  }, []);
  useEffect(() => {
    load().catch(() => undefined);
    api<{ contacts: { emailVerified: boolean; phoneVerified: boolean } }>('/me/contacts').then((r) => {
      setAvailable({ email: r.contacts.emailVerified, sms: r.contacts.phoneVerified });
      if (r.contacts.emailVerified) setChannel('email'); else if (r.contacts.phoneVerified) setChannel('sms');
    }).catch(() => undefined);
  }, [load]);
  useEffect(() => {
    if (!amountN || step !== 'amount') { setQuote(null); return; }
    let alive = true; const id = setTimeout(() => api<{ feeXaf: number; netXaf: number }>(`/payouts/quote?amountXaf=${amountN}`).then((q) => alive && setQuote(q)).catch(() => alive && setQuote(null)), 250);
    return () => { alive = false; clearTimeout(id); };
  }, [amountN, step]);

  const guard = async (fn: () => Promise<void>) => {
    if (busy) return; setBusy(true); setError(null);
    try { await fn(); } catch (e) { if (!wait.fromError(e)) setError(e instanceof ApiError ? e.message : 'Erreur'); } finally { setBusy(false); }
  };
  const ask = () => guard(async () => {
    const r = await api<{ devCode?: string; challenge: string; retryAfter?: number }>('/payouts/otp', { body: { amountXaf: amountN, channel, ...(destination ? { destinationId: destination.id } : {}) } });
    setDevCode(r.devCode ?? null); setChallenge(r.challenge); wait.start(r.retryAfter); setStep('code');
  });
  const confirm = () => guard(async () => {
    const r = await api<{ payout: { status: string; netXaf: number; failureReason?: string | null } }>('/payouts', { body: { amountXaf: amountN, code, challenge } });
    setDone(r.payout.status === 'failed' ? `Le retrait a été refusé${r.payout.failureReason ? ` : ${r.payout.failureReason}` : '.'} Aucun montant n'a été débité.` : r.payout.status === 'succeeded'
      ? `${xaf(r.payout.netXaf)} envoyés sur ton compte Mobile Money.` : 'Retrait en cours de traitement : il apparaîtra dans l’historique dès confirmation.');
    setStep('amount'); setAmount(''); setCode(''); await load();
  });

  if (!bal) return <p className="muted">Chargement du solde…</p>;
  const canAsk = amountN >= bal.minPayoutXaf && amountN <= bal.withdrawableXaf && !!destination;
  return (
    <>
      <div className="vk-stats">
        <StatTile icon={Wallet} tone="success" emphasis label="Retirable maintenant" value={xaf(bal.withdrawableXaf)} hint={`Dès ${xaf(bal.minPayoutXaf)}, à tout moment`} />
        <StatTile icon={Lock} tone="warning" label="Bloqué (fonds gelés)" value={xaf(bal.lockedXaf)} hint="Litige ou contrôle en cours" />
        <StatTile icon={Hourglass} tone="info" label="Retraits en cours" value={xaf(bal.inFlightXaf)} hint="En attente de l’opérateur" />
      </div>

      <div className="vk-withdraw">
        <h3><ArrowDownToLine size={18} aria-hidden="true" />Retirer mon argent</h3>
        {done && <p className="notice" role="status">{done}</p>}
        {verified.length === 0 && <p className="vk-callout vk-tone-warning">Vérifie au moins un numéro de retrait ci-dessus pour pouvoir retirer.</p>}
        {step === 'amount' ? (
          <>
            {verified.length > 0 && (
              <fieldset className="vk-dest-pick">
                <legend>Recevoir sur</legend>
                {verified.map((d) => (
                  <label key={d.id} className={destination?.id === d.id ? 'is-on' : ''}>
                    <input type="radio" name="payout-destination" checked={destination?.id === d.id} onChange={() => setDestinationId(d.id)} />
                    <OperatorMark method={d.method} size="sm" />
                    <span><strong>{d.phoneMasked}</strong><small>{OPERATOR_LABEL[d.method]} · {d.slot === 'primary' ? 'principal' : 'secondaire'}</small></span>
                  </label>
                ))}
              </fieldset>
            )}
            <label className="field"><span>Montant à retirer (FCFA)</span><input className="input vk-amount" inputMode="numeric" value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^\d\s]/g, '')); setDone(null); }} placeholder={String(bal.minPayoutXaf)} /></label>
            {quote && amountN > 0 && <dl className="vk-quote"><div><dt>Frais de retrait</dt><dd>{xaf(quote.feeXaf)}</dd></div><div className="is-total"><dt>Tu reçois</dt><dd>{xaf(quote.netXaf)}</dd></div></dl>}
            {amountN > 0 && amountN < bal.minPayoutXaf && <p className="error small">Le minimum est de {xaf(bal.minPayoutXaf)}.</p>}
            {amountN > bal.withdrawableXaf && <p className="error small">Montant supérieur à ton solde retirable.</p>}
            <div className="vk-channel" role="radiogroup" aria-label="Recevoir le code de confirmation par">
              <span>Code de confirmation par</span>
              <button type="button" role="radio" aria-checked={channel === 'email'} className={channel === 'email' ? 'is-on' : ''} disabled={!available.email} onClick={() => setChannel('email')}><Mail size={16} aria-hidden="true" />Email {available.email ? '' : '(à vérifier)'}</button>
              <button type="button" role="radio" aria-checked={channel === 'sms'} className={channel === 'sms' ? 'is-on' : ''} disabled={!available.sms} onClick={() => setChannel('sms')}><MessageSquareText size={16} aria-hidden="true" />SMS {available.sms ? '' : '(à vérifier)'}</button>
            </div>
            {!available.email && !available.sms && <p className="error small">Ajoute et vérifie un email ou un téléphone dans « Canaux de contact » avant de demander un retrait.</p>}
            <CooldownNote remaining={wait.remaining} label={wait.label} />
            <button className="vt-btn vt-btn-primary" type="button" disabled={busy || !canAsk || !available[channel] || wait.active} onClick={ask}>
              {busy ? 'Envoi…' : wait.active ? `Nouveau code dans ${wait.label}` : `Recevoir le code par ${channel === 'email' ? 'email' : 'SMS'}`}</button>
          </>
        ) : (
          <>
            <p className="muted">Code envoyé par {channel === 'email' ? 'email' : 'SMS'}. Il confirme le retrait de <strong>{xaf(amountN)}</strong> vers <strong>{destination?.phoneMasked}</strong> ({destination && OPERATOR_LABEL[destination.method]}).</p>
            {devCode && <p className="devhint">Mode test : code {devCode}</p>}
            <input className="input code" inputMode="numeric" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Code de confirmation" />
            <CooldownNote remaining={wait.remaining} label={wait.label} />
            <div className="actions"><button className="vt-btn vt-btn-primary" type="button" disabled={busy || code.length !== 6} onClick={confirm}>Confirmer le retrait de {xaf(amountN)}</button>
              <button className="btn btn-link" type="button" onClick={() => { setStep('amount'); setCode(''); setError(null); }}>Annuler</button></div>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>

      <h3 className="vk-subtitle">Historique des retraits</h3>
      {rows.length === 0 ? <p className="vk-empty-line">Aucun retrait pour l’instant.</p> : (
        <div className="tablewrap"><table className="table"><thead><tr><th>Date</th><th>Numéro</th><th>Montant</th><th>Frais</th><th>Reçu</th><th>Statut</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{dateTime(r.requestedAt)}</td><td>{r.destinationPhoneMasked}</td><td>{xaf(r.amountXaf)}</td><td>{xaf(r.feeXaf)}</td><td>{xaf(r.netXaf)}</td>
            <td><StatusPill tone={STATUS_TONE[r.status] ?? 'neutral'}>{PAYOUT_STATUS[r.status]}</StatusPill>{r.failureReason && <div className="muted small">{r.failureReason}</div>}</td></tr>)}</tbody></table></div>
      )}
    </>
  );
}
