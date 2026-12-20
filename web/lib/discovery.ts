import 'server-only';
import { apiBaseUrl } from './api-url';

/** Phase 7 — lecture côté serveur des données publiques de découverte (API réelle, jamais de données figées). */
const API = apiBaseUrl();

export type EventPhase = 'live' | 'upcoming' | 'paused' | 'ended';
export interface EventSummary {
  /** Absent = ancienne API : événement avec vote. */
  mode?: 'voting' | 'ticketing_only';
  /** Billetterie seule : date, heure et ville de l'événement. */
  eventDate?: { date: string | null; startTime: string | null; city: string | null } | null;
  slug: string; name: string; organizerName: string | null;
  eventType: { code: string; label: string; participantLabel: string; participantLabelPlural: string };
  category: { code: string; label: string } | null;
  status: 'active' | 'paused' | 'closed'; phase: EventPhase;
  /** Événement annulé par l'organisateur (041). */
  cancelled?: boolean;
  tagline: string | null; location: string | null; bannerKey: string | null; primaryColor: string | null;
  voting: { voteType: 'free' | 'paid' | 'mixed'; votePriceXaf: number; startsAt: string | null; endsAt: string | null } | null;
  participantsCount: number; totalVotes: number | null; ticketing: { open?: boolean; fromXaf: number | null } | null;
}
export interface EventList { events: EventSummary[]; total: number; page: number; limit: number; pages: number }
export interface Catalog {
  categories: { code: string; label: string; eventsCount: number }[];
  eventTypes: { code: string; label: string; description: string | null; participantLabelPlural: string; modules: string[]; optionalModules: string[]; eventsCount: number }[];
  totals: { events: number; activeEvents: number; participants: number };
  pricing: { voteCommissionBps: number; ticketCommissionBps: number; minPayoutXaf?: number };
}
export type Filters = { q?: string; category?: string; type?: string; status?: string; format?: string; sort?: string; page?: number; limit?: number };

export async function listEvents(f: Filters = {}): Promise<EventList> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '' && v !== null) qs.set(k, String(v));
  const res = await fetch(`${API}/public/events?${qs}`, { next: { revalidate: 30 } });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return (await res.json()) as EventList;
}

export async function getCatalog(): Promise<Catalog> {
  const res = await fetch(`${API}/public/catalog`, { next: { revalidate: 60 } });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return (await res.json()) as Catalog;
}

/** Normalise les paramètres d'URL de la page « Découvrir » (valeurs inconnues ignorées). */
export function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const one = (k: string) => { const v = sp[k]; return (Array.isArray(v) ? v[0] : v)?.trim() || undefined; };
  const status = one('status');
  const sort = one('sort');
  const format = one('format');
  const page = Number(one('page'));
  return {
    q: one('q')?.slice(0, 80),
    category: /^[a-z][a-z0-9_]{1,39}$/.test(one('category') ?? '') ? one('category') : undefined,
    type: /^[a-z][a-z0-9_]{2,39}$/.test(one('type') ?? '') ? one('type') : undefined,
    status: status && ['live', 'upcoming', 'ended'].includes(status) ? status : undefined,
    format: format && ['votes', 'billetterie'].includes(format) ? format : undefined,
    sort: sort && ['popular', 'recent', 'ending'].includes(sort) ? sort : undefined,
    page: Number.isInteger(page) && page > 1 ? Math.min(page, 500) : undefined,
  };
}
