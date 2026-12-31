'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';
import { platformHref } from '../lib/legal';
import { CARD_MIN_XAF, distribute, formatXaf, inferCameroonPaymentMethod, uuid, validPhone } from '../lib/format';
import type { T } from '../lib/i18n';
import type { SheetSkin } from '../lib/site/thematiques';
import type { Candidate, ContestPublic, Lang, Pack, PayMethod } from '../lib/types';
import ShareBar from './ShareBar';
import Tally from './ui/Tally';
import VoteConfirmation, { confirmationVars, type VoteConfirmationData } from './VoteConfirmation';
import { OperatorMark } from './ui/Operator';

type Step = 'form' | 'pending' | 'done' | 'failed';
interface Quote { votes: number; subtotalXaf: number; feeXaf: number; totalXaf: number }
interface Order {
  reference: string;
  totalXaf: number;
  expiresAt: string;
  authorizationUrl?: string | null;
  instructions?: string;
}

/** Refonte (capture 19) : le formulaire de vote prend la couleur du concours (texte lisible garanti). */
export function sheetVars(accent?: string | null): React.CSSProperties {
  const v = confirmationVars(accent) as Record<string, string>;
  return { '--payment-red': v['--vc-ink'], '--payment-accent': v['--vc-accent'], '--payment-on': v['--vc-on-accent'] } as React.CSSProperties;
}

export default function VoteSheet({ contest, packs, selected, lang, tt, shareUrl, eventUrl, accent, skin, rankingHref, onClose }:
  { contest: ContestPublic; packs: Pack[]; selected: Candidate[]; lang: Lang; tt: T; shareUrl: string;
    /** Adresse absolue de l'événement (sert à construire le lien du profil du candidat soutenu). */
    eventUrl?: string;
    /** Couleur principale de l'événement (mini-site publié) ; à défaut celle de l'événement. */
    accent?: string | null;
    /** Habillage du thème du mini-site ; absent sur la page standard. */
    skin?: SheetSkin | null;
    /** Adresse du classement de l'événement (bouton « Voir le classement » de l'écran de confirmation). */
    rankingHref?: string; onClose: () => void }) {
  const { t, err } = tt;
  const accentColor = accent ?? (typeof contest.theme?.primaryColor === 'string' ? contest.theme.primaryColor : null);
  /** Refonte (capture 11) : un seul candidat soutenu → on partage son profil exact, sinon la page de l'événement. */
  const shareFor = (numbers: (number | null | undefined)[]) =>
    eventUrl && numbers.length === 1 && numbers[0] != null ? `${eventUrl}/c/${numbers[0]}` : shareUrl;
  const slug = contest.slug;
  const canFree = contest.voteType !== 'paid';
  const canPaid = contest.voteType !== 'free';
  const [mode, setMode] = useState<'free' | 'paid'>(canFree ? 'free' : 'paid');
  const [step, setStep] = useState<Step>('form');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [method, setMethod] = useState<PayMethod>('mtn_momo');
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(selected.map((c) => [c.id, 1])));
  const [quote, setQuote] = useState<Quote | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [receipt, setReceipt] = useState('');
  // Écran « Vote enregistré » : paiement confirmé par le prestataire ET votes comptés chez VOTALLY.
  const [confirmation, setConfirmation] = useState<VoteConfirmationData | null>(null);
  // Paiement confirmé, comptage des votes pas encore visible : on attend sans parler d'échec.
  const [counting, setCounting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const idem = useRef(uuid());

  const totalVotes = useMemo(() => selected.reduce((s, c) => s + (qty[c.id] ?? 1), 0), [selected, qty]);
  const pack = useMemo(() => packs.find((p) => p.votesCount === totalVotes), [packs, totalVotes]);
  const choices = useMemo(() => selected.map((c) => ({ candidateId: c.id, quantity: qty[c.id] ?? 1 })), [selected, qty]);
  // Le numéro identifie le votant (plafond de votes par numéro), y compris pour un paiement par carte.
  const needsPhone = true;
  const phoneOk = validPhone(phone);
  // E-mail facultatif : vérifié seulement s'il est saisi.
  const emailOk = email.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const cardAllowed = !quote || quote.totalXaf >= CARD_MIN_XAF;
  const freeTooMany = mode === 'free' && selected.length > contest.maxChoicesPerVote;
  const fail = (e: unknown) => setError(e instanceof ApiError ? err(e.code, e.message) : t('genericError'));

  // Fermeture au clavier + blocage du défilement derrière la feuille
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  // Une nouvelle saisie = une nouvelle clé d'idempotence (un rejeu réseau garde la même clé)
  useEffect(() => { idem.current = uuid(); }, [choices, method, mode, phone, email]);

  // Total repassé sous le minimum de la carte : retour au Mobile Money.
  useEffect(() => { if (method === 'card' && !cardAllowed) setMethod(inferCameroonPaymentMethod(phone) ?? 'mtn_momo'); }, [method, cardAllowed, phone]);

  // Devis (prix + frais) AVANT paiement
  useEffect(() => {
    if (mode !== 'paid' || step !== 'form') return;
    let alive = true; setQuote(null);
    const id = setTimeout(async () => {
      try {
        const q = await api<Quote>(`/public/contests/${slug}/quote`, { body: { method, packId: pack?.id, choices } });
        if (alive) { setQuote(q); setError(null); }
      } catch (e) { if (alive) fail(e); }
    }, 300);
    return () => { alive = false; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, step, method, pack?.id, choices, slug]);

  // Suivi du paiement : interrogation toutes les 3 s jusqu'à la confirmation ou l'expiration
  useEffect(() => {
    if (step !== 'pending' || !order) return;
    let ticks = 0;
    const id = setInterval(async () => {
      try {
        // Toutes les 15 s, vérification serveur à serveur auprès du prestataire (si un webhook s'est perdu).
        if (ticks++ % 5 === 4) await api(`/public/orders/${order.reference}/verify`, { method: 'POST' }).catch(() => undefined);
        const r = await api<{ order: { status: string }; confirmation?: VoteConfirmationData | null }>(`/public/orders/${order.reference}`);
        if (r.order.status === 'confirmed') {
          setReceipt(order.reference);
          if (r.confirmation?.counted) { setConfirmation(r.confirmation); setCounting(false); setStep('done'); }
          else setCounting(true);   // votes pas encore comptés : l'écran de confirmation attend
        }
        else if (['failed', 'expired', 'cancelled'].includes(r.order.status)) setStep('failed');
        else if (Date.now() > new Date(order.expiresAt).getTime() + 10_000) setStep('failed');
      } catch { /* réseau instable : on réessaie au prochain tour */ }
    }, 3000);
    return () => clearInterval(id);
  }, [step, order]);

  const guarded = async (fn: () => Promise<void>) => { setBusy(true); setError(null); try { await fn(); } catch (e) { fail(e); } finally { setBusy(false); } };

  const submitFree = () => guarded(async () => {
    const r = await api<{ reference: string }>(`/public/contests/${slug}/votes/free`,
      { body: { phone, choices: selected.map((c) => ({ candidateId: c.id, quantity: 1 })), locale: lang } });
    setReceipt(r.reference); setStep('done');
  });
  const submitPaid = () => guarded(async () => {
  const o = await api<Order & { status: string }>(`/public/contests/${slug}/orders`, {
    body: {
      method,
      phone: needsPhone ? phone : undefined,
      email: email.trim() || undefined,
      packId: pack?.id,
      choices,
      locale: lang,
    },
    headers: { 'Idempotency-Key': idem.current },
  });

  setOrder(o);
  setStep('pending');

  if (o.authorizationUrl) {
    window.location.assign(o.authorizationUrl);
  }
});
  const simulate = () => guarded(async () => { if (order) await api(`/dev/mock-pay/orders/${order.reference}`, { body: {} }); });

  const setQ = (id: string, n: number) => setQty((q) => ({ ...q, [id]: Math.min(100000, Math.max(1, Math.floor(n) || 1)) }));
  const applyPack = (p: Pack) => { const d = distribute(p.votesCount, selected.length); if (d.length) setQty(Object.fromEntries(selected.map((c, i) => [c.id, d[i]!]))); };

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sheet payment-sheet${skin ? ` sheet-kit sheet-${skin.kit}` : ''}`} role="dialog" aria-modal="true" aria-label={t('vote')} style={{ ...sheetVars(accentColor), ...skin?.style } as React.CSSProperties}>
        {!(step === 'done' && confirmation) && <div className="payment-sheet-head">
          <span className="payment-kicker">{contest.name} · {lang === 'fr' ? 'vote sécurisé' : 'secure voting'}</span>
          <h2>{t('vote')}</h2>
          <p>{lang === 'fr' ? 'Finalise ton vote en quelques étapes.' : 'Complete your vote in a few steps.'}</p>
        </div>}
        <button className="x" type="button" onClick={onClose} aria-label={t('close')}>×</button>

        {step === 'done' && confirmation && (
          <VoteConfirmation data={confirmation} lang={lang} reference={receipt} rankingHref={rankingHref ?? `/${encodeURIComponent(slug)}/classement`}
            accent={accentColor} shareUrl={shareFor(confirmation.items.map((i) => i.number))} t={t}
            shareText={t('shareText', { name: confirmation.items.map((c) => c.name).join(', '), contest: contest.name })} />
        )}

        {step === 'done' && !confirmation && (
          <div className="center">
            <div className="vt-tally-mark"><Tally percent={25} groups={1} height={48} draw /></div>
            <h2>{t('doneTitle')}</h2>
            <p className="muted">{t('doneBody', { ref: receipt })}</p>
            <p><strong>{t('shareTitle')}</strong></p>
            <ShareBar url={shareFor(selected.map((c) => c.number))} t={t} text={t('shareText', { name: selected.map((c) => c.name).join(', '), contest: contest.name })} />
            <button className="btn btn-primary block" type="button" onClick={onClose}>{t('close')}</button>
          </div>
        )}

        {step === 'failed' && (
          <div className="center">
            <div className="ko">!</div>
            <h2>{t('failedTitle')}</h2>
            <p className="muted">{t('failedBody')}</p>
            <button className="btn btn-primary block" type="button" onClick={() => { idem.current = uuid(); setStep('form'); setOrder(null); setError(null); }}>{t('retry')}</button>
          </div>
        )}

        {step === 'pending' && order && (
          <div className="center">
            <div className="spinner" aria-hidden />
            <h2>{counting ? (lang === 'fr' ? 'Paiement confirmé' : 'Payment confirmed') : t('pendingTitle')}</h2>
            <p className="muted">{counting
              ? (lang === 'fr' ? 'Nous comptabilisons tes votes. Cela ne prend que quelques secondes.' : 'We are counting your votes. This only takes a few seconds.')
              : t('pendingBody', { amount: formatXaf(order.totalXaf, lang) })}</p>
            {process.env.NEXT_PUBLIC_DEV_MOCK === '1' && (
              <button className="btn btn-outline block" type="button" disabled={busy} onClick={simulate}>{t('simulate')}</button>
            )}
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        )}

        {step === 'form' && (
          <div>
            <div className="payment-section-heading"><span className="payment-step">01</span><div><h3>{t('voteFor', { n: selected.length })}</h3><p>{lang === 'fr' ? 'Ta sélection' : 'Your selection'}</p></div></div>
            <p className="chips">{selected.map((c) => <span key={c.id} className="chip">#{c.number} {c.name}</span>)}</p>

            {canFree && canPaid && (
              <div className="tabs payment-tabs" role="tablist">
                <button role="tab" aria-selected={mode === 'free'} className={mode === 'free' ? 'on' : ''} onClick={() => { setMode('free'); setError(null); }} type="button">{t('free')}</button>
                <button role="tab" aria-selected={mode === 'paid'} className={mode === 'paid' ? 'on' : ''} onClick={() => { setMode('paid'); setError(null); }} type="button">{t('paid')}</button>
              </div>
            )}

            {mode === 'free' && <p className="muted small">{contest.freeVotesPerPeriod == null ? t('freeVoteUnlimited') : t('freeVoteInfo', { n: contest.freeVotesPerPeriod, h: contest.freeVotePeriodHours })}</p>}
            {freeTooMany && <p className="error">{t('freeLimit', { n: contest.maxChoicesPerVote })}</p>}

            {mode === 'paid' && (
              <>
                <div className="payment-price-note"><span>{lang === 'fr' ? 'Prix du vote' : 'Vote price'}</span><strong>{t('pricePerVote', { price: formatXaf(contest.votePriceXaf, lang) })}</strong></div>
                {packs.length > 0 && (
                  <div className="packs" aria-label={t('packs')}>
                    {packs.map((p) => (
                      <button key={p.id} type="button" disabled={p.votesCount < selected.length}
                        className={`pack${pack?.id === p.id ? ' on' : ''}`} onClick={() => applyPack(p)}>
                        <strong>{p.votesCount}</strong> {t('votesWord')}<br /><small>{formatXaf(p.priceXaf, lang)}</small>
                      </button>
                    ))}
                  </div>
                )}
                {selected.map((c) => (
                  <div className="qty" key={c.id}>
                    <span className="qty-name">#{c.number} {c.name}</span>
                    <div className="stepper">
                      <button type="button" aria-label="−" onClick={() => setQ(c.id, (qty[c.id] ?? 1) - 1)}>−</button>
                      <input inputMode="numeric" aria-label={t('yourVotes')} value={qty[c.id] ?? 1} onChange={(e) => setQ(c.id, Number(e.target.value.replace(/\D/g, '')))} />
                      <button type="button" aria-label="+" onClick={() => setQ(c.id, (qty[c.id] ?? 1) + 1)}>+</button>
                    </div>
                  </div>
                ))}
                <div className="payment-section-heading"><span className="payment-step">02</span><div><h3>{t('payWith')}</h3><p>{lang === 'fr' ? 'Choisis ton moyen de paiement' : 'Choose your payment method'}</p></div></div>
                <fieldset className="methods"><legend className="sr-only">{t('payWith')}</legend>
                  {(['mtn_momo', 'orange_money'] as PayMethod[]).map((m) => (
                    <label key={m} className={method === m ? 'on' : ''}>
                      <input type="radio" name="method" checked={method === m} onChange={() => setMethod(m)} />
                      <OperatorMark method={m} />
                      <span className="payment-method-copy"><strong>{m === 'mtn_momo' ? t('momo') : t('orange')}</strong><small>{lang === 'fr' ? 'Paiement mobile' : 'Mobile payment'}</small></span>
                      <span className="payment-radio-indicator" />
                    </label>
                  ))}
                  <label className={`${method === 'card' ? 'on' : ''}${cardAllowed ? '' : ' payment-card-disabled'}`} aria-disabled={!cardAllowed}>
                    <input type="radio" name="method" checked={method === 'card'} disabled={!cardAllowed} onChange={() => setMethod('card')} />
                    <OperatorMark method="card" />
                    <span className="payment-method-copy"><strong>{t('card')}</strong><small>{cardAllowed ? t('cardInfo') : t('cardMinimum', { amount: formatXaf(CARD_MIN_XAF, lang) })}</small></span>
                    <span className="payment-radio-indicator" />
                  </label>
                </fieldset>
              </>
            )}
            {mode === 'paid' && method === 'card' && (
              <p className="muted small payment-card-note">{lang === 'fr'
                ? 'Après « Payer », tu seras redirigé vers la page sécurisée Mercy Pay pour saisir ta carte. Aucune donnée de carte ne passe par VOTALLY.'
                : 'After “Pay”, you will be taken to the secure Mercy Pay page to enter your card. No card data goes through VOTALLY.'}</p>
            )}
            {mode === 'paid' && (
              <label className="field">
                <span>{lang === 'fr' ? 'Adresse e-mail (facultatif, pour recevoir le reçu)' : 'Email address (optional, for the receipt)'}</span>
                <input type="email" autoComplete="email" value={email} placeholder="exemple@email.com"
                  onChange={(e) => setEmail(e.target.value)} aria-invalid={!emailOk} />
                {!emailOk && <small className="error">{lang === 'fr' ? 'Adresse e-mail invalide (ou laisse le champ vide).' : 'Invalid email (or leave it empty).'}</small>}
              </label>
            )}

            {needsPhone && (
              <label className="field"><span>{t('phone')}</span>
                <div className="phone"><span className="prefix">+237</span>
                  <input type="tel" inputMode="tel" autoComplete="tel-national" value={phone} placeholder={t('phoneHelp')}
                    onChange={(e) => { const next = e.target.value.replace(/[^\d+\s]/g, ''); setPhone(next); const detected = inferCameroonPaymentMethod(next); if (detected && method !== 'card') setMethod(detected); }} aria-invalid={phone !== '' && !phoneOk} /></div>
                {phone !== '' && !phoneOk && <small className="error">{t('invalidPhone')}</small>}
                {method !== 'card' && inferCameroonPaymentMethod(phone) && <small className="muted">{lang === 'fr' ? `Réseau détecté : ${inferCameroonPaymentMethod(phone) === 'mtn_momo' ? 'MTN Mobile Money' : 'Orange Money'}. Tu peux modifier le choix si ton numéro a été porté.` : `Detected network: ${inferCameroonPaymentMethod(phone) === 'mtn_momo' ? 'MTN Mobile Money' : 'Orange Money'}. You can change it if your number was ported.`}</small>}
              </label>
            )}

            {mode === 'paid' && (
              <>
                <div className="payment-section-heading"><span className="payment-step">03</span><div><h3>{t('orderSummary')}</h3><p>{lang === 'fr' ? 'Vérifie le montant avant de payer' : 'Review the amount before paying'}</p></div></div>
                <dl className="totals payment-totals">
                  <div><dt>{t('subtotal')} ({totalVotes})</dt><dd>{quote ? formatXaf(quote.subtotalXaf, lang) : '…'}</dd></div>
                  <div><dt>{t('fees')}</dt><dd>{quote ? formatXaf(quote.feeXaf, lang) : '…'}</dd></div>
                  <div className="grand"><dt>{t('total')}</dt><dd>{quote ? formatXaf(quote.totalXaf, lang) : t('computing')}</dd></div>
                </dl>
              </>
            )}

            {error && <p className="error" role="alert">{error}</p>}

            {mode === 'free'
              ? <button className="btn btn-primary block" type="button" disabled={busy || !phoneOk || !phone || freeTooMany} onClick={submitFree}>{t('confirmVote')}</button>
              : <button className="btn btn-primary block" type="button" disabled={busy || !phoneOk || (needsPhone && !phone) || !emailOk || !quote} onClick={submitPaid}>
                  {quote ? t('pay', { amount: formatXaf(quote.totalXaf, lang) }) : t('computing')}</button>}
            {mode === 'paid' && (
              <p className="muted small payment-legal">{lang === 'fr' ? 'En payant, tu acceptes les ' : 'By paying, you accept the '}
                <a href={platformHref('/legal/conditions')} target="_blank" rel="noopener">{lang === 'fr' ? 'conditions d’utilisation' : 'terms of use'}</a>
                {lang === 'fr' ? ' et la ' : ' and the '}
                <a href={platformHref('/legal/confidentialite')} target="_blank" rel="noopener">{lang === 'fr' ? 'politique de confidentialité' : 'privacy policy'}</a>.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
