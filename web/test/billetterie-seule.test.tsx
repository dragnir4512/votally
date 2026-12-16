// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EventCard from '../components/public/EventCard';
import TicketingView from '../components/TicketingView';
import { tabsFor } from '../components/creator/ContestAdmin';
import { eventDateText, eventModules, publishChecklist, typesForFormat, type EventTypeOption, type MyContest } from '../lib/creator';
import { eventDateLabel, TICKET_PHASE_LABEL } from '../lib/events-ui';
import { parseFilters, type EventSummary } from '../lib/discovery';
import type { ContestPage } from '../lib/types';

vi.mock('server-only', () => ({}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const contest = (patch: Partial<MyContest> = {}): MyContest => ({
  id: 'c1', name: 'Concert du Nouvel An', slug: 'concert', description: null, rules: null, organizerName: 'Live Douala', status: 'draft',
  voteType: 'free', votePriceXaf: 0, startsAt: null, endsAt: null, visibility: 'public', hasPassword: false, resultsDisplay: 'realtime',
  maxChoicesPerVote: 1, freeVotesPerPeriod: 1, freeVotePeriodHours: 24, defaultLocale: 'fr', theme: {}, eventMode: 'ticketing_only',
  eventType: 'show', eventTypeDefaultModules: ['ticketing'], eventTypeAllowedModules: [], ...patch,
});

describe('billetterie seule — espace organisateur', () => {
  it('aucune rubrique de vote ; la billetterie vient juste après la vue d’ensemble', () => {
    expect([...eventModules(contest())]).toEqual(['ticketing']);
    // Même un type qui propose le vote n'ouvre aucune rubrique de vote en billetterie seule.
    expect([...eventModules(contest({ eventTypeDefaultModules: ['participants', 'voting'], eventTypeAllowedModules: ['ticketing'] }))]).toEqual(['ticketing']);
    expect(tabsFor(contest(), 'owner').map((t) => t.key)).toEqual(['overview', 'tickets', 'info', 'payments', 'stats', 'site', 'settings']);
    expect(tabsFor(contest(), 'manager').map((t) => t.key)).not.toContain('payments');
  });

  it('les conditions de publication sont celles de la base : une offre active et la billetterie ouverte', () => {
    expect(publishChecklist(contest({ activeTicketTypes: 0, ticketingEnabled: false }), 0).map((c) => c.ok)).toEqual([false, false]);
    const ready = publishChecklist(contest({ activeTicketTypes: 2, ticketingEnabled: true }), 0);
    expect(ready.every((c) => c.ok)).toBe(true);
    expect(ready.map((c) => c.label).join(' ')).not.toMatch(/candidat|Règlement/i);
    // Les événements avec vote gardent leurs conditions.
    expect(publishChecklist(contest({ eventMode: 'voting', rules: 'R' }), 1).map((c) => c.label)[1]).toMatch(/2 candidats/);
  });

  it('propose les types selon le format (même règle que la base)', () => {
    const t = (code: string, d: string[], a: string[]) => ({ code, label: { fr: code }, vocabulary: {}, defaultModules: d, allowedModules: a }) as EventTypeOption;
    const types = [t('contest', ['participants', 'voting'], ['ticketing']), t('election', ['voting'], []), t('show', ['ticketing'], [])];
    expect(typesForFormat(types, 'ticketing_only').map((x) => x.code)).toEqual(['show', 'contest']);
    expect(typesForFormat(types, 'voting').map((x) => x.code)).toEqual(['contest', 'election']);
  });

  it('date de l’événement sans décalage de fuseau', () => {
    expect(eventDateText({ date: '2027-01-09', startTime: '20:30' })).toMatch(/^9 janv\. 2027 · 20h30$/);
    expect(eventDateText({ date: null })).toBeNull();
    expect(eventDateLabel({ date: '2027-01-09', startTime: '20:00', city: 'Yaoundé' })).toMatch(/9 janv\. 2027 · 20h00 · Yaoundé$/);
  });
});

describe('billetterie seule — découverte', () => {
  const card = (patch: Partial<EventSummary> = {}): EventSummary => ({
    mode: 'ticketing_only', slug: 'concert', name: 'Concert du Nouvel An', organizerName: 'Live Douala', status: 'active', phase: 'live',
    eventType: { code: 'show', label: 'Spectacle, concert ou soirée', participantLabel: 'Artiste', participantLabelPlural: 'Artistes' },
    category: { code: 'musique', label: 'Musique' }, tagline: null, location: 'Palais des sports', bannerKey: null, primaryColor: null,
    eventDate: { date: '2027-01-09', startTime: '20:00', city: 'Yaoundé' }, voting: null, participantsCount: 0, totalVotes: null,
    ticketing: { open: true, fromXaf: 3000 }, ...patch,
  });

  it('carte : état de la vente, date, lieu et prix ; aucun indicateur de vote', () => {
    render(<EventCard e={card()} />);
    expect(screen.getByRole('link', { name: /Concert du Nouvel An, Billets en vente/ })).toHaveProperty('href', expect.stringMatching(/\/concert$/));
    expect(screen.getByText('Palais des sports')).toBeTruthy();
    expect(screen.getByText(/Dès 3\s000\sFCFA/)).toBeTruthy();
    expect(screen.getByText(/20h00 · Yaoundé/)).toBeTruthy();
    expect(screen.queryByText(/Votes?|Artistes/)).toBeNull();
    expect(TICKET_PHASE_LABEL.ended).toBe('Terminé');
  });

  it('filtre « format » lu depuis l’adresse', () => {
    expect(parseFilters({ format: 'billetterie' }).format).toBe('billetterie');
    expect(parseFilters({ format: 'votes' }).format).toBe('votes');
    expect(parseFilters({ format: 'autre' }).format).toBeUndefined();
  });
});

describe('billetterie seule — page publique', () => {
  const page = (patch: Partial<ContestPage['contest']> = {}): ContestPage => ({
    contest: { id: 'c1', name: 'Concert du Nouvel An', slug: 'concert', description: 'Une nuit de musique live.', rules: null, organizerName: 'Live Douala',
      status: 'active', voteType: 'free', votePriceXaf: 0, currency: 'XAF', startsAt: null, endsAt: null, maxChoicesPerVote: 1, freeVotesPerPeriod: 1,
      freeVotePeriodHours: 24, resultsDisplay: 'realtime', defaultLocale: 'fr', theme: {}, bannerKey: null, siteContent: {}, ticketingEnabled: true,
      eventMode: 'ticketing_only', ...patch },
    candidates: [], packs: [],
    eventType: { code: 'show', label: 'Spectacle, concert ou soirée', participantLabel: 'Artiste', participantLabelPlural: 'Artistes' },
    eventInfo: { date: '2099-01-09', startTime: '20:00', doorsTime: '19:00', venue: 'Palais des sports', city: 'Yaoundé', practicalInfo: 'Parking gratuit', instructions: null },
  });

  it('les offres réelles de l’API sont au centre ; ni vote ni classement', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ ticketTypes: [
      { id: 't1', name: 'Standard', description: 'Placement libre', priceXaf: 5000, remaining: 12, salesState: 'on_sale' },
      { id: 't2', name: 'VIP', description: null, priceXaf: 15000, remaining: 0, salesState: 'sold_out' },
    ], codeAccepted: null }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    render(<TicketingView {...page()} base="/concert" />);
    await waitFor(() => expect(screen.getByText('Standard')).toBeTruthy());
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/public/contests/concert/ticket-types'))).toBe(true);
    expect(screen.getByText('Plus que 12 places')).toBeTruthy();
    expect(screen.getByText('Complet')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Concert du Nouvel An' })).toBeTruthy();
    expect(screen.getAllByText(/Palais des sports, Yaoundé/).length).toBeGreaterThan(0);
    expect(screen.getByText('Parking gratuit')).toBeTruthy();
    expect(screen.queryByText(/Voter|Classement|Candidat/)).toBeNull();
    const choose = await screen.findAllByRole('button', { name: /Choisir/ });
    expect(choose[1]).toHaveProperty('disabled', true);           // offre complète : bouton inactif
    expect(fetchMock).toHaveBeenCalledTimes(1);                     // un seul appel : les fenêtres d'achat réutilisent les offres chargées
  });

  it('événement clos : aucune vente proposée, aucun appel au catalogue', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<TicketingView {...page({ status: 'closed' })} base="/concert" />);
    expect(screen.getAllByText(/La vente de billets est terminée|Vente terminée/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Réserver mes billets/ })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
