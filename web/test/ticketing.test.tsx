// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SiteRenderer from '../components/site/SiteRenderer';
import TicketsTab from '../components/creator/TicketsTab';
import DigitalTickets from '../components/DigitalTickets';
import { resolveSite, type Design, type SiteData, type Theme } from '../lib/site/model';

// Phase 4 — billetterie facultative : mini-site, tableau de bord, billets numériques.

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

const design: Design = {
  colors: { primary: '#B4232A', accent: '#1F2A44', background: '#F6F1E7', surface: '#FFFFFF', text: '#1B1A17' }, fonts: { heading: 'system', body: 'system' },
  textScale: 'normal', headingCase: 'normal', radius: 'none', borderWidth: 1, shadow: 'none', spacing: 'normal', buttonStyle: 'sharp', cardStyle: 'bordered',
  iconStyle: 'line', animation: 'none', effects: { grain: false, glow: false, pattern: 'none' }, width: 'normal' };
const theme: Theme = { code: 'minimal', label: { fr: 'm' }, description: { fr: 'm' }, sortOrder: 0, defaults: { design, layouts: {} } };
const base: SiteData = {
  contest: { id: 'c1', name: 'Gala 2027', slug: 'gala', description: null, rules: 'R', organizerName: null, status: 'active', voteType: 'free', votePriceXaf: 0,
    currency: 'XAF', startsAt: null, endsAt: null, maxChoicesPerVote: 1, freeVotesPerPeriod: 1, freeVotePeriodHours: 24, resultsDisplay: 'realtime',
    defaultLocale: 'fr', theme: {}, bannerKey: null, siteContent: {} },
  candidates: [], packs: [], categories: [], media: [],
  ticketTypes: [{ id: 't1', name: 'VIP', description: 'Carré VIP', priceXaf: 20000, capacity: 50, accessConditions: 'Tenue de soirée' }],
};
const site = resolveSite(theme, { design: {}, identity: {}, seo: {}, nav: {} }, [
  { key: 'accueil', kind: 'hero', isVisible: true, layout: 'default', content: {} },
  { key: 'billetterie', kind: 'tickets', isVisible: true, layout: 'cards', content: {} },
]);

describe('Mini-site — section Billetterie', () => {
  it('billetterie activée : offres, conditions et bouton d’achat', () => {
    routes = { 'GET /public/contests/gala/ticket-types': () => ({ json: { ticketTypes: [], codeAccepted: null } }) };
    render(<SiteRenderer site={site} data={{ ...base, ticketingEnabled: true }} base="/gala" />);
    expect(screen.getByText('Carré VIP')).toBeTruthy();
    expect(screen.getByText('Tenue de soirée')).toBeTruthy();
    expect(screen.getAllByText(/Acheter un billet/).length).toBeGreaterThan(0);
  });
  it('billetterie désactivée : aucune section ni bouton d’achat sur le site public', () => {
    const { container } = render(<SiteRenderer site={site} data={{ ...base, ticketTypes: [], ticketingEnabled: false }} base="/gala" />);
    expect(container.querySelector('.vs-sec-tickets')).toBeNull();
    expect(screen.queryByText(/Acheter un billet/)).toBeNull();
  });
  it('aperçu de l’éditeur : rappel que la section est masquée', () => {
    render(<SiteRenderer site={site} data={{ ...base, ticketTypes: [], ticketingEnabled: false }} base="/gala" preview />);
    expect(screen.getByText(/Billetterie désactivée : cette section est masquée/)).toBeTruthy();
  });
});

const summary = { summary: { sold: 3, checkedIn: 1, pending: 0, remaining: 47, ordersConfirmed: 2, ordersPending: 0, buyers: 2, grossXaf: 30000, commissionXaf: 1500, netXaf: 28500, feesXaf: 900, refundsDue: 0 },
  byType: [{ id: 't1', name: 'VIP', priceXaf: 10000, capacity: 50, isActive: true, sold: 3, pending: 0, checkedIn: 1, remaining: 47, revenueXaf: 30000 }],
  daily: [{ day: '2026-12-05', orders: 2, tickets: 3, revenueXaf: 30000 }] };
const vip = { id: 't1', name: 'VIP', description: null, priceXaf: 10000, capacity: 50, reservedOrSold: 3, isActive: true, salesStartAt: null, salesEndAt: null,
  accessConditions: null, visibility: 'public', accessCode: null, minPerOrder: 1, maxPerOrder: null, maxPerBuyer: null, accessStartsAt: null, accessEndsAt: null, sortOrder: 0 };

describe('Tableau de bord — onglet Billetterie', () => {
  it('active la billetterie, affiche les statistiques et crée une offre complète', async () => {
    let enabled = false;
    routes = {
      'GET /contests/c1/ticketing': () => ({ json: { ticketing: { ticketingEnabled: enabled, ticketingEnabledAt: null, status: 'active', activeTypes: 1 } } }),
      'PATCH /contests/c1/ticketing': (b) => { enabled = b.enabled; return { json: { ticketing: { ticketingEnabled: enabled } } }; },
      'GET /contests/c1/ticket-types': () => ({ json: { ticketTypes: [vip] } }),
      'POST /contests/c1/ticket-types': () => ({ status: 201, json: { ticketType: vip } }),
      'GET /contests/c1/ticketing/summary': () => ({ json: summary }),
      'GET /contests/c1/tickets/check-ins': () => ({ json: { checkIns: [] } }),
      'GET /contests/c1/ticket-orders': () => ({ json: { orders: [] } }),
    };
    render(<TicketsTab contestId="c1" canEdit isOwner />);
    await screen.findByText('Billetterie désactivée');
    expect(screen.getByText('Billets vendus')).toBeTruthy();
    expect(screen.getByText(/Exporter les ventes/).getAttribute('href')).toBe('/api/contests/c1/ticket-sales.csv');

    fireEvent.click(screen.getByText('Activer la billetterie'));
    await screen.findByText('Billetterie activée');
    expect(calls.find((c) => c.key === 'PATCH /contests/c1/ticketing')!.body).toEqual({ enabled: true });

    fireEvent.change(screen.getByPlaceholderText('Pass VIP'), { target: { value: 'Accès presse' } });
    fireEvent.change(screen.getByDisplayValue('Publique (affichée sur le site)'), { target: { value: 'code' } });
    fireEvent.change(screen.getByPlaceholderText('PRESSE2026'), { target: { value: 'presse-26' } });
    fireEvent.change(screen.getByPlaceholderText('Sans limite'), { target: { value: '4' } });
    fireEvent.click(screen.getByText('Créer l’offre'));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /contests/c1/ticket-types')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /contests/c1/ticket-types')!.body).toMatchObject({
      name: 'Accès presse', priceXaf: 5000, visibility: 'code', accessCode: 'PRESSE-26', maxPerBuyer: 4, minPerOrder: 1,
    });
  });
});

describe('Billets numériques', () => {
  it('affiche un QR par billet avec les informations d’accès', async () => {
    routes = { 'GET /public/ticket-orders/TK-ABC': () => ({ json: {
      order: { reference: 'TK-ABC', status: 'confirmed', buyerName: 'Awa', totalXaf: 10300, createdAt: '2026-12-05T10:00:00Z', confirmedAt: '2026-12-05T10:01:00Z',
        contestName: 'Gala 2027', slug: 'gala', eventLocation: 'Yaoundé', needsRefund: false },
      tickets: [
        { id: '11111111-1111-1111-1111-111111111111', ticketCode: 'VTL-1', qrPayload: 'a'.repeat(64), ticketType: 'VIP', status: 'valid', displayStatus: 'paid', displayStatusLabel: 'Payé', checkedInAt: null, accessConditions: 'Tenue de soirée', accessStartsAt: null, accessEndsAt: null },
        { id: '22222222-2222-2222-2222-222222222222', ticketCode: 'VTL-2', qrPayload: 'b'.repeat(64), ticketType: 'VIP', status: 'checked_in', displayStatus: 'used', displayStatusLabel: 'Utilisé', checkedInAt: '2026-12-05T20:00:00Z', accessConditions: null, accessStartsAt: null, accessEndsAt: null },
      ] } }) };
    const { container } = render(<DigitalTickets reference="TK-ABC" />);
    await screen.findByText('VTL-1');
    expect(container.querySelectorAll('svg.ticket-qr')).toHaveLength(1);      // le billet utilisé n'affiche plus de QR
    expect(screen.getByText('Tenue de soirée')).toBeTruthy();
    expect(screen.getAllByText('Yaoundé')).toHaveLength(2);
    expect(screen.getAllByText('Utilisé').length).toBeGreaterThan(0);
  });
});
