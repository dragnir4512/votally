'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { platformHref } from '../lib/legal';
import { createPortal } from 'react-dom';
import { OperatorMark } from './ui/Operator';
import { confirmationVars } from './VoteConfirmation';
import { api, ApiError } from '../lib/client';
import type { SheetSkin } from '../lib/site/thematiques';
import { CARD_MIN_XAF, formatXaf, inferCameroonPaymentMethod, ticketPrice, validPhone, uuid } from '../lib/format';

export type TicketType = {
  id: string;
  name: string;
  description: string | null;
  priceXaf: number;
  remaining: number | null;
  accessConditions?: string | null;
  visibility?: 'public' | 'code';
  minPerOrder?: number;
  maxPerOrder?: number | null;
  maxPerBuyer?: number | null;
  salesStartAt?: string | null;
  salesState?: 'on_sale' | 'upcoming' | 'sold_out';
};
type TicketLine = { ticketTypeId: string; quantity: number };
type Quote = { subtotalXaf: number; feeXaf: number; totalXaf: number };
type Ticket = { ticketCode: string; ticketType: string; qrPayload: string; status: string };
type Order = { reference: string; status: string; authorizationUrl?: string | null; totalXaf: number; needsRefund?: boolean };

function ticketVars(accent?: string | null): React.CSSProperties | undefined {
  if (!accent) return undefined;
  const v = confirmationVars(accent) as Record<string, string>;
  return { '--primary': v['--vc-ink'], '--ts-ink': v['--vc-ink'], '--ts-accent': v['--vc-accent'] } as React.CSSProperties;
}

export default function TicketSheet({ slug, lang = 'fr', buttonClassName = 'experience-secondary-action ticket-open-button', label, preselectTypeId, disabled = false, preloaded, accent, skin }:
  { slug: string; lang?: 'fr' | 'en'; buttonClassName?: string; label?: string;
    /** Refonte (capture 17) : couleur de l'événement (la fenêtre s'ouvre hors de la page, elle n'hérite pas de ses couleurs). */
    accent?: string | null;
    /** Habillage du thème du mini-site ; absent sur la page standard. */
    skin?: SheetSkin | null;
    /** Offre choisie depuis la page (billetterie seule) : ajoutée au panier à l'ouverture, au minimum de commande. */
    preselectTypeId?: string; disabled?: boolean;
    /** Offres déjà chargées par la page (billetterie seule) : évite un second appel tant qu'aucun code n'est saisi. */
    preloaded?: TicketType[] }) {
  const [types, setTypes] = useState<TicketType[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [buyerName, setBuyerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [method, setMethod] = useState<'mtn_momo' | 'orange_money' | 'card'>('mtn_momo');
  const [order, setOrder] = useState<Order | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [codeMessage, setCodeMessage] = useState('');
  const quoteSequence = useRef(0);
  const idem = useRef(uuid());

  const items = useMemo<TicketLine[]>(
    () => types.filter((t) => (quantities[t.id] ?? 0) > 0)
      .map((t) => ({ ticketTypeId: t.id, quantity: quantities[t.id]! })),
    [types, quantities],
  );
  const isFree = quote ? quote.totalXaf === 0 : types.length > 0 && types.every((t) => t.priceXaf === 0);   // commande gratuite (042) : ni moyen de paiement, ni page de paiement
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const cardAllowed = !quote || quote.totalXaf >= CARD_MIN_XAF;
  // E-mail facultatif, y compris pour la carte : vérifié seulement s'il est saisi.
  const emailOk = email.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  // Total repassé sous le minimum de la carte : retour au Mobile Money.
  useEffect(() => { if (method === 'card' && !cardAllowed) setMethod(inferCameroonPaymentMethod(phone) ?? 'mtn_momo'); }, [method, cardAllowed, phone]);

  // Lien partagé par l'organisateur pour une offre réservée : …/evenement?code=VIP2026
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('code')?.trim().toUpperCase();
    if (fromUrl && /^[A-Z0-9-]{4,40}$/.test(fromUrl)) { setCodeInput(fromUrl); setAccessCode(fromUrl); }
  }, []);

  useEffect(() => {
    if (preloaded && !accessCode) { setTypes(preloaded); setLoaded(true); return; }
    let active = true;
    const query = accessCode ? `?code=${encodeURIComponent(accessCode)}` : '';
    api<{ ticketTypes: TicketType[]; codeAccepted: boolean | null }>(`/public/contests/${encodeURIComponent(slug)}/ticket-types${query}`)
      .then((result) => {
        if (!active) return;
        setTypes(result.ticketTypes);
        setLoaded(true);
        if (accessCode) setCodeMessage(result.codeAccepted ? 'Code accepté : les offres réservées sont affichées.' : 'Code inconnu pour cet événement.');
      })
      .catch((e) => {
        if (!active) return;
        if (accessCode && e instanceof ApiError && e.status === 429) setCodeMessage(e.message);
        setLoaded(true);
      });
    return () => { active = false; };
  }, [slug, accessCode, preloaded]);

  useEffect(() => {
    if (!open || items.length === 0) {
      setQuote(null);
      return;
    }
    const sequence = ++quoteSequence.current;
    setQuoteBusy(true);
    api<Quote>(`/public/contests/${encodeURIComponent(slug)}/ticket-quote`, { body: { items, ...(accessCode ? { accessCode } : {}) } })
      .then((result) => { if (sequence === quoteSequence.current) setQuote(result); })
      .catch((e) => {
        if (sequence === quoteSequence.current) {
          setQuote(null);
          setError(e instanceof ApiError ? e.message : 'Impossible de calculer le montant.');
        }
      })
      .finally(() => { if (sequence === quoteSequence.current) setQuoteBusy(false); });
    return () => { quoteSequence.current += 1; };
  }, [open, slug, items, accessCode]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, busy]);

  useEffect(() => {
    if (!order || !open || order.status === 'confirmed' || ['failed', 'cancelled', 'expired'].includes(order.status)) return;
    let active = true;
    let ticks = 0;
    const poll = async () => {
      try {
        // Toutes les 15 s, vérification serveur à serveur auprès du prestataire (si un webhook s'est perdu).
        if (ticks++ % 5 === 4) await api(`/public/ticket-orders/${encodeURIComponent(order.reference)}/verify`, { method: 'POST' }).catch(() => undefined);
        const result = await api<{ order: Order; tickets: Ticket[] }>(
          `/public/ticket-orders/${encodeURIComponent(order.reference)}`,
        );
        if (!active) return;
        setOrder(result.order);
        setTickets(result.tickets ?? []);
      } catch { /* Le prochain cycle réessaie sans perdre la commande. */ }
    };
    const timer = window.setInterval(poll, 3000);
    poll();
    return () => { active = false; window.clearInterval(timer); };
  }, [order?.reference, order?.status, open]);

  const changeQuantity = (id: string, next: number) => {
    const type = types.find((item) => item.id === id);
    if (!type || (type.salesState && type.salesState !== 'on_sale')) return;
    const stock = type.remaining === null || type.remaining === undefined ? 100 : Math.max(0, type.remaining);
    const max = Math.min(stock, type.maxPerOrder ?? 100, type.maxPerBuyer ?? 100);
    const min = type.minPerOrder ?? 1;
    const current = quantities[id] ?? 0;
    let value = Math.max(0, Math.floor(next) || 0);
    // Minimum par commande : on passe directement de 0 au minimum (et du minimum à 0).
    if (value > 0 && value < min) value = next > current ? min : 0;
    setQuantities((all) => ({ ...all, [id]: Math.min(max, value) }));
    setError('');
  };

  const submit = async () => {
    if (!buyerName.trim() || !validPhone(phone) || !quote || items.length === 0 || busy || !emailOk) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<Order>(`/public/contests/${encodeURIComponent(slug)}/ticket-orders`, {
        body: {
          buyerName: buyerName.trim(),
          phone,
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(isFree ? {} : { method }),
          items,
          ...(accessCode ? { accessCode } : {}),
        },
        headers: { 'Idempotency-Key': idem.current },
      });
      setOrder(result);
      // Commande gratuite : confirmée tout de suite, on affiche les billets sans attendre de paiement.
      if (result.status === 'confirmed') {
        const done = await api<{ tickets: Ticket[] }>(`/public/ticket-orders/${encodeURIComponent(result.reference)}`).catch(() => null);
        if (done) setTickets(done.tickets ?? []);
      }
      if (result.authorizationUrl) window.location.assign(result.authorizationUrl);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'La commande n’a pas pu être créée.');
      idem.current = uuid();
    } finally {
      setBusy(false);
    }
  };

  if (!loaded || types.length === 0) return null;

  const isFrench = lang === 'fr';
  const confirmed = order?.status === 'confirmed';
  const failed = ['failed', 'cancelled', 'expired'].includes(order?.status ?? '');

  return (
    <>
      <button type="button" className={buttonClassName} disabled={disabled} onClick={() => {
        const pre = preselectTypeId ? types.find((t) => t.id === preselectTypeId && (t.salesState ?? 'on_sale') === 'on_sale') : undefined;
        if (pre && !order) setQuantities((cur) => (cur[pre.id] ? cur : { ...cur, [pre.id]: pre.minPerOrder ?? 1 }));
        setOpen(true);
      }}>
        {label ?? (isFrench ? 'Acheter un billet' : 'Buy a ticket')} <span aria-hidden>↗</span>
      </button>

      {/* Portail vers <body> : un ancêtre animé (transform) ne doit pas piéger la fenêtre en position fixe. */}
      {open && createPortal(
        <div className="ticket-sheet-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !busy) setOpen(false);
        }}>
          <section className={`ticket-sheet${skin ? ` sheet-kit sheet-${skin.kit}` : ''}`} role="dialog" aria-modal="true" aria-labelledby="ticket-sheet-title" style={{ ...ticketVars(accent), ...skin?.style } as React.CSSProperties}>
            <header className="ticket-sheet-head">
              <div><span className="ticket-sheet-kicker">Billetterie VOTALLY</span><h2 id="ticket-sheet-title">{confirmed ? (isFrench ? 'Tes billets' : 'Your tickets') : (isFrench ? 'Réserver des billets' : 'Book tickets')}</h2></div>
              <button type="button" className="ticket-sheet-close" onClick={() => setOpen(false)} aria-label={isFrench ? 'Fermer' : 'Close'} disabled={busy}>×</button>
            </header>

            {confirmed ? (
              <div className="ticket-sheet-success">
                <div className="ticket-success-mark">✓</div>
                <h3>{order!.totalXaf === 0 ? (isFrench ? 'Réservation confirmée' : 'Booking confirmed') : (isFrench ? 'Paiement confirmé' : 'Payment confirmed')}</h3>
                <p>{isFrench ? 'Tes billets sont prêts. Affiche-les sur ton téléphone ou télécharge le PDF pour présenter les QR codes à l’entrée.' : 'Your tickets are ready. Show them on your phone or download the PDF to present the QR codes at the entrance.'}</p>
                <a className="btn btn-primary block" href={`/paiement/billets/${encodeURIComponent(order!.reference)}`}>
                  {isFrench ? 'Afficher mes billets (QR codes)' : 'Show my tickets (QR codes)'}
                </a>
                <a className="btn btn-outline block" href={`/api/public/ticket-orders/${encodeURIComponent(order!.reference)}/pdf`}>
                  {isFrench ? 'Télécharger les billets (PDF)' : 'Download tickets (PDF)'}
                </a>
                <p className="ticket-sheet-footnote">{isFrench ? `Conserve la référence ${order!.reference} : elle permet de retrouver tes billets.` : `Keep reference ${order!.reference} to find your tickets again.`}</p>
                <div className="ticket-sheet-codes">
                  {tickets.map((ticket) => <div key={ticket.ticketCode}><span>{ticket.ticketType}</span><strong>{ticket.ticketCode}</strong></div>)}
                </div>
              </div>
            ) : order && !failed ? (
              <div className="ticket-sheet-pending">
                <div className="ticket-pending-spinner" />
                <h3>{isFrench ? 'Paiement en cours de vérification' : 'Payment being verified'}</h3>
                <p>{isFrench ? 'Garde cette page ouverte. Nous vérifions la transaction auprès du prestataire.' : 'Keep this page open. We are checking the payment with the provider.'}</p>
                <strong>{order.reference}</strong>
                {process.env.NEXT_PUBLIC_DEV_MOCK === '1' && (
                  <button type="button" className="btn btn-outline block" onClick={async () => {
                    try {
                      await api(`/dev/mock-pay/ticket-orders/${order.reference}`, { body: {} });
                    } catch (e) { setError(e instanceof Error ? e.message : 'Simulation impossible'); }
                  }}>{isFrench ? 'Simuler le paiement (développement)' : 'Simulate payment (development)'}</button>
                )}
              </div>
            ) : order && failed ? (
              <div className="ticket-sheet-pending">
                <div className="ticket-success-mark" style={{ background: '#fff1f0', color: '#b42318' }}>!</div>
                <h3>{order.needsRefund ? (isFrench ? 'Remboursement à traiter' : 'Refund to process') : (isFrench ? 'Paiement non abouti' : 'Payment not completed')}</h3>
                <p>{order.needsRefund
                  ? (isFrench ? 'Le paiement est arrivé après la libération du stock. Aucun billet n’a été émis ; le montant est inscrit au remboursement.' : 'Payment arrived after stock was released. No ticket was issued; the amount is marked for refund.')
                  : (isFrench ? 'Aucun billet n’a été émis. Tu peux reprendre une nouvelle commande.' : 'No ticket was issued. You can start a new order.')}</p>
                <button type="button" className="btn btn-primary block" onClick={() => {
                  setOrder(null);
                  setTickets([]);
                  setError('');
                  idem.current = uuid();
                }}>{isFrench ? 'Recommencer' : 'Try again'}</button>
              </div>
            ) : (
              <>
                <div className="ticket-sheet-list">
                  <p className="ticket-sheet-intro">{isFrench ? 'Choisis les billets et les quantités souhaitées.' : 'Choose your ticket types and quantities.'}</p>
                  {types.map((type) => (
                    <article className={`ticket-type-row ${type.salesState && type.salesState !== 'on_sale' ? 'is-unavailable' : ''}`} key={type.id}>
                      <div className="ticket-type-copy"><strong>{type.name}{type.visibility === 'code' && <em className="ticket-type-reserved">{isFrench ? ' · accès réservé' : ' · restricted'}</em>}</strong>{type.description && <p>{type.description}</p>}<span>{ticketPrice(type.priceXaf, lang)}{type.priceXaf > 0 && (isFrench ? ' / billet' : ' / ticket')}</span>
                        {type.accessConditions && <p className="ticket-type-conditions">{type.accessConditions}</p>}
                        {type.salesState === 'upcoming' && type.salesStartAt && <small>{isFrench ? 'En vente à partir du ' : 'On sale from '}{new Date(type.salesStartAt).toLocaleString(isFrench ? 'fr-FR' : 'en-GB', { timeZone: 'Africa/Douala', dateStyle: 'medium', timeStyle: 'short' })}</small>}
                        {type.salesState === 'sold_out' && <small>{isFrench ? 'Complet' : 'Sold out'}</small>}
                        {type.salesState !== 'sold_out' && type.remaining !== null && <small>{type.remaining} {isFrench ? 'place(s) restante(s)' : 'remaining'}</small>}
                        {(type.minPerOrder ?? 1) > 1 && <small>{isFrench ? `Minimum ${type.minPerOrder} par commande` : `Minimum ${type.minPerOrder} per order`}</small>}
                        {type.maxPerOrder && <small>{isFrench ? `Maximum ${type.maxPerOrder} par commande` : `Maximum ${type.maxPerOrder} per order`}</small>}
                        {type.maxPerBuyer && <small>{isFrench ? `Maximum ${type.maxPerBuyer} par acheteur` : `Maximum ${type.maxPerBuyer} per buyer`}</small>}
                      </div>
                      <div className="ticket-quantity" hidden={!!type.salesState && type.salesState !== 'on_sale'}>
                        <button type="button" onClick={() => changeQuantity(type.id, (quantities[type.id] ?? 0) - 1)} aria-label="−">−</button>
                        <span>{quantities[type.id] ?? 0}</span>
                        <button type="button" onClick={() => changeQuantity(type.id, (quantities[type.id] ?? 0) + 1)} aria-label="+">+</button>
                      </div>
                    </article>
                  ))}
                  <div className="ticket-access-code">
                    <label>{isFrench ? 'Code d’accès (offres réservées)' : 'Access code (restricted offers)'}
                      <div className="ticket-checkin-row"><input value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase())} maxLength={40} placeholder="CODE" autoComplete="off" />
                        <button type="button" className="btn btn-ghost sm" disabled={codeInput.trim().length < 4} onClick={() => { setQuantities({}); setAccessCode(codeInput.trim()); }}>{isFrench ? 'Appliquer' : 'Apply'}</button></div>
                    </label>
                    {codeMessage && <small role="status">{codeMessage}</small>}
                  </div>
                </div>

                <div className="ticket-sheet-form">
                  <label>{isFrench ? 'Nom du titulaire' : 'Ticket holder name'}<input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} maxLength={120} placeholder={isFrench ? 'Nom complet' : 'Full name'} /></label>
                  <label>{method === 'card' || isFree ? (isFrench ? 'Téléphone' : 'Phone') : (isFrench ? 'Téléphone Mobile Money' : 'Mobile Money phone')}<div className="ticket-phone-field"><span>+237</span><input type="tel" inputMode="tel" value={phone} onChange={(e) => { const next = e.target.value.replace(/[^\d+\s]/g, ''); setPhone(next); const detected = inferCameroonPaymentMethod(next); if (detected && method !== 'card') setMethod(detected); }} placeholder="6XX XXX XXX" /></div>{!isFree && method !== 'card' && inferCameroonPaymentMethod(phone) && <small>{isFrench ? `Réseau détecté : ${inferCameroonPaymentMethod(phone) === 'mtn_momo' ? 'MTN Mobile Money' : 'Orange Money'}. Modifiable si le numéro a été porté.` : `Detected network: ${inferCameroonPaymentMethod(phone) === 'mtn_momo' ? 'MTN Mobile Money' : 'Orange Money'}. You can change it if the number was ported.`}</small>}</label>
                  <label>{isFrench ? 'E-mail (facultatif)' : 'Email (optional)'}<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nom@exemple.com" /></label>
                  {!isFree && <fieldset className="ticket-methods"><legend>{isFrench ? 'Moyen de paiement' : 'Payment method'}</legend>
                    <label className={method === 'mtn_momo' ? 'selected' : ''}><input type="radio" name="ticket-method" checked={method === 'mtn_momo'} onChange={() => setMethod('mtn_momo')} /><OperatorMark method="mtn_momo" size="sm" /> MTN MoMo</label>
                    <label className={method === 'orange_money' ? 'selected' : ''}><input type="radio" name="ticket-method" checked={method === 'orange_money'} onChange={() => setMethod('orange_money')} /><OperatorMark method="orange_money" size="sm" /> Orange Money</label>
                    <label className={method === 'card' ? 'selected' : ''} aria-disabled={!cardAllowed}><input type="radio" name="ticket-method" checked={method === 'card'} disabled={!cardAllowed} onChange={() => setMethod('card')} /><OperatorMark method="card" size="sm" /> {isFrench ? 'Carte bancaire' : 'Bank card'}</label>
                    {cardAllowed && method === 'card' && <small>{isFrench ? 'Après validation, tu saisiras ta carte sur la page sécurisée Mercy Pay.' : 'You will enter your card on the secure Mercy Pay page.'}</small>}
                    {!cardAllowed && <small>{isFrench ? `Carte disponible à partir de ${formatXaf(CARD_MIN_XAF, lang)}.` : `Card available from ${formatXaf(CARD_MIN_XAF, lang)}.`}</small>}
                  </fieldset>}
                </div>

                <div className="ticket-sheet-total">
                  <div><span>{isFrench ? 'Billets sélectionnés' : 'Selected tickets'}</span><strong>{totalQuantity}</strong></div>
                  <div><span>{isFrench ? 'Sous-total' : 'Subtotal'}</span><strong>{quote ? formatXaf(quote.subtotalXaf, lang) : '—'}</strong></div>
                  <div><span>{isFrench ? 'Frais de paiement' : 'Payment fees'}</span><strong>{quote ? formatXaf(quote.feeXaf, lang) : '—'}</strong></div>
                  <div className="ticket-total-grand"><span>{isFrench ? 'Total à payer' : 'Total to pay'}</span><strong>{quote ? formatXaf(quote.totalXaf, lang) : (quoteBusy ? '…' : '—')}</strong></div>
                </div>

                {error && <p className="ticket-sheet-error" role="alert">{error}</p>}
                <button type="button" className="btn btn-primary block ticket-submit" disabled={busy || quoteBusy || !quote || !totalQuantity || !buyerName.trim() || !validPhone(phone) || !emailOk} onClick={submit}>
                  {busy ? (isFrench ? 'Préparation du paiement…' : 'Preparing payment…') : isFree ? (isFrench ? 'Obtenir mes billets gratuits' : 'Get my free tickets') : quote ? (isFrench ? 'Payer ' + formatXaf(quote.totalXaf, lang) : 'Pay ' + formatXaf(quote.totalXaf, lang)) : (isFrench ? 'Sélectionne tes billets' : 'Select tickets')}
                </button>
                <p className="ticket-sheet-footnote">{isFree ? (isFrench ? 'Billet gratuit, émis tout de suite. En le réservant, tu acceptes les ' : 'Free ticket, issued right away. By booking, you accept the ') : (isFrench ? 'Le billet est émis uniquement après confirmation effective du paiement. En payant, tu acceptes les ' : 'Tickets are issued only after payment is confirmed. By paying, you accept the ')}<a href={platformHref('/legal/conditions')} target="_blank" rel="noopener">{isFrench ? 'conditions d’utilisation' : 'terms of use'}</a>{isFrench ? ' et la ' : ' and the '}<a href={platformHref('/legal/confidentialite')} target="_blank" rel="noopener">{isFrench ? 'politique de confidentialité' : 'privacy policy'}</a>.</p>
              </>
            )}
          </section>
        </div>,
        document.body,
      )}
    </>
  );
}
