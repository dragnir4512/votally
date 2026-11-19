'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';
import { formatXaf, inferCameroonPaymentMethod, validPhone, uuid } from '../lib/format';

type TicketType = {
  id: string;
  name: string;
  description: string | null;
  priceXaf: number;
  remaining: number | null;
};
type TicketLine = { ticketTypeId: string; quantity: number };
type Quote = { subtotalXaf: number; feeXaf: number; totalXaf: number };
type Ticket = { ticketCode: string; ticketType: string; qrPayload: string; status: string };
type Order = { reference: string; status: string; authorizationUrl?: string | null; totalXaf: number; needsRefund?: boolean };

export default function TicketSheet({ slug, lang = 'fr' }: { slug: string; lang?: 'fr' | 'en' }) {
  const [types, setTypes] = useState<TicketType[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [buyerName, setBuyerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [method, setMethod] = useState<'mtn_momo' | 'orange_money'>('mtn_momo');
  const [order, setOrder] = useState<Order | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const quoteSequence = useRef(0);
  const idem = useRef(uuid());

  const items = useMemo<TicketLine[]>(
    () => types.filter((t) => (quantities[t.id] ?? 0) > 0)
      .map((t) => ({ ticketTypeId: t.id, quantity: quantities[t.id]! })),
    [types, quantities],
  );
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    let active = true;
    api<{ ticketTypes: TicketType[] }>(`/public/contests/${encodeURIComponent(slug)}/ticket-types`)
      .then((result) => {
        if (!active) return;
        setTypes(result.ticketTypes);
        setLoaded(true);
      })
      .catch(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    if (!open || items.length === 0) {
      setQuote(null);
      return;
    }
    const sequence = ++quoteSequence.current;
    setQuoteBusy(true);
    api<Quote>(`/public/contests/${encodeURIComponent(slug)}/ticket-quote`, { body: { items } })
      .then((result) => { if (sequence === quoteSequence.current) setQuote(result); })
      .catch((e) => {
        if (sequence === quoteSequence.current) {
          setQuote(null);
          setError(e instanceof ApiError ? e.message : 'Impossible de calculer le montant.');
        }
      })
      .finally(() => { if (sequence === quoteSequence.current) setQuoteBusy(false); });
    return () => { quoteSequence.current += 1; };
  }, [open, slug, items]);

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
    const poll = async () => {
      try {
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
    const max = type?.remaining === null || type?.remaining === undefined ? 100 : Math.max(0, type.remaining);
    setQuantities((current) => ({ ...current, [id]: Math.min(max, Math.max(0, Math.floor(next) || 0)) }));
    setError('');
  };

  const submit = async () => {
    if (!buyerName.trim() || !validPhone(phone) || !quote || items.length === 0 || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<Order>(`/public/contests/${encodeURIComponent(slug)}/ticket-orders`, {
        body: {
          buyerName: buyerName.trim(),
          phone,
          ...(email.trim() ? { email: email.trim() } : {}),
          method,
          items,
        },
        headers: { 'Idempotency-Key': idem.current },
      });
      setOrder(result);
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
      <button type="button" className="experience-secondary-action ticket-open-button" onClick={() => setOpen(true)}>
        {isFrench ? 'Acheter un billet' : 'Buy a ticket'} <span aria-hidden>↗</span>
      </button>

      {open && (
        <div className="ticket-sheet-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !busy) setOpen(false);
        }}>
          <section className="ticket-sheet" role="dialog" aria-modal="true" aria-labelledby="ticket-sheet-title">
            <header className="ticket-sheet-head">
              <div><span className="ticket-sheet-kicker">VOTALLY TICKETING</span><h2 id="ticket-sheet-title">{confirmed ? (isFrench ? 'Tes billets' : 'Your tickets') : (isFrench ? 'Réserver des billets' : 'Book tickets')}</h2></div>
              <button type="button" className="ticket-sheet-close" onClick={() => setOpen(false)} aria-label={isFrench ? 'Fermer' : 'Close'} disabled={busy}>×</button>
            </header>

            {confirmed ? (
              <div className="ticket-sheet-success">
                <div className="ticket-success-mark">✓</div>
                <h3>{isFrench ? 'Paiement confirmé' : 'Payment confirmed'}</h3>
                <p>{isFrench ? 'Tes billets sont prêts. Télécharge le PDF pour présenter les QR codes à l’entrée.' : 'Your tickets are ready. Download the PDF to show the QR codes at the entrance.'}</p>
                <a className="btn btn-primary block" href={`/api/public/ticket-orders/${encodeURIComponent(order!.reference)}/pdf`}>
                  {isFrench ? 'Télécharger les billets (PDF)' : 'Download tickets (PDF)'}
                </a>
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
                {!order.authorizationUrl && process.env.NODE_ENV !== 'production' && (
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
                    <article className="ticket-type-row" key={type.id}>
                      <div className="ticket-type-copy"><strong>{type.name}</strong>{type.description && <p>{type.description}</p>}<span>{formatXaf(type.priceXaf, lang)} {isFrench ? ' / billet' : ' / ticket'}</span>
                        {type.remaining !== null && <small>{type.remaining} {isFrench ? 'place(s) restante(s)' : 'remaining'}</small>}
                      </div>
                      <div className="ticket-quantity">
                        <button type="button" onClick={() => changeQuantity(type.id, (quantities[type.id] ?? 0) - 1)} aria-label="−">−</button>
                        <span>{quantities[type.id] ?? 0}</span>
                        <button type="button" onClick={() => changeQuantity(type.id, (quantities[type.id] ?? 0) + 1)} aria-label="+">+</button>
                      </div>
                    </article>
                  ))}
                </div>

                <div className="ticket-sheet-form">
                  <label>{isFrench ? 'Nom du titulaire' : 'Ticket holder name'}<input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} maxLength={120} placeholder={isFrench ? 'Nom complet' : 'Full name'} /></label>
                  <label>{isFrench ? 'Téléphone Mobile Money' : 'Mobile Money phone'}<div className="ticket-phone-field"><span>+237</span><input type="tel" inputMode="tel" value={phone} onChange={(e) => { const next = e.target.value.replace(/[^\d+\s]/g, ''); setPhone(next); const detected = inferCameroonPaymentMethod(next); if (detected) setMethod(detected); }} placeholder="6XX XXX XXX" /></div>{inferCameroonPaymentMethod(phone) && <small>{isFrench ? `Réseau détecté : ${inferCameroonPaymentMethod(phone) === 'mtn_momo' ? 'MTN Mobile Money' : 'Orange Money'}. Modifiable si le numéro a été porté.` : `Detected network: ${inferCameroonPaymentMethod(phone) === 'mtn_momo' ? 'MTN Mobile Money' : 'Orange Money'}. You can change it if the number was ported.`}</small>}</label>
                  <label>{isFrench ? 'E-mail (facultatif)' : 'Email (optional)'}<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nom@exemple.com" /></label>
                  <fieldset className="ticket-methods"><legend>{isFrench ? 'Moyen de paiement' : 'Payment method'}</legend>
                    <label className={method === 'mtn_momo' ? 'selected' : ''}><input type="radio" checked={method === 'mtn_momo'} onChange={() => setMethod('mtn_momo')} /> MTN MoMo</label>
                    <label className={method === 'orange_money' ? 'selected' : ''}><input type="radio" checked={method === 'orange_money'} onChange={() => setMethod('orange_money')} /> Orange Money</label>
                  </fieldset>
                </div>

                <div className="ticket-sheet-total">
                  <div><span>{isFrench ? 'Billets sélectionnés' : 'Selected tickets'}</span><strong>{totalQuantity}</strong></div>
                  <div><span>{isFrench ? 'Sous-total' : 'Subtotal'}</span><strong>{quote ? formatXaf(quote.subtotalXaf, lang) : '—'}</strong></div>
                  <div><span>{isFrench ? 'Frais de paiement' : 'Payment fees'}</span><strong>{quote ? formatXaf(quote.feeXaf, lang) : '—'}</strong></div>
                  <div className="ticket-total-grand"><span>{isFrench ? 'Total à payer' : 'Total to pay'}</span><strong>{quote ? formatXaf(quote.totalXaf, lang) : (quoteBusy ? '…' : '—')}</strong></div>
                </div>

                {error && <p className="ticket-sheet-error" role="alert">{error}</p>}
                <button type="button" className="btn btn-primary block ticket-submit" disabled={busy || quoteBusy || !quote || !totalQuantity || !buyerName.trim() || !validPhone(phone)} onClick={submit}>
                  {busy ? (isFrench ? 'Préparation du paiement…' : 'Preparing payment…') : quote ? (isFrench ? 'Payer ' + formatXaf(quote.totalXaf, lang) : 'Pay ' + formatXaf(quote.totalXaf, lang)) : (isFrench ? 'Sélectionne tes billets' : 'Select tickets')}
                </button>
                <p className="ticket-sheet-footnote">{isFrench ? 'Le billet est émis uniquement après confirmation effective du paiement.' : 'Tickets are issued only after payment is confirmed.'}</p>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
