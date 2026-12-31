// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIN_THEMES, THEMATIQUES, universeOf } from '../lib/site/thematiques';
import { MAIN_THEME_LOOKS, THEMATIQUE_LOOKS, universeOf as apiUniverseOf } from '../../api/src/ticketing/look';
import { eventDateLabel } from '../lib/ticket-look';
import TicketDesignPanel from '../components/creator/TicketDesignPanel';
import DigitalTickets from '../components/DigitalTickets';

let routes: Record<string, (body: any) => { status?: number; json?: unknown }>;
let calls: { key: string; body: any }[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ key, body });
    const h = routes[key];
    if (!h) return new Response(JSON.stringify({ error: { code: 'nf', message: `route non simulée : ${key}` } }), { status: 404 });
    const r = h(body);
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Billets — cohérence avec les thématiques du mini-site', () => {
  it('la copie serveur (api/src/ticketing/look.ts) reprend exactement les 4 thèmes et les 18 anciennes thématiques', () => {
    expect(THEMATIQUE_LOOKS).toHaveLength(THEMATIQUES.length);
    expect(MAIN_THEME_LOOKS).toHaveLength(MAIN_THEMES.length);
    for (const th of [...MAIN_THEMES, ...THEMATIQUES]) {
      const l = [...MAIN_THEME_LOOKS, ...THEMATIQUE_LOOKS].find((x) => x.id === th.id);
      expect(l, th.id).toBeTruthy();
      expect(l).toMatchObject({
        universe: th.universe, code: th.code, hero: th.hero, mode: th.mode, primary: th.colors.primary, accent: th.colors.accent,
        light: th.light, dark: th.dark, heading: th.fonts[0]!.heading, body: th.fonts[0]!.body,
        upper: th.heading.case === 'upper', italic: th.heading.italicAccent,
      });
    }
  });
  it('même univers pour chaque type d’événement et catégorie', () => {
    const types = [null, 'beauty_pageant', 'sport', 'music', 'festival', 'student', 'election', 'association', 'awards', 'talent'];
    const cats = [null, 'beaute', 'sport', 'musique', 'culture', 'education', 'entreprise', 'autre'];
    for (const t of types) for (const c of cats) expect(apiUniverseOf(t, c), `${t}/${c}`).toBe(universeOf(t, c));
  });
  it('libellé de date en français', () => {
    expect(eventDateLabel('2026-12-20')).toBe('dimanche 20 décembre 2026');
  });
});

const look = (over: Record<string, unknown> = {}) => ({
  thematiqueId: 'beaute-chic', universe: 'beaute', layout: 'editorial', mode: 'light',
  colors: { primary: '#7A1F2B', accent: '#A9835A', background: '#F7F3EC', surface: '#FFFFFF', text: '#1F1A17', onPrimary: '#FFFFFF' },
  headingFont: 'Cormorant Garamond', bodyFont: 'Manrope', serif: true, upper: false, italic: true,
  logoKey: null, backgroundImageKey: null, artImageKey: null, customText: null, ...over,
});
const event = { date: '2026-12-20', startTime: '19:30', doorsTime: null, venue: 'Hôtel Hilton', city: 'Yaoundé', practicalInfo: null, instructions: null };

describe('Réglages du billet (organisateur)', () => {
  it('pré-remplit depuis le mini-site, montre l’aperçu fictif et n’enregistre qu’à la demande', async () => {
    const payload = { settings: { event: {}, logoKey: null, design: {} }, look: look(), event: { ...event, date: null, startTime: null, city: null },
      inherited: { venue: 'Hôtel Hilton', siteLogoKey: null }, contest: { name: 'Miss Prestige 2027', slug: 'miss' } };
    routes = {
      'GET /contests/c1/ticket-settings': () => ({ json: payload }),
      'POST /contests/c1/ticket-settings/preview': (b) => ({ json: { ...payload, look: look({ layout: b.design.layout ?? 'editorial', colors: { ...look().colors, primary: b.design.primary ?? '#7A1F2B' } }), event: { ...payload.event, ...b.event } } }),
      'PUT /contests/c1/ticket-settings': (b) => ({ json: { ...payload, settings: b } }),
    };
    const { container } = render(<TicketDesignPanel contestId="c1" canEdit />);
    await screen.findByText('Informations de l’événement');
    expect(screen.getByText(/Repris du mini-site/)).toBeTruthy();
    expect(screen.getByText('Prénom Nom')).toBeTruthy();                    // acheteur fictif
    expect(screen.getByText(/Exemple · non valable/)).toBeTruthy();         // QR de démonstration
    expect((screen.getByText('Enregistrer le billet') as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Date de l’événement'), { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByLabelText(/Personnaliser l’apparence/));
    fireEvent.click(screen.getByRole('radio', { name: /Affiche/ }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /contests/c1/ticket-settings/preview' && c.body.design.layout === 'affiche')).toBe(true));
    await waitFor(() => expect(container.querySelector('.tk-affiche')).toBeTruthy());
    await waitFor(() => expect(container.querySelector('.tk-when')?.textContent).toBe('dimanche 20 décembre 2026'));
    expect(calls.some((c) => c.key === 'PUT /contests/c1/ticket-settings')).toBe(false);   // l'aperçu n'enregistre rien

    fireEvent.click(screen.getByText('Enregistrer le billet'));
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /contests/c1/ticket-settings')).toBe(true));
    expect(calls.find((c) => c.key === 'PUT /contests/c1/ticket-settings')!.body).toEqual({ event: { date: '2026-12-20' }, logoKey: null, design: { layout: 'affiche' } });
    await screen.findByText(/Billet enregistré/);
  });

  it('lecture seule pour un lecteur', async () => {
    routes = { 'GET /contests/c1/ticket-settings': () => ({ json: { settings: { event: {}, design: {} }, look: look(), event, inherited: { venue: null, siteLogoKey: null }, contest: { name: 'Gala', slug: 'g' } } }) };
    render(<TicketDesignPanel contestId="c1" canEdit={false} />);
    await screen.findByText('Informations de l’événement');
    expect(screen.queryByText('Enregistrer le billet')).toBeNull();
    expect(screen.getByLabelText('Date de l’événement').matches(':disabled')).toBe(true);
  });
});

describe('Page « Mes billets »', () => {
  const order = (status: string) => ({ reference: 'TK-1', status, buyerName: 'Awa', totalXaf: 5150, createdAt: '2026-12-05T10:00:00Z', confirmedAt: null, contestName: 'Gala', slug: 'gala', eventLocation: null, needsRefund: false });

  it('paiement en attente : aucun billet, pas de lien PDF, bouton de vérification', async () => {
    let status = 'pending';
    routes = {
      'GET /public/ticket-orders/TK-1': () => ({ json: { order: order(status), tickets: [], look: null, event: null } }),
      'POST /public/ticket-orders/TK-1/verify': () => { status = 'confirmed'; return { json: { order: { status } } }; },
    };
    const { container } = render(<DigitalTickets reference="TK-1" />);
    await screen.findByText('Paiement en attente de confirmation');
    expect(container.querySelector('a[href$="/pdf"]')).toBeNull();
    expect(container.querySelector('svg.ticket-qr')).toBeNull();
    fireEvent.click(screen.getByText('Vérifier le paiement'));
    await screen.findByText(/Télécharger/);
  });

  it('paiement annulé : message clair, aucun billet', async () => {
    routes = { 'GET /public/ticket-orders/TK-1': () => ({ json: { order: order('cancelled'), tickets: [], look: null, event: null } }) };
    const { container } = render(<DigitalTickets reference="TK-1" />);
    await screen.findByText('Paiement annulé ou refusé');
    expect(container.querySelector('svg.ticket-qr')).toBeNull();
  });

  it('billet payé aux couleurs de l’événement, avec date, lieu et grand QR', async () => {
    routes = { 'GET /public/ticket-orders/TK-1': () => ({ json: {
      order: { ...order('confirmed'), confirmedAt: '2026-12-05T10:01:00Z' }, look: look({ layout: 'affiche' }), event,
      tickets: [{ id: 'x', ticketCode: 'VTL-9', qrPayload: 'q'.repeat(64), ticketType: 'VIP', status: 'valid', displayStatus: 'paid', displayStatusLabel: 'Payé', checkedInAt: null, accessConditions: null, accessStartsAt: null, accessEndsAt: null }],
    } }) };
    const { container } = render(<DigitalTickets reference="TK-1" />);
    await screen.findByText('VTL-9');
    const tk = container.querySelector('.tk') as HTMLElement;
    expect(tk.className).toContain('tk-affiche');
    expect(tk.style.getPropertyValue('--tk-primary')).toBe('#7A1F2B');
    expect(screen.getByText('dimanche 20 décembre 2026 · 19 h 30')).toBeTruthy();
    expect(screen.getByText('Hôtel Hilton, Yaoundé')).toBeTruthy();
    expect(container.querySelector('a[href="/api/public/ticket-orders/TK-1/pdf"]')).toBeTruthy();
    expect(container.querySelectorAll('svg.ticket-qr')).toHaveLength(1);
  });
});
