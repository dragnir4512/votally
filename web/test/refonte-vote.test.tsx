// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VoteSheet from '../components/VoteSheet';
import VoteConfirmation, { confirmationVars } from '../components/VoteConfirmation';
import { makeT } from '../lib/i18n';
import type { Candidate, ContestPublic } from '../lib/types';

// Refonte (capture 11) : confirmation aux couleurs de l'événement ; partage du profil exact du candidat.

const contest: ContestPublic = {
  id: 'c1', name: 'Miss Test', slug: 'x', description: null, rules: null, organizerName: null, status: 'active', voteType: 'free', votePriceXaf: 0,
  currency: 'XAF', startsAt: null, endsAt: null, maxChoicesPerVote: 2, freeVotesPerPeriod: 1, freeVotePeriodHours: 24, resultsDisplay: 'realtime',
  defaultLocale: 'fr', theme: { primaryColor: '#2244aa' }, bannerKey: null, siteContent: {} };
const cands: Candidate[] = [
  { id: 'a', number: 7, name: 'Alice', description: null, imageKey: null },
  { id: 'b', number: 9, name: 'Bella', description: null, imageKey: null }];

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ reference: 'VT-1', votes: 1, status: 'confirmed' }), { status: 201 })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const vote = async (selected: Candidate[]) => {
  render(<VoteSheet contest={contest} packs={[]} selected={selected} lang="fr" tt={makeT('fr')} shareUrl="https://site.test/x" eventUrl="https://site.test/x" onClose={() => undefined} />);
  fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '690000000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer mon vote' }));
  await screen.findByText(/Merci, ton vote est enregistré/);
  return screen.getByText('Facebook').getAttribute('href')!;
};

describe('Partage après un vote', () => {
  it('un seul candidat : le lien ouvre son profil', async () => {
    expect(decodeURIComponent(await vote(cands.slice(0, 1)))).toContain('https://site.test/x/c/7');
  });
  it('plusieurs candidats : le lien ouvre la page de l’événement', async () => {
    const href = decodeURIComponent(await vote(cands));
    expect(href).toContain('https://site.test/x');
    expect(href).not.toContain('/c/');
  });
});

describe('Écran « Vote enregistré »', () => {
  const data = { counted: true, votesAdded: 3, showCounts: false, resultsVisible: true, items: [{ candidateId: 'a', number: 7, name: 'Alice', votesAdded: 3 }] };
  it('prend la couleur de l’événement, pas un vert imposé', () => {
    const { container } = render(<VoteConfirmation data={data} lang="fr" shareText="x" t={makeT('fr').t} accent="#2244aa" />);
    const el = container.querySelector('.vc') as HTMLElement;
    expect(el.style.getPropertyValue('--vc-accent')).toBe('#2244aa');
    expect(el.style.getPropertyValue('--vc-on-accent')).toBe('#FFFFFF');
  });
  it('une couleur trop claire garde un titre lisible ; une valeur invalide revient au défaut', () => {
    expect((confirmationVars('#ffee88') as Record<string, string>)['--vc-ink']).toBe('#17171B');
    expect((confirmationVars('#ffee88') as Record<string, string>)['--vc-on-accent']).toBe('#111111');
    expect((confirmationVars('red; x') as Record<string, string>)['--vc-accent']).toBe('#17704A');
  });
});
