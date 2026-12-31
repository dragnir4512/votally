// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Results from '../components/Results';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** votes déjà triés ; le rang est calculé comme la base : deux scores égaux partagent le même rang. */
async function board(votes: number[]) {
  const results = votes.map((v, i) => ({ candidateId: `c${i}`, number: i + 1, name: `Candidat-${i + 1}`, imageKey: null, validVotes: v, percent: 0, rank: votes.indexOf(v) + 1 }));
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ results, totalVotes: votes.reduce((a, b) => a + b, 0), status: 'active' }))));
  const { container, findByLabelText } = render(<Results slug="x" realtime t={((k: string) => k) as never} err={(() => '') as never} />);
  await findByLabelText('Podium des trois premiers candidats');
  return {
    podium: [...container.querySelectorAll('article')].map((a) => `${a.querySelector('.results-podium-name')!.textContent} ${a.querySelector('.results-podium-label')!.textContent}`),
    list: [...container.querySelectorAll('.results-row')].map((r) => `${r.querySelector('.results-row-rank')!.textContent} ${r.querySelector('strong')!.textContent}`),
  };
}

it('deux premiers à égalité : les deux sont sur le podium', async () => {
  expect(await board([5, 5, 2])).toEqual({ podium: ['Candidat-1 PREMIÈRE PLACE · EX ÆQUO', 'Candidat-2 PREMIÈRE PLACE · EX ÆQUO', 'Candidat-3 TROISIÈME PLACE'], list: [] });
});

it('égalité à cheval sur la troisième place : personne ne disparaît', async () => {
  expect(await board([9, 4, 3, 3, 1])).toEqual({
    podium: ['Candidat-1 PREMIÈRE PLACE', 'Candidat-2 DEUXIÈME PLACE', 'Candidat-3 TROISIÈME PLACE · EX ÆQUO'], list: ['3 Candidat-4', '5 Candidat-5'] });
});

it('les candidats sans vote restent visibles dans la liste, pas sur le podium', async () => {
  expect(await board([1, 0, 0])).toEqual({ podium: ['Candidat-1 PREMIÈRE PLACE'], list: ['2 Candidat-2', '2 Candidat-3'] });
});
