// Types et utilitaires de l'espace organisateur (interface en français ; l'anglais viendra plus tard).
import type { EventSetup } from './setup';
export type Status = 'draft' | 'active' | 'paused' | 'closed' | 'archived';
export type Role = 'owner' | 'manager' | 'viewer';
export type VoteType = 'free' | 'paid' | 'mixed';

export interface Me { id: string; email: string | null; phone: string | null; fullName: string | null; role: 'creator' | 'admin'; kycStatus: string }

export interface MyContest {
  id: string; name: string; slug: string; description: string | null; rules: string | null; organizerName: string | null; category?: string | null;
  status: Status; voteType: VoteType; votePriceXaf: number; startsAt: string | null; endsAt: string | null;
  visibility: 'public' | 'private'; hasPassword: boolean; listedInDiscovery?: boolean; resultsDisplay: 'realtime' | 'on_close' | 'hidden';
  maxChoicesPerVote: number; freeVotesPerPeriod: number | null; freeVotePeriodHours: number; defaultLocale: 'fr' | 'en';
  theme: Record<string, unknown>; siteContent?: Record<string, unknown>; bannerKey?: string | null; myRole?: Role; candidatesCount?: number; totalVotes?: number;
  // Phase 6 : type d'événement, catégorie, options et indicateurs du tableau de bord (renvoyés par l'API).
  eventType?: string; eventTypeLabel?: { fr: string; en?: string }; eventTypeVocabulary?: Vocabulary;
  eventTypeDefaultModules?: Module[]; eventTypeAllowedModules?: Module[];
  categoryCode?: string | null; categoryLabel?: string | null; ticketingEnabled?: boolean; ticketsSold?: number;
  leader?: { name: string; number: number; validVotes: number } | null;
  categoryLeaders?: { category: string; name: string; number: number; validVotes: number }[] | null; sitePublished?: boolean; sitePublishedAt?: string | null; siteDraftVersion?: number | null;
  voteRevenueXaf?: number | null; ticketRevenueXaf?: number | null; moderationHiddenAt?: string | null; moderationReason?: string | null;
  /** Format choisi à la création : avec vote (défaut) ou billetterie seule. */
  eventMode?: 'voting' | 'ticketing_only';
  /** Annulation de l'événement (041) : ventes arrêtées, billets payés remboursés. */
  cancelledAt?: string | null; cancellationReason?: string | null; payoutFrozenAt?: string | null;
  /** Détail : nombre d'offres de billets actives (conditions de publication). */
  activeTicketTypes?: number;
  /** Détail : catégories visibles et leur nombre de candidats actifs (au moins 2 par catégorie pour publier). */
  activeCategories?: { name: string; candidates: number }[];
  /** Détail : date, heures et lieu (réglages des billets). Liste : `ticketSettings.event`. */
  eventInfo?: EventInfoInput | null; ticketSettings?: { event?: EventInfoInput } | null;
}
export interface EventInfoInput { date?: string | null; startTime?: string | null; doorsTime?: string | null; venue?: string | null; city?: string | null; practicalInfo?: string | null; instructions?: string | null }
export const isTicketingOnly = (c: Pick<MyContest, 'eventMode'>) => c.eventMode === 'ticketing_only';
export const eventInfoOf = (c: Pick<MyContest, 'eventInfo' | 'ticketSettings'>): EventInfoInput => c.eventInfo ?? c.ticketSettings?.event ?? {};
/** « 9 janv. 2027 · 20h00 » (date de l'événement sans décalage de fuseau). */
export function eventDateText(e: EventInfoInput): string | null {
  if (!e.date || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
  const d = new Date(`${e.date}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  return e.startTime ? `${d} · ${e.startTime.replace(':', 'h')}` : d;
}
export type Module = 'participants' | 'categories' | 'voting' | 'results' | 'ticketing';
export interface Vocabulary { participant?: { fr: string; fr_pl: string } }
export interface EventTypeOption { code: string; label: { fr: string; en?: string }; description?: { fr?: string }; vocabulary: Vocabulary; defaultModules: Module[]; allowedModules: Module[];
  /** 036 : assistant de création (catégories, champs candidat, présentation, règlement). */
  setup?: EventSetup }
export interface CategoryOption { code: string; label: string }

/** Modules pertinents pour l'événement : ceux de son type (par défaut et proposés). Sans type connu : tous (comportement historique). */
export function eventModules(c: Pick<MyContest, 'eventTypeDefaultModules' | 'eventTypeAllowedModules' | 'eventMode'>): Set<Module> {
  if (c.eventMode === 'ticketing_only') return new Set<Module>(['ticketing']);   // billetterie seule : aucun module de vote
  if (!c.eventTypeDefaultModules && !c.eventTypeAllowedModules) return new Set<Module>(['participants', 'categories', 'voting', 'results', 'ticketing']);
  return new Set<Module>([...(c.eventTypeDefaultModules ?? []), ...(c.eventTypeAllowedModules ?? [])]);
}
/** Libellé des participants selon le type (« Candidats », « Artistes », « Équipes »…). */
export const participantsLabel = (c: Pick<MyContest, 'eventTypeVocabulary'>, plural = true) =>
  (plural ? c.eventTypeVocabulary?.participant?.fr_pl : c.eventTypeVocabulary?.participant?.fr) ?? (plural ? 'Participants' : 'Participant');
export const eventTypeName = (c: Pick<MyContest, 'eventTypeLabel'>) => c.eventTypeLabel?.fr ?? 'Concours';
export interface MyCandidate { id: string; number: number; name: string; description: string | null; imageKey: string | null; isActive: boolean; categoryId?: string | null; profile?: Record<string, unknown> }
export interface Dashboard {
  validVotes: number; paidVotes: number; freeVotes: number; pendingOrders: number; openFraudFlags: number;
  grossXaf?: number; commissionXaf?: number; netXaf?: number; balanceXaf?: number;
}
export interface Pack { id: string; label: string | null; votesCount: number; priceXaf: number }
export interface Balance { totalXaf: number; withdrawableXaf: number; inFlightXaf: number; lockedXaf: number; minPayoutXaf: number; delayHours: number; kycStatus: string }
export interface Kyc { id: string; type: 'individual' | 'organization'; legalName: string; idDocumentType: string; payoutMethod: 'mtn_momo' | 'orange_money'; payoutPhoneMasked: string; payoutAccountName: string; status: 'pending' | 'approved' | 'rejected'; rejectionReason: string | null; submittedAt: string }
export interface PayoutRow { id: string; amountXaf: number; feeXaf: number; netXaf: number; status: 'requested' | 'processing' | 'succeeded' | 'failed' | 'cancelled'; failureReason: string | null; requestedAt: string; destinationPhoneMasked: string; providerNetXaf?: number | null; providerStatus?: string | null }
export interface Member { id: string; role: Role; status: 'invited' | 'active'; fullName: string | null; email: string | null }

export const STATUS_LABEL: Record<Status, string> = { draft: 'Brouillon', active: 'En cours', paused: 'En pause', closed: 'Terminé', archived: 'Archivé' };
export const VOTE_TYPE_LABEL: Record<VoteType, string> = { free: 'Gratuit', paid: 'Payant', mixed: 'Mixte' };
export const PAYOUT_STATUS: Record<string, string> = { requested: 'Demandé', processing: 'En cours', succeeded: 'Envoyé', failed: 'Échoué', cancelled: 'Annulé' };
export const ROLE_LABEL: Record<Role, string> = { owner: 'Propriétaire', manager: 'Gestionnaire', viewer: 'Observateur' };

export const xaf = (n: number | undefined) => `${new Intl.NumberFormat('fr-FR').format(n ?? 0)} FCFA`;
export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'medium', timeStyle: 'short' }) : '—';

/** ISO -> valeur d'un champ datetime-local (heure locale du navigateur). */
export function toInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Les adresses <événement>.<domaine> demandent un nom de domaine à soi (impossible sur une adresse .onrender.com). */
export const subdomainsEnabled = () => process.env.NEXT_PUBLIC_SUBDOMAINS !== '0';

/** Adresses publiques d'un concours : sous-domaine (si disponible) et accès direct par chemin. */
export function publicUrls(slug: string): { subdomain: string | null; path: string; best: string } {
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? 'localhost:3001';
  const proto = typeof window !== 'undefined' ? window.location.protocol : 'https:';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const subdomain = subdomainsEnabled() ? `${proto}//${slug}.${root}` : null;
  const path = `${origin}/${slug}`;
  return { subdomain, path, best: subdomain ?? path };
}

/** « Nom ; description » par ligne -> candidats (lignes vides ignorées, 500 maximum). */
export function parseBulk(text: string): { name: string; description?: string }[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 500).map((line) => {
    const i = line.search(/[;\t]/);
    const name = (i === -1 ? line : line.slice(0, i)).trim().slice(0, 120);
    const description = i === -1 ? '' : line.slice(i + 1).trim().slice(0, 2000);
    return description ? { name, description } : { name };
  }).filter((c) => c.name.length > 0);
}

export interface FormValues {
  name: string; description: string; rules: string; organizerName: string; category: string; categoryCode: string;
  voteType: VoteType; votePriceXaf: string; maxChoicesPerVote: string; freeVotesPerPeriod: string; freeVotePeriodHours: string;
  startsAt: string; endsAt: string; visibility: 'public' | 'private'; accessPassword: string; listedInDiscovery: boolean;
  resultsDisplay: 'realtime' | 'on_close' | 'hidden'; defaultLocale: 'fr' | 'en'; primaryColor: string; template: 'editorial' | 'spotlight' | 'minimal';
  tagline: string; objectives: string; concept: string; location: string; eligibility: string; contactEmail: string; contactPhone: string; websiteUrl: string; instagramUrl: string; facebookUrl: string;
}

export const emptyForm: FormValues = {
  name: '', description: '', rules: '', organizerName: '', category: '', categoryCode: '', voteType: 'free', votePriceXaf: '100', maxChoicesPerVote: '1',
  freeVotesPerPeriod: '1', freeVotePeriodHours: '24', startsAt: '', endsAt: '', visibility: 'public', accessPassword: '', listedInDiscovery: true,
  resultsDisplay: 'realtime', defaultLocale: 'fr', primaryColor: '#D71920', template: 'editorial', tagline: '', objectives: '', concept: '', location: '', eligibility: '', contactEmail: '', contactPhone: '', websiteUrl: '', instagramUrl: '', facebookUrl: '',
};

/** Valeur du formulaire pour « votes gratuits illimités » (envoyée à l'API comme null). */
export const UNLIMITED = 'illimite';

export function formFromContest(c: MyContest): FormValues {
  return {
    name: c.name, description: c.description ?? '', rules: c.rules ?? '', organizerName: c.organizerName ?? '', category: c.category ?? '', categoryCode: c.categoryCode ?? '', voteType: c.voteType,
    votePriceXaf: String(c.votePriceXaf || 100), maxChoicesPerVote: String(c.maxChoicesPerVote), freeVotesPerPeriod: c.freeVotesPerPeriod == null ? UNLIMITED : String(c.freeVotesPerPeriod),
    freeVotePeriodHours: String(c.freeVotePeriodHours), startsAt: toInput(c.startsAt), endsAt: toInput(c.endsAt), visibility: c.visibility,
    accessPassword: '', listedInDiscovery: c.listedInDiscovery !== false, resultsDisplay: c.resultsDisplay, defaultLocale: c.defaultLocale,
    primaryColor: typeof c.theme?.primaryColor === 'string' ? (c.theme.primaryColor as string) : '#D71920',
    template: c.theme?.template === 'spotlight' || c.theme?.template === 'minimal' ? c.theme.template : 'editorial',
    tagline: String(c.siteContent?.tagline ?? ''), objectives: String(c.siteContent?.objectives ?? ''), concept: String(c.siteContent?.concept ?? ''), location: String(c.siteContent?.location ?? ''), eligibility: String(c.siteContent?.eligibility ?? ''), contactEmail: String(c.siteContent?.contactEmail ?? ''), contactPhone: String(c.siteContent?.contactPhone ?? ''), websiteUrl: String(c.siteContent?.websiteUrl ?? ''), instagramUrl: String(c.siteContent?.instagramUrl ?? ''), facebookUrl: String(c.siteContent?.facebookUrl ?? ''),
  };
}

/** Corps de requête. Les champs verrouillés après lancement (type, prix, nombre de choix) ne sont jamais envoyés. */
export function buildPayload(v: FormValues, opts: { locked: boolean; existingTheme?: Record<string, unknown> }) {
  const nz = (s: string) => (s.trim() === '' ? null : s.trim());
  const body: Record<string, unknown> = {
    name: v.name.trim(), description: nz(v.description), rules: nz(v.rules), organizerName: nz(v.organizerName), categoryCode: nz(v.categoryCode),
    // « Illimité » (null) seulement pour un vote 100 % gratuit ; sinon on revient à 1 par période.
    freeVotesPerPeriod: v.freeVotesPerPeriod === UNLIMITED ? (v.voteType === 'free' ? null : 1) : Number(v.freeVotesPerPeriod) || 0, freeVotePeriodHours: Number(v.freeVotePeriodHours) || 24,
    startsAt: v.startsAt ? new Date(v.startsAt).toISOString() : null, endsAt: v.endsAt ? new Date(v.endsAt).toISOString() : null,
    visibility: v.visibility, listedInDiscovery: v.listedInDiscovery, resultsDisplay: v.resultsDisplay, defaultLocale: v.defaultLocale,
    theme: { ...(opts.existingTheme ?? {}), primaryColor: v.primaryColor, template: v.template },
    siteContent: { tagline: nz(v.tagline), objectives: nz(v.objectives), concept: nz(v.concept), location: nz(v.location), eligibility: nz(v.eligibility), contactEmail: nz(v.contactEmail), contactPhone: nz(v.contactPhone), websiteUrl: nz(v.websiteUrl), instagramUrl: nz(v.instagramUrl), facebookUrl: nz(v.facebookUrl) },
  };
  if (v.visibility === 'public') body.accessPassword = null;
  else if (v.accessPassword.trim()) body.accessPassword = v.accessPassword.trim();
  if (!opts.locked) {
    body.voteType = v.voteType;
    body.votePriceXaf = v.voteType === 'free' ? 0 : Number(v.votePriceXaf) || 0;
    body.maxChoicesPerVote = Math.max(1, Number(v.maxChoicesPerVote) || 1);
  }
  return body;
}

/** Points à vérifier avant publication (les mêmes règles sont appliquées par la base). */
export function publishChecklist(c: MyContest, activeCandidates: number) {
  if (isTicketingOnly(c)) {
    const n = c.activeTicketTypes ?? 0;
    return [
      { ok: n >= 1, label: `Au moins une offre de billet active (${n} actuellement)` },
      { ok: !!c.ticketingEnabled, label: 'Billetterie ouverte' },
    ];
  }
  const cats = c.activeCategories ?? [];
  const short = cats.filter((k) => k.candidates < 2);
  return [
    { ok: !!c.rules && c.rules.trim() !== '', label: 'Règlement rédigé' },
    { ok: activeCandidates >= 2, label: `Au moins 2 candidats (${activeCandidates} actuellement)` },
    { ok: !c.endsAt || new Date(c.endsAt).getTime() > Date.now(), label: 'Date de fin non dépassée' },
    ...(cats.length ? [{ ok: short.length === 0, label: short.length
      ? `Au moins 2 candidats par catégorie. À compléter ou à masquer : ${short.map((k) => `${k.name} (${k.candidates})`).join(', ')}`
      : 'Au moins 2 candidats par catégorie' }] : []),
  ];
}

/** Types proposés à la création selon le format : avec vote, ceux qui ont le vote ; billetterie seule, ceux qui proposent
 *  la billetterie (ceux où elle est incluse d'abord). Même règle que la base (event_type_has_ticketing, 035). */
export function typesForFormat(types: EventTypeOption[], format: 'voting' | 'ticketing_only'): EventTypeOption[] {
  const mod: Module = format === 'ticketing_only' ? 'ticketing' : 'voting';
  return types.filter((t) => t.defaultModules.includes(mod) || t.allowedModules.includes(mod))
    .sort((a, b) => Number(b.defaultModules.includes(mod)) - Number(a.defaultModules.includes(mod)));
}
