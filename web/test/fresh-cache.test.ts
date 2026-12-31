import { afterEach, expect, it, vi } from 'vitest';
import { freshGet } from '../lib/fresh-cache';

afterEach(() => vi.unstubAllGlobals());
const api = (...replies: [number, unknown][]) => {
  const f = vi.fn(async () => { const [status, body] = replies.length > 1 ? replies.shift()! : replies[0]!; return new Response(JSON.stringify(body), { status }); });
  vi.stubGlobal('fetch', f);
  return f;
};

it('événement rendu privé : la page publique gardée en mémoire n’est plus jamais servie après son délai', async () => {
  const f = api([200, { nom: 'Gala' }], [401, {}]);
  expect((await freshGet('u/prive', 10_000, 0)).json()).toEqual({ nom: 'Gala' });
  expect((await freshGet('u/prive', 10_000, 9_999)).ok).toBe(true);
  expect(f).toHaveBeenCalledTimes(1);
  for (const t of [10_000, 10_001, 99_999]) expect((await freshGet('u/prive', 10_000, t)).status).toBe(401);
});

it('un refus n’est pas gardé : la page revient dès que l’événement est de nouveau public', async () => {
  api([404, {}], [200, { ok: 1 }]);
  expect((await freshGet('u/retour', 10_000, 0)).status).toBe(404);
  expect((await freshGet('u/retour', 10_000, 1)).status).toBe(200);
});

it('visites simultanées : un seul appel à l’API, sans objet partagé', async () => {
  const f = api([200, { liste: [1] }]);
  const [a, b] = await Promise.all([freshGet('u/foule', 10_000, 0), freshGet('u/foule', 10_000, 0)]);
  expect(f).toHaveBeenCalledTimes(1);
  (a.json() as { liste: number[] }).liste.push(2);
  expect(b.json()).toEqual({ liste: [1] });
});
