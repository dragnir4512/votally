// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminPanel from '../components/admin/AdminPanel';
import { tabsFor } from '../components/creator/ContestAdmin';
import PaymentsTab from '../components/creator/PaymentsTab';
import MesEvenements from '../app/espace/page';
import MesFinances from '../app/espace/finances/page';
import { buildPayload, emptyForm, eventModules, type Me, type MyContest } from '../lib/creator';
import { MeContext } from '../lib/session';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/espace' }));

let routes: Record<string, (body: any) => { status?: number; json?: unknown }>; let calls: { key: string; body: any }[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    const h = routes[key];
    if (!h) return new Response(JSON.stringify({ error: { code: 'nf', message: `route non simulée : ${key}` } }), { status: 404 });
    const r = h(body);
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const contest = (over: Partial<MyContest> = {}): MyContest => ({
  id: 'c1', name: 'Gala Test', slug: 'gala-test', description: null, rules: 'R', organizerName: null, status: 'active', voteType: 'paid', votePriceXaf: 100,
  startsAt: '2026-12-01T10:00:00Z', endsAt: '2026-12-31T10:00:00Z', visibility: 'public', hasPassword: false, resultsDisplay: 'realtime', maxChoicesPerVote: 1,
  freeVotesPerPeriod: 1, freeVotePeriodHours: 24, defaultLocale: 'fr', theme: {}, ...over });

describe('rubriques selon le type et les options', () => {
  it('élection : pas de billetterie ; festival sans vote : ni votes ni résultats', () => {
    const election = contest({ eventType: 'election', eventTypeDefaultModules: ['participants', 'voting', 'results'], eventTypeAllowedModules: ['categories'] });
    const keys = tabsFor(election, 'owner').map((t) => t.key);
    expect(keys).toEqual(['overview', 'info', 'participants', 'votes', 'results', 'payments', 'stats', 'site', 'settings']);   // mini-site : rubrique facultative, en fin de liste
    const festival = contest({ voteType: 'free', eventTypeDefaultModules: ['ticketing'], eventTypeAllowedModules: [] });
    expect(tabsFor(festival, 'owner').map((t) => t.key)).toEqual(['overview', 'info', 'tickets', 'payments', 'stats', 'site', 'settings']);
  });

  it('paiements réservés au propriétaire et absents d\'un événement gratuit sans billetterie', () => {
    const free = contest({ voteType: 'free', eventTypeDefaultModules: ['participants', 'voting'], eventTypeAllowedModules: [] });
    expect(tabsFor(free, 'owner').map((t) => t.key)).not.toContain('payments');
    const paid = contest({ eventTypeDefaultModules: ['participants', 'voting'], eventTypeAllowedModules: ['ticketing'] });
    expect(tabsFor(paid, 'owner').map((t) => t.key)).toContain('payments');
    expect(tabsFor(paid, 'manager').map((t) => t.key)).not.toContain('payments');
  });

  it('billetterie déjà activée : rubrique visible même si le type ne la propose pas', () => {
    const c = contest({ ticketingEnabled: true, eventTypeDefaultModules: ['participants', 'voting'], eventTypeAllowedModules: [] });
    expect(tabsFor(c, 'viewer').map((t) => t.key)).toContain('tickets');
  });

  it('vocabulaire du type et compatibilité des anciens événements sans type', () => {
    const c = contest({ eventTypeVocabulary: { participant: { fr: 'Artiste', fr_pl: 'Artistes' } }, eventTypeDefaultModules: ['participants'], eventTypeAllowedModules: [] });
    expect(tabsFor(c, 'owner').find((t) => t.key === 'participants')?.label).toBe('Artistes');
    expect(eventModules({}).size).toBe(5);
  });

  it('la catégorie est envoyée par son code ; l\'ancienne saisie libre n\'est jamais écrasée', () => {
    const body = buildPayload({ ...emptyForm, name: 'X', category: 'Ancienne', categoryCode: 'culture' }, { locked: true });
    expect(body.categoryCode).toBe('culture');
    expect(body).not.toHaveProperty('category');
  });
});

describe('tableau de bord organisateur', () => {
  it('affiche type, statut, dates, participants, votes, résultats, billetterie, billets, recettes et accès au mini-site', async () => {
    routes = { 'GET /contests': () => ({ json: { contests: [
      contest({ myRole: 'owner', eventTypeLabel: { fr: 'Cérémonie de récompenses' }, eventTypeVocabulary: { participant: { fr: 'Nommé', fr_pl: 'Nommés' } },
        eventTypeDefaultModules: ['participants', 'voting', 'results'], eventTypeAllowedModules: ['ticketing'], candidatesCount: 4, totalVotes: 1200,
        leader: { name: 'Awa', number: 1, validVotes: 700 }, ticketingEnabled: true, ticketsSold: 35, voteRevenueXaf: 92000, ticketRevenueXaf: 66500, sitePublished: true }),
      contest({ id: 'c2', name: 'Vue manager', myRole: 'viewer', status: 'draft', eventTypeLabel: { fr: 'Élection / compétition' },
        eventTypeDefaultModules: ['participants', 'voting'], eventTypeAllowedModules: [], voteRevenueXaf: null, ticketRevenueXaf: null }),
    ] } }) };
    render(<MesEvenements />);
    const card = await screen.findByRole('article', { name: 'Gala Test' });
    for (const t of ['Cérémonie de récompenses', 'En cours', 'Nommés', 'Billetterie activée', '35', 'Recettes nettes']) expect(card.textContent).toContain(t);
    expect(card.textContent).toMatch(/1\s200/);
    expect(card.textContent).toMatch(/En tête : Awa/);
    expect(card.textContent).toMatch(/92\s000\sFCFA/);
    expect(card.textContent).toMatch(/66\s500\sFCFA/);
    expect(screen.getAllByRole('link', { name: 'Personnaliser le mini-site' })).toHaveLength(1);   // pas pour l'observateur
    const viewer = screen.getByRole('article', { name: 'Vue manager' });
    expect(viewer.textContent).not.toContain('Recettes');
    expect(viewer.textContent).not.toContain('Billetterie');                                       // type sans billetterie
    fireEvent.click(screen.getByRole('tab', { name: /En préparation/ }));
    expect(screen.getByRole('article', { name: 'Vue manager' }).textContent).toContain('En préparation');
    expect(screen.queryByRole('article', { name: 'Gala Test' })).toBeNull();
  });
});

const revenue = { votes: { grossXaf: 2500, commissionXaf: 200, netXaf: 2300, ordersCount: 1, votesSold: 25 }, tickets: { grossXaf: 2000, commissionXaf: 100, netXaf: 1900, ordersCount: 1, ticketsSold: 1 } };
const rates = { voteBps: 800, ticketBps: 500 };

describe('gestion financière', () => {
  it('page Finances : soldes distincts, revenus séparés, retraits non branchés annoncés honnêtement', async () => {
    routes = {
      'GET /finance/summary': () => ({ json: { revenue, commissions: { votesXaf: 200, ticketsXaf: 100, totalXaf: 300, rates },
        balances: { totalXaf: 4200, availableXaf: 4200, withdrawableXaf: 0, inFlightXaf: 0, frozenXaf: 0, awaitingClosureXaf: 4200, minPayoutXaf: 5000, delayHours: 72, kycStatus: 'approved' },
        payouts: { mode: 'unavailable', message: 'Les retraits ne sont pas encore branchés sur l\'agrégateur.' }, events: [] } }),
      'GET /payouts': () => ({ json: { payouts: [] } }),
      'GET /finance/history?type=vote&page=1': () => ({ json: { items: [], hasMore: false } }),
    };
    render(<MesFinances />);
    await screen.findByText('Revenus des votes');
    expect(screen.getByText('Revenus de la billetterie')).toBeTruthy();
    expect(screen.getByText('Solde total')).toBeTruthy();
    expect(screen.getByText('Solde disponible')).toBeTruthy();
    expect(screen.getByText('Solde retirable')).toBeTruthy();
    expect(screen.getByText(/pas encore branchés/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Demander un retrait' })).toBeNull();
    // Refonte (capture 2) : montants de commission affichés, taux réservés aux conditions présentées à la création.
    expect(screen.getAllByText('Commission VOTALLY')).toHaveLength(2);
    expect(screen.queryByText(/\d %/)).toBeNull();
  });

  it('Paiements d\'un événement : historique filtré par nature (votes puis billets)', async () => {
    routes = {
      'GET /finance/events/c1': () => ({ json: { revenue, commissions: { votesXaf: 200, ticketsXaf: 100, totalXaf: 300, rates },
        event: { status: 'active', frozen: false, frozenReason: null, balanceXaf: 4200, refundsDue: 0, payoutEligibleAt: null, ticketingEnabled: true, voteType: 'paid' } } }),
      'GET /finance/events/c1/history?type=vote&page=1': () => ({ json: { items: [{ transactionType: 'vote', orderReference: 'VT-1', status: 'succeeded', amountXaf: 2550, commissionXaf: 200, creatorNetXaf: 2300, initiatedAt: '2026-12-05T10:00:00Z' }], hasMore: false } }),
      'GET /finance/events/c1/history?type=ticket&page=1': () => ({ json: { items: [{ transactionType: 'ticket', orderReference: 'TK-1', status: 'succeeded', amountXaf: 2050, commissionXaf: 100, creatorNetXaf: 1900, initiatedAt: '2026-12-05T10:00:00Z' }], hasMore: false } }),
    };
    render(<PaymentsTab contestId="c1" showVotes showTickets />);
    await screen.findByText('VT-1');
    expect(screen.queryByText('TK-1')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Billets' }));
    await screen.findByText('TK-1');
    expect(screen.queryByText('VT-1')).toBeNull();
  });
});

describe('administration', () => {
  const me: Me = { id: 'u1', email: 'a@b.cm', phone: null, fullName: 'Admin', role: 'admin', kycStatus: 'none' };
  it('un modérateur ne voit que ses modules', async () => {
    routes = {
      'GET /admin/me': () => ({ json: { staffRole: 'moderator', permissions: ['overview.read', 'events.read', 'events.moderate', 'fraud.review', 'users.read', 'settings.read'] } }),
      'GET /admin/overview': () => ({ json: { overview: { pendingKyc: 0, refundsDue: 0, openFraudFlags: 0, payoutsInFlight: 0, payoutsFailed7d: 0, unprocessedWebhooks: 0, activeContests: 0, ledgerImbalanceXaf: 0 } } }),
    };
    render(<MeContext.Provider value={me}><AdminPanel /></MeContext.Provider>);
    await screen.findByRole('tab', { name: 'Modération' });
    for (const n of ['Événements', 'Types d’événements', 'Catégories', 'Mini-sites', 'Utilisateurs', 'Paramètres globaux']) expect(screen.getByRole('tab', { name: n })).toBeTruthy();
    for (const n of ['Transactions', 'Commissions', 'Litiges', 'Identités', 'Remboursements', 'Retraits']) expect(screen.queryByRole('tab', { name: n })).toBeNull();
    expect(screen.getByText('Modération', { selector: '.admin-access' })).toBeTruthy();
  });

  it('crée un litige lié à une référence de billet', async () => {
    routes = {
      'GET /admin/me': () => ({ json: { staffRole: 'support', permissions: ['overview.read', 'disputes.read', 'disputes.manage'] } }),
      'GET /admin/overview': () => ({ json: { overview: { ledgerImbalanceXaf: 0 } } }),
      'GET /admin/disputes': () => ({ json: { items: [] } }),
      'POST /admin/disputes': () => ({ status: 201, json: { dispute: { id: 'd1', reference: 'LT-ABC' } } }),
      'GET /admin/disputes/d1': () => ({ json: { dispute: { id: 'd1', reference: 'LT-ABC', subject: 'Billet non reçu', transactionType: 'ticket', transactionReference: 'TK-9', status: 'open', description: 'x', openedAt: '2026-12-05T10:00:00Z' }, notes: [], staff: [] } }),
    };
    render(<MeContext.Provider value={me}><AdminPanel /></MeContext.Provider>);
    fireEvent.click(await screen.findByRole('tab', { name: 'Litiges' }));
    await screen.findByText('Aucun litige.');
    fireEvent.change(screen.getByLabelText('Nature'), { target: { value: 'ticket' } });
    fireEvent.change(screen.getByLabelText(/Référence \(TK-…\)/), { target: { value: 'TK-9' } });
    fireEvent.change(screen.getByLabelText('Objet'), { target: { value: 'Billet non reçu' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Le client ne trouve pas son billet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le litige' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /admin/disputes')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /admin/disputes')!.body).toMatchObject({ transactionType: 'ticket', transactionReference: 'TK-9', subject: 'Billet non reçu' });
    await screen.findByText(/LT-ABC — Billet non reçu/);
  });
});
