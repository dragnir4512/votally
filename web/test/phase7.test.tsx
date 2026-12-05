// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EventCard from '../components/public/EventCard';
import { EmptyState, Notice } from '../components/ui/States';
import { buildPayload, emptyForm, formFromContest, type MyContest } from '../lib/creator';
import { timingLabel, voteLabel } from '../lib/events-ui';
import { onboardingProgress, onboardingSteps } from '../lib/onboarding';
import type { EventSummary } from '../lib/discovery';

vi.mock('server-only', () => ({}));
afterEach(cleanup);

const event = (patch: Partial<EventSummary> = {}): EventSummary => ({
  slug: 'miss-test', name: 'Miss Test', organizerName: 'Comité', status: 'active', phase: 'live',
  eventType: { code: 'beauty_pageant', label: 'Concours de beauté', participantLabel: 'Candidate', participantLabelPlural: 'Candidates' },
  category: { code: 'beaute', label: 'Beauté et mode' }, tagline: 'Le public couronne sa reine', location: 'Douala', bannerKey: null, primaryColor: null,
  voting: { voteType: 'mixed', votePriceXaf: 100, startsAt: null, endsAt: null }, participantsCount: 6, totalVotes: 160, ticketing: { fromXaf: 5000 }, ...patch,
});

describe('phase 7 — libellés des événements', () => {
  it('prix du vote selon le type', () => {
    expect(voteLabel({ voteType: 'free', votePriceXaf: 0 })).toBe('Vote gratuit');
    expect(voteLabel({ voteType: 'paid', votePriceXaf: 200 })).toMatch(/^200\sFCFA \/ vote$/);
    expect(voteLabel({ voteType: 'mixed', votePriceXaf: 100 })).toMatch(/^Gratuit ou 100\sFCFA$/);
    expect(voteLabel(null)).toBeNull();
  });
  it('calendrier : ouverture, fin proche, clôture', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    expect(timingLabel('upcoming', { startsAt: '2026-12-09T12:00:00Z', endsAt: null }, now)).toMatch(/^Ouverture le 9 déc/);
    expect(timingLabel('live', { startsAt: null, endsAt: '2026-12-06T10:00:00Z' }, now)).toBe('Se termine demain');
    expect(timingLabel('live', { startsAt: null, endsAt: '2026-12-10T12:00:00Z' }, now)).toBe('Encore 5 jours');
    expect(timingLabel('ended', { startsAt: null, endsAt: '2026-12-01T12:00:00Z' }, now)).toMatch(/^Clôturé le 1 déc/);
  });
});

describe('phase 7 — carte d’événement', () => {
  it('affiche les données publiques, le vocabulaire du type et un lien vers l’événement', () => {
    render(<EventCard e={event()} />);
    const link = screen.getByRole('link', { name: /Miss Test, Votes ouverts/ });
    expect(link.getAttribute('href')).toBe('/miss-test');
    expect(screen.getByText('Candidates')).toBeTruthy();
    expect(screen.getByText('160')).toBeTruthy();
    expect(screen.getByText(/Billets dès 5\s000\sFCFA/)).toBeTruthy();
  });
  it('n’affiche pas le nombre de votes quand le classement n’est pas public', () => {
    render(<EventCard e={event({ totalVotes: null, phase: 'ended', status: 'closed' })} />);
    expect(screen.queryByText('Votes')).toBeNull();
    expect(screen.getByText('Terminé')).toBeTruthy();
  });
});

describe('phase 7 — états d’interface', () => {
  it('une erreur est annoncée immédiatement, une information poliment', () => {
    render(<><Notice tone="error" title="Échec" /><Notice tone="success" title="Enregistré" /></>);
    expect(screen.getByRole('alert').textContent).toContain('Échec');
    expect(screen.getByRole('status').textContent).toContain('Enregistré');
  });
  it('état vide avec action', () => {
    render(<EmptyState title="Rien ici" action={<button type="button">Créer</button>}>Texte</EmptyState>);
    expect(screen.getByRole('heading', { name: 'Rien ici' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Créer' }));
  });
});

describe('phase 7 — démarrage de l’organisateur', () => {
  it('nouveau compte : seule l’étape du compte est faite, la suivante est la création', () => {
    const steps = onboardingSteps({ kycStatus: null, contests: [] });
    const p = onboardingProgress(steps);
    expect(p).toMatchObject({ done: 1, total: 5, complete: false });
    expect(p.next?.key).toBe('event');
    expect(steps.find((s) => s.key === 'participants')?.href).toBe('/espace/nouveau');
  });
  it('événement en brouillon avec participants : la suivante est la publication, vers le brouillon', () => {
    const steps = onboardingSteps({ kycStatus: 'pending', contests: [{ id: 'abc', status: 'draft', candidatesCount: 3, myRole: 'owner' }] });
    const p = onboardingProgress(steps);
    expect(p.next?.key).toBe('publish');
    expect(p.next?.href).toBe('/espace/abc');
    expect(steps.find((s) => s.key === 'kyc')).toMatchObject({ done: false, inProgress: true });
  });
  it('le mini-site est facultatif : tout est fait sans lui', () => {
    const p = onboardingProgress(onboardingSteps({ kycStatus: 'approved', contests: [{ id: 'a', status: 'active', candidatesCount: 2, sitePublished: false }] }));
    expect(p.complete).toBe(true);
  });
  it('les événements dont je ne suis pas propriétaire ne comptent pas', () => {
    const p = onboardingProgress(onboardingSteps({ kycStatus: null, contests: [{ id: 'a', status: 'active', candidatesCount: 5, myRole: 'manager' }] }));
    expect(p.next?.key).toBe('event');
  });
});

describe('phase 7 — affichage dans « Découvrir »', () => {
  it('activé par défaut, envoyé à l’API et relu depuis l’événement', () => {
    expect(emptyForm.listedInDiscovery).toBe(true);
    expect(buildPayload({ ...emptyForm, name: 'X', listedInDiscovery: false }, { locked: false }).listedInDiscovery).toBe(false);
    const c = { name: 'X', theme: {}, siteContent: {}, listedInDiscovery: false } as unknown as MyContest;
    expect(formFromContest(c).listedInDiscovery).toBe(false);
    expect(formFromContest({ ...c, listedInDiscovery: undefined }).listedInDiscovery).toBe(true);
  });
});
