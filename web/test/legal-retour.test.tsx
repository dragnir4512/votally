// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let search = new URLSearchParams();
vi.mock('next/navigation', () => ({ useSearchParams: () => search, usePathname: () => '/', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import RetourPaiementClient from '../app/paiement/retour/RetourPaiementClient';
import ConditionsPage from '../app/legal/conditions/page';
import ConfidentialitePage from '../app/legal/confidentialite/page';
import { platformHref } from '../lib/legal';

let routes: Record<string, () => { status?: number; json?: unknown }>;
let calls: string[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
    calls.push(key);
    const h = routes[key];
    if (!h) return new Response(JSON.stringify({ error: { code: 'nf', message: key } }), { status: 404 });
    const r = h();
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const voteOrder = (status: string) => ({ order: { reference: 'VT-ABC', status, contestName: 'CARAVANE', slug: 'caravane', totalXaf: 12300 } });

describe('Retour de paiement', () => {
  it('prestataire lent : pas d’erreur affichée, suivi qui continue, statut lisible', async () => {
    search = new URLSearchParams('order=VT-ABC');
    routes = {
      'GET /public/orders/VT-ABC': () => ({ json: voteOrder('pending') }),
      'POST /public/orders/VT-ABC/verify': () => ({ status: 502, json: { error: { code: 'provider_unavailable', message: 'x' } } }),
    };
    render(<RetourPaiementClient />);
    await screen.findByText('Vérification du paiement');
    await screen.findByText(/répond lentement/);
    expect(screen.getByText('En attente de confirmation')).toBeTruthy();
    expect(screen.queryByText(/impossible/)).toBeNull();
    expect(calls.some((c) => c.includes('ticket-orders'))).toBe(false);   // une référence VT- n'interroge jamais la billetterie
  });

  it('paiement confirmé après « Vérifier maintenant »', async () => {
    search = new URLSearchParams('order=VT-ABC');
    let status = 'pending';
    routes = {
      'GET /public/orders/VT-ABC': () => ({ json: voteOrder(status) }),
      'POST /public/orders/VT-ABC/verify': () => { status = 'confirmed'; return { json: voteOrder('confirmed') }; },
    };
    render(<RetourPaiementClient />);
    await screen.findByText('Paiement confirmé', {}, { timeout: 3000 }).catch(async () => {
      fireEvent.click(await screen.findByText('Vérifier maintenant'));
      await screen.findByText('Paiement confirmé');
    });
    expect(screen.getByText('Payé')).toBeTruthy();
    // Payé chez le prestataire mais votes pas encore comptés : pas encore d'écran « Vote enregistré ».
    expect(screen.getByText(/Nous comptabilisons tes votes/)).toBeTruthy();
    expect(screen.queryByText('Vote enregistré')).toBeNull();
  });

  it('carte : écran « Vote enregistré » une fois le paiement confirmé ET les votes comptés', async () => {
    search = new URLSearchParams('order=VT-ABC');
    routes = {
      'GET /public/orders/VT-ABC': () => ({ json: { ...voteOrder('confirmed'), confirmation: {
        counted: true, votesAdded: 7, showCounts: true, resultsVisible: true, items: [
          { candidateId: 'a', number: 3, name: 'Bella Ngo', kind: 'candidate', votesAdded: 5, before: 40, after: 45 },
          { candidateId: 'b', number: 1, name: 'Les Lions', kind: 'team', votesAdded: 2, before: 0, after: 2 }] } } }),
    };
    render(<RetourPaiementClient />);
    await screen.findByText('Vote enregistré');
    expect(screen.getByRole('heading', { name: 'Merci pour tes votes !' })).toBeTruthy();
    expect(screen.getByText('+7 votes')).toBeTruthy();
    expect(screen.getByText(/#3 Bella Ngo/)).toBeTruthy();
    expect(screen.getByText('45')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Voir le classement/ }).getAttribute('href')).toBe('/caravane/classement');
    expect(screen.getByRole('link', { name: /Retourner à l’événement/ }).getAttribute('href')).toBe('/caravane');
  });

  it('résultats masqués : pas de chiffres ni de bouton classement', async () => {
    search = new URLSearchParams('order=VT-ABC');
    routes = {
      'GET /public/orders/VT-ABC': () => ({ json: { ...voteOrder('confirmed'), confirmation: {
        counted: true, votesAdded: 1, showCounts: false, resultsVisible: false,
        items: [{ candidateId: 'a', number: 2, name: 'Les Lions FC', kind: 'team', votesAdded: 1 }] } } }),
    };
    render(<RetourPaiementClient />);
    await screen.findByText('Vote enregistré');
    expect(screen.getByRole('heading', { name: 'Merci pour Les Lions FC !' })).toBeTruthy();   // une équipe : nom complet
    expect(screen.getByText('+1 vote')).toBeTruthy();
    expect(screen.queryByText('Avant')).toBeNull();
    expect(screen.queryByRole('link', { name: /Voir le classement/ })).toBeNull();
    expect(screen.getByText(/publié par l’organisateur/)).toBeTruthy();
  });

  it('billet : la référence TK- interroge la billetterie et propose les billets', async () => {
    search = new URLSearchParams('order=TK-XYZ');
    routes = { 'GET /public/ticket-orders/TK-XYZ': () => ({ json: { order: { reference: 'TK-XYZ', status: 'confirmed', contestName: 'Gala', slug: 'gala', totalXaf: 5150 }, tickets: [] } }) };
    render(<RetourPaiementClient />);
    await screen.findByText('Paiement confirmé');
    expect(screen.getByText('Afficher mes billets').getAttribute('href')).toBe('/paiement/billets/TK-XYZ');
    expect(calls.some((c) => c.startsWith('GET /public/orders/'))).toBe(false);
  });

  it('commande expirée : échec clair, aucun bouton de vérification', async () => {
    search = new URLSearchParams('order=TK-OLD');
    routes = { 'GET /public/ticket-orders/TK-OLD': () => ({ json: { order: { reference: 'TK-OLD', status: 'expired', contestName: 'Gala', slug: 'gala' }, tickets: [] } }) };
    render(<RetourPaiementClient />);
    await screen.findByText('Paiement non abouti');
    expect(screen.queryByText('Vérifier maintenant')).toBeNull();
  });
});

describe('Pages légales', () => {
  it('conditions : commissions, frais et remboursements présents ; valeurs à compléter signalées', () => {
    const { container } = render(<ConditionsPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Conditions générales d’utilisation' })).toBeTruthy();
    expect(container.textContent).toContain('8 %');
    expect(container.textContent).toContain('5 %');
    expect(container.querySelector('#remboursements')).toBeTruthy();
    expect(container.querySelectorAll('mark.lg-todo').length).toBeGreaterThan(0);
  });
  it('confidentialité : données de carte jamais conservées, cookies sans publicité', () => {
    const { container } = render(<ConfidentialitePage />);
    expect(container.textContent).toContain('VOTALLY n’y a jamais accès');
    expect(container.textContent).toContain('ni cookie publicitaire');
  });
  it('liens légaux absolus depuis un mini-site en sous-domaine', () => {
    vi.stubEnv('NEXT_PUBLIC_ROOT_DOMAIN', 'votally.com');
    expect(platformHref('/legal/conditions')).toBe('https://votally.com/legal/conditions');
    vi.stubEnv('NEXT_PUBLIC_SUBDOMAINS', '0');
    expect(platformHref('/legal/conditions')).toBe('/legal/conditions');
    vi.unstubAllEnvs();
  });
});
