// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';
import InstallApp from '../components/pwa/InstallApp';
import PwaRuntime from '../components/pwa/PwaRuntime';
import manifest from '../app/manifest';
import { isPlatformHost } from '../lib/pwa';
import { middleware } from '../middleware';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); window.__votallyInstall = null; });

/** Charge le vrai public/sw.js avec un faux navigateur. */
function worker(fetchImpl: () => Promise<unknown>) {
  const handlers: Record<string, (e: any) => void> = {};
  const added: string[] = []; const put = vi.fn();
  const caches = { open: async () => ({ add: async (r: { url: string }) => { added.push(r.url); }, put }), keys: async () => [], delete: vi.fn(), match: async (u: string) => `cache:${u}` };
  const self = { addEventListener: (t: string, h: (e: any) => void) => { handlers[t] = h; }, skipWaiting: async () => {}, clients: { claim: async () => {} }, registration: {} };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, caches, URL, Response, fetch: fetchImpl, Request: class { constructor(public url: string) {} } });
  const open = (url: string, mode = 'navigate', method = 'GET') => {
    let answer: Promise<unknown> | undefined;
    handlers.fetch!({ request: { url: `https://votally.com${url}`, mode, method }, preloadResponse: Promise.resolve(undefined), respondWith: (r: Promise<unknown>) => { answer = r; } });
    return answer;
  };
  return { handlers, added, put, open };
}

it('le service worker ne garde que la page hors connexion', async () => {
  const w = worker(async () => 'réseau');
  let done: Promise<unknown> | undefined;
  w.handlers.install!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
  await done;
  expect(w.added).toEqual(['/offline.html']);
  expect(await w.open('/miss-demo/classement')).toBe('réseau');
  expect(w.put).not.toHaveBeenCalled();
});

it('le service worker ne touche ni à l’API, ni aux envois, ni aux fichiers', () => {
  const w = worker(async () => 'réseau');
  expect(w.open('/api/public/contests/x/results', 'cors')).toBeUndefined();
  expect(w.open('/api/public/ticket-orders/x/pdf')).toBeUndefined();
  expect(w.open('/miss-demo', 'navigate', 'POST')).toBeUndefined();
  expect(w.open('/_next/static/a.js', 'no-cors')).toBeUndefined();
});

it('sans réseau, une page donne la page hors connexion', async () => {
  const w = worker(async () => { throw new TypeError('Failed to fetch'); });
  expect(await w.open('/paiement/retour')).toBe('cache:/offline.html');
});

it('le manifeste a les icônes demandées par Android', () => {
  const m = manifest();
  expect(m.display).toBe('standalone');
  expect(m.icons!.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
});

it('un mini-site sur son sous-domaine ne propose pas l’application VOTALLY', async () => {
  vi.stubEnv('NEXT_PUBLIC_ROOT_DOMAIN', 'votally.com');
  expect([isPlatformHost('votally.com'), isPlatformHost('www.votally.com'), isPlatformHost('miss.votally.com'), isPlatformHost('miss.cm')]).toEqual([true, true, false, false]);
  const get = (host: string, path: string) => middleware(new NextRequest(`https://${host}${path}`, { headers: { host } }));
  expect((await get('miss.votally.com', '/sw.js')).status).toBe(404);
  expect((await get('miss.votally.com', '/')).headers.get('x-middleware-rewrite')).toContain('/miss');
  expect((await get('votally.com', '/sw.js')).status).toBe(200);
});

it('le bouton apparaît quand le navigateur le permet et ouvre sa demande une seule fois', async () => {
  render(<InstallApp />);
  expect(screen.queryByRole('button')).toBeNull();
  const prompt = vi.fn(async () => {});
  act(() => { window.__votallyInstall = Object.assign(new Event('x'), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' as const }) }); window.dispatchEvent(new Event('votally-install')); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Installer l’application/ })); });
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button')).toBeNull();
});

it('un bandeau prévient quand la connexion est perdue, puis disparaît', () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  render(<PwaRuntime />);
  expect(screen.queryByRole('status')).toBeNull();
  online.mockReturnValue(false); act(() => { window.dispatchEvent(new Event('offline')); });
  expect(screen.getByRole('status').textContent).toContain('hors connexion');
  online.mockReturnValue(true); act(() => { window.dispatchEvent(new Event('online')); });
  expect(screen.queryByRole('status')).toBeNull();
});
