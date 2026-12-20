export type Lang = 'fr' | 'en';

export interface ContestPublic {
  id: string; name: string; slug: string;
  description: string | null; rules: string | null; organizerName: string | null;
  status: 'active' | 'paused' | 'closed';
  voteType: 'free' | 'paid' | 'mixed'; votePriceXaf: number; currency: string;
  startsAt: string | null; endsAt: string | null;
  maxChoicesPerVote: number; freeVotesPerPeriod: number | null; freeVotePeriodHours: number;
  resultsDisplay: 'realtime' | 'on_close' | 'hidden';
  defaultLocale: Lang; theme: Record<string, unknown>; bannerKey: string | null; siteContent: Record<string, unknown>;
  /** Billetterie activée par l'organisateur (phase 4). Absent = ancienne API : considéré désactivé. */
  ticketingEnabled?: boolean;
  /** Format de l'événement : avec vote (historique, valeur par défaut) ou billetterie seule. */
  eventMode?: 'voting' | 'ticketing_only';
  /** État de la vente des billets calculé par l'API (041). Absent = ancienne API. */
  ticketSalesState?: TicketSalesState;
  /** Événement annulé par l'organisateur (041) : billets payés remboursés. */
  cancelledAt?: string | null; cancellationReason?: string | null;
}
export type TicketSalesState = 'open' | 'paused' | 'ended' | 'cancelled' | 'disabled' | 'draft';
/** Billets achetables maintenant ? Avec vote, la pause ou la clôture des votes n'arrête pas la vente. */
export function ticketSalesOpen(c: { ticketSalesState?: TicketSalesState; ticketingEnabled?: boolean; status?: string }): boolean {
  if (c.ticketSalesState) return c.ticketSalesState === 'open';
  return c.ticketingEnabled === true && c.status === 'active';
}
/** Date, heures et lieu de l'événement (réglages des billets). */
export interface EventInfo { date: string | null; startTime: string | null; doorsTime: string | null; venue: string | null; city: string | null; practicalInfo: string | null; instructions: string | null }
export interface Candidate { id: string; number: number; name: string; description: string | null; imageKey: string | null; kind?: string; kindLabel?: string | null; categoryId?: string | null; profile?: Record<string, unknown> | null }
export interface Pack { id: string; label: string | null; votesCount: number; priceXaf: number }
export interface EventTypeInfo { code: string; label: string; participantLabel: string; participantLabelPlural: string;
  /** 036 : présentation de la page publique et champs publics de la fiche candidat. */
  layout?: 'portraits' | 'categories' | 'media' | 'list' | 'teams' | 'grid'; fields?: { key: string; label: string; type?: string }[] }
export interface ContestPage { contest: ContestPublic; candidates: Candidate[]; packs: Pack[]; categories?: { id: string; name: string; description: string | null }[];
  /** Phase 7 : type d'événement (vocabulaire) et catégorie de la plateforme. Absents = ancienne API. */
  eventType?: EventTypeInfo | null; platformCategory?: { code: string; label: string } | null; eventInfo?: EventInfo | null }

export type PayMethod = 'mtn_momo' | 'orange_money' | 'card';
