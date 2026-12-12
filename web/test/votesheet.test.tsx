// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VoteSheet from '../components/VoteSheet';
import { makeT } from '../lib/i18n';
import type { Candidate, ContestPublic, Pack } from '../lib/types';

const contest = (over: Partial<ContestPublic> = {}): ContestPublic => ({
  id: 'c1', name: 'Miss Test', slug: 'x', description: null, rules: null, organizerName: null, status: 'active', voteType: 'paid', votePriceXaf: 100,
  currency: 'XAF', startsAt: null, endsAt: null, maxChoicesPerVote: 2, freeVotesPerPeriod: 1, freeVotePeriodHours: 24, resultsDisplay: 'realtime',
  defaultLocale: 'fr', theme: {}, bannerKey: null, siteContent: {}, ...over });
const cands: Candidate[] = [
  { id: 'a', number: 1, name: 'Alice', description: null, imageKey: null },
  { id: 'b', number: 2, name: 'Bella', description: null, imageKey: null }];
const packs: Pack[] = [{ id: 'p10', label: null, votesCount: 10, priceXaf: 900 }];

type Handler = (body: any) => { status?: number; json: unknown };
let routes: Record<string, Handler>; let calls: { url: string; body: any; headers: any }[];

beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body, headers: init?.headers });
    const key = Object.keys(routes).find((k) => url.endsWith(k));
    if (!key) return new Response(JSON.stringify({ error: { code: 'nf', message: 'nf' } }), { status: 404 });
    const r = routes[key]!(body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const sheet = (c: ContestPublic, sel = cands.slice(0, 1)) =>
  render(<VoteSheet contest={c} packs={packs} selected={sel} lang="fr" tt={makeT('fr')} shareUrl="https://x.votally.com" onClose={() => undefined} />);

describe('VoteSheet — vote gratuit', () => {
  it('envoie directement le vote avec le numéro, sans SMS ni OTP', async () => {
    routes = {
      '/votes/free': () => ({ status: 201, json: { reference: 'VT-FREE', votes: 1, status: 'confirmed' } }),
    };
    sheet(contest({ voteType: 'free', votePriceXaf: 0 }));
    const confirm = screen.getByRole('button', { name: 'Confirmer mon vote' });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '12' } });
    expect(screen.getByText(/Numéro invalide/)).toBeTruthy();
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '690000000' } });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(confirm);
    await screen.findByText(/Merci, ton vote est enregistré/);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('/votes/free');
    expect(calls[0]!.body).toMatchObject({ phone: '690000000', choices: [{ candidateId: 'a', quantity: 1 }], locale: 'fr' });
    expect(calls[0]!.body.code).toBeUndefined();
  });

  it('affiche une erreur traduite si le vote gratuit est refusé par l\'API', async () => {
    routes = { '/votes/free': () => ({ status: 429, json: { error: { code: 'rate_limited', message: 'Trop de requêtes' } } }) };
    sheet(contest({ voteType: 'free' }));
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '690000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer mon vote' }));
    await screen.findByText('Trop de tentatives. Réessaie dans un instant.');
  });

  it('limite les choix selon maxChoicesPerVote, indépendamment du quota gratuit par période', () => {
    routes = {};
    sheet(contest({ voteType: 'free', freeVotesPerPeriod: 5, maxChoicesPerVote: 1 }), cands);
    expect(screen.getByText(/tu peux voter pour 1 candidat\(s\) à la fois/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '690000000' } });
    expect((screen.getByRole('button', { name: 'Confirmer mon vote' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('autorise plusieurs choix si maxChoicesPerVote le permet même avec un quota périodique de un', () => {
    routes = {};
    sheet(contest({ voteType: 'free', votePriceXaf: 0, freeVotesPerPeriod: 1, maxChoicesPerVote: 2 }), cands);
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '690000000' } });
    expect(screen.queryByText(/tu peux voter pour/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Confirmer mon vote' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('VoteSheet — vote payant', () => {
  it('devis -> paiement -> attente -> confirmation par interrogation', async () => {
    let polls = 0;
    routes = {
      '/quote': (b) => ({ json: { votes: b.choices.reduce((s: number, c: any) => s + c.quantity, 0), subtotalXaf: 100, feeXaf: 3, totalXaf: 103 } }),
      '/orders': () => ({ status: 201, json: { reference: 'VT-PAY', status: 'pending', totalXaf: 103, expiresAt: new Date(Date.now() + 600_000).toISOString() } }),
      // 1er suivi : en attente ; 2e : payé mais votes pas encore comptés ; 3e : payé ET comptés.
      '/orders/VT-PAY': () => {
        polls++;
        if (polls < 2) return { json: { order: { status: 'pending' }, confirmation: null } };
        return { json: { order: { status: 'confirmed' }, confirmation: polls < 3 ? { counted: false, votesAdded: 1, showCounts: false, resultsVisible: true, items: [] }
          : { counted: true, votesAdded: 10, showCounts: true, resultsVisible: true,
            items: [{ candidateId: 'a', number: 1, name: "Amba'a Emmanuelle Jirisse", kind: 'candidate', votesAdded: 10, before: 1556, after: 1566 }] } } };
      },
    };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    sheet(contest());
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '677000111' } });
    fireEvent.change(screen.getByPlaceholderText('exemple@email.com'), { target: { value: 'votant@example.com' } });   // e-mail exigé avant paiement
    const pay = await screen.findByRole('button', { name: /Payer 103 FCFA/ });          // le total vient du devis serveur (jamais calculé ici)
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    fireEvent.click(pay);
    await screen.findByText('Valide le paiement sur ton téléphone');
    const order = calls.find((c) => c.url.endsWith('/orders') && c.body?.method)!;
    expect(order.body).toMatchObject({ method: 'mtn_momo', phone: '677000111', email: 'votant@example.com', choices: [{ candidateId: 'a', quantity: 1 }] });
    expect(order.body.total).toBeUndefined();                                              // aucun montant envoyé par le navigateur
    expect(String((order.headers as any)['Idempotency-Key']).length).toBeGreaterThan(20);
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });                  // 1er suivi : encore en attente
    expect(screen.queryByText(/Merci, ton vote/)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });                  // 2e suivi : payé, comptage en cours
    await screen.findByText('Paiement confirmé');
    expect(screen.queryByText('Vote enregistré')).toBeNull();                              // jamais avant le comptage des votes
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });                  // 3e suivi : votes comptés
    await screen.findByText('Vote enregistré');
    expect(screen.getByRole('heading', { name: "Merci pour Amba'a !" })).toBeTruthy();
    expect(screen.getByText(/ajoutés à Amba'a Emmanuelle Jirisse/)).toBeTruthy();
    expect(screen.getByText('+10 votes')).toBeTruthy();
    expect(screen.getByText('Avant')).toBeTruthy();
    expect(screen.getByText(/^1\D?556$/)).toBeTruthy();
    expect(screen.getByText(/^1\D?566$/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Voir le classement/ }).getAttribute('href')).toBe('/x/classement');
    expect(screen.getByText(/VT-PAY/)).toBeTruthy();
    // « Partager » : sans partage natif, ouvre les liens de partage (aucun bouton mort).
    fireEvent.click(screen.getByRole('button', { name: /Partager/ }));
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toContain(encodeURIComponent('https://x.votally.com'));
  });

  it('détecte Orange depuis le numéro et met à jour le canal de paiement', async () => {
    routes = { '/quote': (b) => ({ json: { votes: 1, subtotalXaf: 100, feeXaf: 3, totalXaf: 103 } }) };
    sheet(contest());
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '690000000' } });
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/quote')).at(-1)?.body.method).toBe('orange_money'));
    expect(screen.getByText(/Réseau détecté : Orange Money/)).toBeTruthy();
  });

  it('un pack est appliqué quand le total de votes correspond, et une commande échouée propose de réessayer', async () => {
    routes = {
      '/quote': (b) => ({ json: { votes: 10, subtotalXaf: b.packId ? 900 : 1000, feeXaf: 23, totalXaf: (b.packId ? 900 : 1000) + 23 } }),
      '/orders': () => ({ status: 201, json: { reference: 'VT-F2', status: 'pending', totalXaf: 923, expiresAt: new Date(Date.now() + 600_000).toISOString() } }),
      '/orders/VT-F2': () => ({ json: { order: { status: 'failed' } } }),
    };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    sheet(contest());
    fireEvent.click(screen.getByRole('button', { name: /10 votes/ }));                  // pack de 10 votes à 900 FCFA
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '690000000' } });
    fireEvent.change(screen.getByPlaceholderText('exemple@email.com'), { target: { value: 'votant@example.com' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(calls.filter((c) => c.url.endsWith('/quote')).at(-1)!.body).toMatchObject({ packId: 'p10', method: 'orange_money' });
    const pay = await screen.findByRole('button', { name: /Payer \d.*923 FCFA|Payer .*923/ });
    fireEvent.click(pay);                                                                  // carte : aucun numéro requis
    await screen.findByText('Valide le paiement sur ton téléphone');
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    await screen.findByText('Paiement non abouti');
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Payer/ })).toBeTruthy());
  });
});

describe('VoteSheet — carte bancaire (Mercy Pay)', () => {
  const quote = (totalXaf: number) => () => ({ json: { votes: 1, subtotalXaf: totalXaf - 3, feeXaf: 3, totalXaf } });
  const cardRadio = () => screen.getAllByRole('radio')[2] as HTMLInputElement;

  it('désactive la carte sous 2 000 FCFA et l’explique', async () => {
    routes = { '/quote': quote(103) };
    sheet(contest());
    await screen.findByRole('button', { name: /Payer 103 FCFA/ });
    expect(cardRadio().disabled).toBe(true);
    expect(screen.getByText(/Disponible à partir de 2.000 FCFA/)).toBeTruthy();
  });

  it('au-dessus du minimum : la carte est choisie, gardée malgré le numéro, et redirige vers la page Mercy Pay', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    routes = {
      '/quote': quote(2575),
      '/orders': () => ({ status: 201, json: { reference: 'VT-CARD', status: 'pending', totalXaf: 2575, expiresAt: new Date(Date.now() + 1_800_000).toISOString(), authorizationUrl: 'https://mercy-pay.com/paiement/cs_1' } }),
    };
    sheet(contest());
    await screen.findByRole('button', { name: /Payer 2.575 FCFA/ });
    expect(cardRadio().disabled).toBe(false);
    fireEvent.click(cardRadio());
    fireEvent.change(screen.getByPlaceholderText(/690 00 00 00/), { target: { value: '677000111' } });   // numéro MTN : la carte reste choisie
    expect(cardRadio().checked).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('exemple@email.com'), { target: { value: 'votant@example.com' } });
    fireEvent.click(await screen.findByRole('button', { name: /Payer 2.575 FCFA/ }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://mercy-pay.com/paiement/cs_1'));
    const order = calls.find((c) => c.url.endsWith('/orders'))!;
    expect(order.body).toMatchObject({ method: 'card', phone: '677000111', email: 'votant@example.com' });
  });
});
