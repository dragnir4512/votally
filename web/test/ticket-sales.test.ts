import { describe, expect, it } from 'vitest';
import { ticketSalesOpen } from '../lib/types';

describe('ticketSalesOpen (audit points 5, 6, 8)', () => {
  it('suit l’état calculé par l’API quand il est fourni', () => {
    expect(ticketSalesOpen({ ticketSalesState: 'open', status: 'closed', ticketingEnabled: true })).toBe(true);    // votes clos, billets en vente
    expect(ticketSalesOpen({ ticketSalesState: 'ended', status: 'active', ticketingEnabled: true })).toBe(false);
    expect(ticketSalesOpen({ ticketSalesState: 'cancelled', status: 'closed', ticketingEnabled: true })).toBe(false);
  });
  it('ancienne API : billetterie activée et événement actif', () => {
    expect(ticketSalesOpen({ status: 'active', ticketingEnabled: true })).toBe(true);
    expect(ticketSalesOpen({ status: 'paused', ticketingEnabled: true })).toBe(false);
    expect(ticketSalesOpen({ status: 'active', ticketingEnabled: false })).toBe(false);
  });
});
