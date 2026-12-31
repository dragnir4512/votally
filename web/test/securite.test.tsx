// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PrivateNotice from '../components/PrivateNotice';
import ContactChannels from '../components/creator/ContactChannels';
// @ts-expect-error fichier de configuration sans déclaration de types
import nextConfig from '../next.config.mjs';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('changer une coordonnée demande le mot de passe actuel', async () => {
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.body) sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(url.endsWith('/challenge') ? { challenge: 'c', message: 'Code envoyé' } : { contacts: { email: 'a@b.cm', emailVerified: true, phone: null, phoneVerified: false } }));
  }));
  render(<ContactChannels />);
  fireEvent.change(await screen.findByLabelText('Numéro de téléphone'), { target: { value: '670000000' } });
  const button = screen.getByRole('button', { name: /Recevoir un code/ }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Mot de passe actuel'), { target: { value: 'Motdepasse1' } });
  fireEvent.click(button);
  await waitFor(() => expect(sent).toEqual([{ channel: 'sms', target: '670000000', currentPassword: 'Motdepasse1' }]));
});

it('toutes les pages ont une politique de sécurité du contenu', async () => {
  const headers = (await (nextConfig as any).headers())[0];
  expect(headers.source).toBe('/:path*');
  const csp = headers.headers.find((h: any) => h.key === 'Content-Security-Policy').value as string;
  for (const rule of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'"]) expect(csp).toContain(rule);
  expect(csp).not.toMatch(/script-src[^;]*(https:|\*)/);
});

it('événement privé : mauvais mot de passe signalé, bon mot de passe ouvre la page', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => JSON.parse(String(init?.body)).password === 'bon'
    ? new Response('{"ok":true}') : new Response(JSON.stringify({ error: { code: 'event_password_invalid', message: 'Mot de passe incorrect' } }), { status: 403 })));
  render(<PrivateNotice slug="gala" />);
  const field = screen.getByLabelText('Mot de passe');
  fireEvent.change(field, { target: { value: 'faux' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrer' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Mot de passe incorrect');
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: 'bon' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Entrer' }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
});
