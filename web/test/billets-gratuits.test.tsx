// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TicketSheet from '../components/TicketSheet';

// Audit du 20/12, point 7 : un billet à 0 FCFA se réserve sans moyen de paiement.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Billets gratuits', () => {
  it('ni moyen de paiement ni page de paiement : la réservation affiche les billets', async () => {
    const calls: { url: string; body: any }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const json = url.endsWith('/ticket-types') ? { ticketTypes: [{ id: 't1', name: 'Entrée libre', description: null, priceXaf: 0, remaining: null, salesState: 'on_sale' }], codeAccepted: null }
        : url.endsWith('/ticket-quote') ? { subtotalXaf: 0, feeXaf: 0, totalXaf: 0 }
          : url.endsWith('/ticket-orders') ? { reference: 'TK-1', status: 'confirmed', totalXaf: 0, authorizationUrl: null }
            : { order: { reference: 'TK-1', status: 'confirmed', totalXaf: 0 }, tickets: [{ ticketCode: 'VTL-ABC', ticketType: 'Entrée libre', qrPayload: 'x', status: 'valid' }] };
      return new Response(JSON.stringify(json), { status: 200 });
    }));
    render(<TicketSheet slug="gala" />);
    fireEvent.click(await screen.findByRole('button', { name: /Acheter un billet/ }));
    expect(screen.getByText('Gratuit')).toBeTruthy();
    expect(screen.queryByText('Moyen de paiement')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+' }));
    fireEvent.change(screen.getByPlaceholderText('Nom complet'), { target: { value: 'Awa' } });
    fireEvent.change(screen.getByPlaceholderText('6XX XXX XXX'), { target: { value: '670000001' } });
    const go = await screen.findByRole('button', { name: 'Obtenir mes billets gratuits' }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    expect(await screen.findByText('Réservation confirmée')).toBeTruthy();
    expect(await screen.findByText('VTL-ABC')).toBeTruthy();
    expect(calls.find((c) => c.url.endsWith('/ticket-orders'))!.body).not.toHaveProperty('method');
  });
});
