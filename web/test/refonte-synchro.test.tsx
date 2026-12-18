// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsTab from '../components/creator/SettingsTab';
import type { MyContest } from '../lib/creator';

// Refonte (capture 20) : « Informations générales » et l'éditeur du mini-site partagent les mêmes données.

const contest = (over: Partial<MyContest> = {}): MyContest => ({
  id: 'c1', name: 'Miss Test', slug: 'miss-test', description: null, rules: 'Règlement', organizerName: null, status: 'draft', voteType: 'paid', votePriceXaf: 100,
  startsAt: null, endsAt: null, visibility: 'public', hasPassword: false, resultsDisplay: 'realtime', maxChoicesPerVote: 2, freeVotesPerPeriod: 1,
  freeVotePeriodHours: 24, defaultLocale: 'fr', theme: { primaryColor: '#1e7a46', logoKey: 'a'.repeat(32) + '.webp' }, ...over });

let calls: string[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`);
    return new Response(JSON.stringify({ eventTypes: [], categories: [] }), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Informations générales', () => {
  it('sans mini-site : la couleur et le modèle restent modifiables ici', () => {
    render(<SettingsTab contest={contest()} canEdit isOwner reload={async () => {}} />);
    expect(screen.getByText('Modèle visuel')).toBeTruthy();
    expect(screen.queryByText('Modifier dans l’éditeur')).toBeNull();
  });

  it('avec un mini-site : couleur en lecture seule avec lien vers l’éditeur, note de partage', () => {
    render(<SettingsTab contest={contest({ siteDraftVersion: 3 })} canEdit isOwner reload={async () => {}} />);
    expect(screen.queryByText('Modèle visuel')).toBeNull();
    expect(screen.getByText('#1E7A46 · définie dans le mini-site')).toBeTruthy();
    expect(screen.getByText('Modifier dans l’éditeur').getAttribute('href')).toBe('/espace/c1/site');
    expect(screen.getByText(/partagés avec le mini-site/)).toBeTruthy();
  });

  it('retirer le logo demande confirmation puis appelle la route de l’événement', async () => {
    const reload = vi.fn(async () => {});
    render(<SettingsTab contest={contest()} canEdit isOwner reload={reload} />);
    fireEvent.click(screen.getAllByText('Retirer')[0]);
    const dialog = await screen.findByRole('alertdialog');
    expect(calls).not.toContain('DELETE /contests/c1/logo');
    fireEvent.click(within(dialog).getByText('Retirer'));
    await waitFor(() => expect(calls).toContain('DELETE /contests/c1/logo'));
    expect(reload).toHaveBeenCalled();
  });
});
