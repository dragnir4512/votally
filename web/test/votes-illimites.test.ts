import { describe, expect, it } from 'vitest';
import { buildPayload, emptyForm, formFromContest, UNLIMITED, type MyContest } from '../lib/creator';

// Option « Illimité » (accord du 20/12/2026) : null pour l'API, et seulement en vote 100 % gratuit.
describe('votes gratuits illimités dans le formulaire', () => {
  it('vote gratuit + illimité : envoie null', () => {
    expect(buildPayload({ ...emptyForm, voteType: 'free', freeVotesPerPeriod: UNLIMITED }, { locked: false }).freeVotesPerPeriod).toBeNull();
  });
  it('vote mixte : jamais illimité (retour à 1 par période)', () => {
    expect(buildPayload({ ...emptyForm, voteType: 'mixed', freeVotesPerPeriod: UNLIMITED }, { locked: false }).freeVotesPerPeriod).toBe(1);
  });
  it('un événement illimité se relit comme « Illimité »', () => {
    const c = { freeVotesPerPeriod: null, freeVotePeriodHours: 24, voteType: 'free', maxChoicesPerVote: 1, votePriceXaf: 0, visibility: 'public', resultsDisplay: 'realtime', defaultLocale: 'fr', name: 'X' } as unknown as MyContest;
    expect(formFromContest(c).freeVotesPerPeriod).toBe(UNLIMITED);
  });
});
