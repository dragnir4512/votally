// @vitest-environment jsdom
import { cleanup, within, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PayoutDestinations from '../components/creator/PayoutDestinations';
import { PasswordField } from '../components/ui/Forms';
import { passwordValid, PASSWORD_MIN_LENGTH } from '../lib/password';
import { formatWait } from '../lib/useCooldown';
import Inscription from '../app/inscription/page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

type Call = { key: string; body: unknown };
let routes: Record<string, (body: any) => { status?: number; json?: unknown; headers?: Record<string, string> }>; let calls: Call[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    calls.push({ key, body });
    const h = routes[key];
    if (!h) return new Response(JSON.stringify({ error: { code: 'nf', message: `route non simulée : ${key}` } }), { status: 404 });
    const r = h(body);
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200, headers: r.headers });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Mot de passe (8 caractères) et délais', () => {
  it('applique la règle de 8 caractères avec minuscule, majuscule et chiffre', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(passwordValid('Abcdef12')).toBe(true);
    expect(passwordValid('Abcde12')).toBe(false);
    expect(passwordValid('abcdef12')).toBe(false);
    render(<PasswordField value="Abcdef12" onChange={() => undefined} />);
    expect(document.querySelectorAll('.vt-password-rules li.is-ok')).toHaveLength(4);
  });
  it('formate les délais de façon lisible', () => {
    expect(formatWait(42)).toBe('42 s');
    expect(formatWait(65)).toBe('1 min 05');
    expect(formatWait(3600)).toBe('1 h 00');
  });
  it('inscription : limite atteinte -> compte à rebours, bouton désactivé puis réactivé à la fin du délai', async () => {
    routes = { 'POST /auth/register': () => ({ status: 429, json: { error: { code: 'rate_limited', message: 'Trop de tentatives. Réessaie dans 1 min.', retryAfter: 1 } }, headers: { 'retry-after': '1' } }) };
    render(<Inscription />);
    fireEvent.change(screen.getByLabelText('Nom complet'), { target: { value: 'Awa' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'awa@test.cm' } });
    fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'Abcdef12' } });
    fireEvent.click(screen.getByRole('checkbox'));
    const submit = screen.getByRole('button', { name: 'Recevoir mon code' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    fireEvent.submit(submit.closest('form')!);
    await screen.findByText(/Trop de tentatives d’inscription/);
    const waiting = screen.getByRole('button', { name: /Réessayer dans/ }) as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);
    await waitFor(() => expect((screen.getByRole('button', { name: 'Recevoir mon code' }) as HTMLButtonElement).disabled).toBe(false), { timeout: 2500 });
  });
});

describe('Numéros de retrait', () => {
  it('affiche les statuts, vérifie un numéro par code et demande confirmation avant une modification', async () => {
    let verified = false;
    routes = {
      'GET /me/payout-destinations': () => ({ json: { destinations: [{ id: 'd1', slot: 'primary', method: 'mtn_momo', phoneMasked: '+237** *** *56', accountName: 'Awa', verified }] } }),
      'POST /me/payout-destinations/primary/challenge': () => ({ json: { challenge: 'ch', devCode: '123456', retryAfter: 60, phoneMasked: '+237** *** *56' } }),
      'POST /me/payout-destinations/primary/verify': (b) => { verified = b.code === '123456'; return { json: { destination: {} } }; },
      'PUT /me/payout-destinations/primary': () => ({ json: { destination: {} } }),
    };
    render(<PayoutDestinations />);
    expect(await screen.findByText('En attente de vérification')).toBeTruthy();
    expect(screen.getByText('Numéro secondaire')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Vérifier ce numéro/ }));
    await screen.findByText(/Mode développement : code 123456/);
    expect(screen.getByRole('button', { name: /Renvoyer \(/ })).toBeTruthy();                 // compte à rebours actif
    fireEvent.change(screen.getByLabelText('Code reçu par SMS'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Valider le code/ }));
    expect(await screen.findByText('Vérifié')).toBeTruthy();
    // Modification : confirmation obligatoire, annulable.
    fireEvent.click(screen.getByRole('button', { name: /Modifier/ }));
    fireEvent.change(screen.getByPlaceholderText('6XX XXX XXX'), { target: { value: '699111222' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    expect(calls.some((c) => c.key === 'PUT /me/payout-destinations/primary')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier le numéro' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'PUT /me/payout-destinations/primary')?.body).toEqual({ method: 'mtn_momo', phone: '699111222' }));
  });
});

describe('Conditions financières à la création', () => {
  it('affiche les taux réels lus dans l’API, dans une section dédiée', async () => {
    const CommissionTerms = (await import('../components/creator/CommissionTerms')).default;
    routes = { 'GET /public/catalog': () => ({ json: { pricing: { voteCommissionBps: 800, ticketCommissionBps: 500, minPayoutXaf: 5000 } } }) };
    render(<CommissionTerms />);
    expect(screen.getByText('Conditions financières')).toBeTruthy();
    expect(await screen.findByText('Commission de 8 % du prix des votes')).toBeTruthy();
    expect(screen.getByText('Commission de 5 % du prix des billets')).toBeTruthy();
  });
});
