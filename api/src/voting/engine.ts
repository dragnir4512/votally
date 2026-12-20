/**
 * Moteur de vote commun VOTALLY (phase 2).
 *
 * Un seul moteur pour tous les types d'événements : il ne connaît que des ÉLÉMENTS VOTABLES (table
 * `candidates`, champ `kind` : personne, candidat, équipe, groupe, artiste, projet, œuvre, participant, liste
 * ou élément nommé par l'organisateur) et des SESSIONS DE VOTE (`voting_sessions`) qui portent les règles.
 *
 * Répartition des responsabilités :
 *  - ce module : lecture des sessions, contrôles AVANT paiement (messages clairs pour le votant), calcul du prix,
 *    visibilité et calcul des résultats ;
 *  - la base de données : dernier rempart. Elle revérifie chaque règle à l'insertion (session ouverte, prix,
 *    pack, quotas, éléments éligibles, nombre de choix) et n'accepte aucun vote payant sans paiement réussi du
 *    bon montant (`confirm_payment_and_votes`) ;
 *  - le prestataire de paiement : derrière `payments/payment.service.ts` et l'interface `PaymentProvider`,
 *    remplaçable sans toucher au moteur.
 */
import { HttpError, toCamel } from '../http.js';
import { q, type Db } from '../db.js';

type Queryable = Pick<Db, 'query'>;
const pool: Queryable = { query: ((text: string, params?: unknown[]) => q(text, params)) as Db['query'] };

export type VoteKind = 'free' | 'paid';
export interface Choice { candidateId: string; quantity: number }

export interface VotingSession {
  id: string; contest_id: string; name: string; description: string | null; category_id: string | null;
  status: 'scheduled' | 'open' | 'paused' | 'closed'; is_primary: boolean; follows_event_status: boolean;
  vote_type: 'free' | 'paid' | 'mixed'; vote_price_xaf: number; max_choices_per_vote: number;
  max_votes_per_order: number | null; max_votes_per_voter: number | null;
  free_votes_per_period: number | null; free_vote_period_hours: number;
  results_display: 'realtime' | 'on_close' | 'hidden'; show_vote_counts: boolean; results_published_at: Date | null;
  participation_conditions: string | null; specific_rules: string | null; settings: Record<string, unknown>;
  starts_at: Date | null; ends_at: Date | null; opened_at: Date | null; closed_at: Date | null; sort_order: number;
}

export const CANDIDATE_KINDS = ['person', 'candidate', 'team', 'group', 'artist', 'project', 'artwork', 'participant', 'list', 'other'] as const;

// ---------- Sessions ----------
export async function listSessions(contestId: string, db: Queryable = pool): Promise<VotingSession[]> {
  return (await db.query('SELECT * FROM voting_sessions WHERE contest_id = $1 ORDER BY is_primary DESC, sort_order, created_at', [contestId])).rows;
}

/** Session demandée (ou principale). Toujours limitée à l'événement donné : un identifiant étranger est refusé. */
export async function resolveSession(contestId: string, sessionId?: string | null, db: Queryable = pool): Promise<VotingSession> {
  const r = sessionId
    ? await db.query('SELECT * FROM voting_sessions WHERE id = $1 AND contest_id = $2', [sessionId, contestId])
    : await db.query('SELECT * FROM voting_sessions WHERE contest_id = $1 AND is_primary', [contestId]);
  if (!r.rows[0]) throw new HttpError(404, 'Session de vote introuvable', 'voting_session_not_found');
  return r.rows[0];
}

/** Ouverte maintenant ? (l'horloge du navigateur n'est jamais une autorisation) */
export function isOpenNow(contest: { status: string }, s: VotingSession, now = Date.now()): boolean {
  if (contest.status !== 'active' || s.status !== 'open') return false;
  if (s.starts_at && now < new Date(s.starts_at).getTime()) return false;
  if (s.ends_at && now >= new Date(s.ends_at).getTime()) return false;
  return true;
}

export function assertSessionOpen(contest: { status: string }, s: VotingSession): void {
  if (contest.status !== 'active') throw new HttpError(409, 'Ce concours n’accepte pas de votes actuellement', 'voting_not_active');
  if (s.status === 'scheduled') throw new HttpError(409, 'Les votes ne sont pas encore ouverts', 'voting_not_started');
  if (s.status !== 'open') throw new HttpError(409, s.status === 'closed' ? 'La période de vote est clôturée' : 'Les votes sont en pause', s.status === 'closed' ? 'voting_closed' : 'voting_paused');
  const now = Date.now();
  if (s.starts_at && now < new Date(s.starts_at).getTime()) throw new HttpError(409, 'Les votes ne sont pas encore ouverts', 'voting_not_started');
  if (s.ends_at && now >= new Date(s.ends_at).getTime()) throw new HttpError(409, 'La période de vote est clôturée', 'voting_closed');
}

export function assertKindAllowed(s: VotingSession, kind: VoteKind): void {
  if (kind === 'free' && !['free', 'mixed'].includes(s.vote_type)) throw new HttpError(409, 'Ce concours n\'accepte pas de votes gratuits actuellement', 'free_votes_closed');
  if (kind === 'paid' && !['paid', 'mixed'].includes(s.vote_type)) throw new HttpError(409, 'Ce concours n\'accepte pas de votes payants actuellement', 'paid_votes_closed');
}

/** Nombre d'éléments choisis et nombre de votes dans la commande : vérifiés AVANT tout paiement. */
export async function assertChoiceRules(s: VotingSession, choices: Choice[], db: Queryable = pool): Promise<number> {
  if (choices.length > s.max_choices_per_vote) {
    throw new HttpError(400, `Ce concours autorise ${s.max_choices_per_vote} candidat(s) par vote au maximum`, 'too_many_choices');
  }
  const total = choices.reduce((sum, x) => sum + x.quantity, 0);
  const cap = Number((await db.query("SELECT setting_int('max_votes_per_order') AS v")).rows[0]?.v) || null;
  const limit = [cap, s.max_votes_per_order].filter((x): x is number => typeof x === 'number' && x > 0);
  if (limit.length && total > Math.min(...limit)) {
    throw new HttpError(400, `Au plus ${Math.min(...limit)} vote(s) par commande`, 'too_many_votes');
  }
  return total;
}

/** Éléments actifs, de cet événement, et de la catégorie de la session si elle en a une. */
export async function assertEligible(contestId: string, s: VotingSession, choices: Choice[], db: Queryable = pool): Promise<void> {
  const ids = choices.map((x) => x.candidateId);
  const ok = await db.query(
    `SELECT count(*)::int AS n FROM candidates
      WHERE contest_id = $1 AND is_active AND id = ANY($2::uuid[]) AND ($3::uuid IS NULL OR category_id = $3)`,
    [contestId, ids, s.category_id]);
  if (ok.rows[0].n !== ids.length) throw new HttpError(400, 'Candidat invalide pour ce concours', 'invalid_candidate');
}

/** Plafond de votes par numéro sur la session (la base le revérifie sous verrou). */
export async function assertVoterLimit(s: VotingSession, phoneHash: Buffer, votes: number, db: Queryable = pool): Promise<void> {
  if (!s.max_votes_per_voter) return;
  const used = Number((await db.query(
    `SELECT COALESCE(sum(votes_count), 0) AS n FROM vote_orders
      WHERE voting_session_id = $1 AND voter_phone_hash = $2 AND status IN ('pending','confirmed')`, [s.id, phoneHash])).rows[0].n);
  if (used + votes > s.max_votes_per_voter) {
    throw new HttpError(409, `Ce numéro a atteint le maximum de ${s.max_votes_per_voter} vote(s) pour cette session`, 'voter_limit_reached');
  }
}

/** Prix calculé côté serveur (jamais fourni par le client). Partagé par le devis et la commande. */
export async function priceFor(s: VotingSession, body: { packId?: string; choices: Choice[] }, db: Queryable = pool) {
  const chosen = body.choices.reduce((sum, x) => sum + x.quantity, 0);
  let votes = chosen; let subtotal = chosen * s.vote_price_xaf; let packId: string | null = null;
  if (body.packId) {
    const p = (await db.query('SELECT * FROM vote_packs WHERE id = $1 AND contest_id = $2 AND voting_session_id = $3 AND is_active',
      [body.packId, s.contest_id, s.id])).rows[0];
    if (!p) throw new HttpError(400, 'Pack invalide', 'invalid_pack');
    votes = p.votes_count; subtotal = p.price_xaf; packId = p.id;
  }
  if (chosen !== votes) throw new HttpError(400, `La répartition (${chosen}) doit totaliser ${votes} vote(s)`, 'choices_mismatch');
  if (!Number.isSafeInteger(votes) || votes < 1 || !Number.isSafeInteger(subtotal) || subtotal < 1) {
    throw new HttpError(422, 'Montant ou nombre de votes hors limites.', 'order_amount_out_of_range');
  }
  return { votes, subtotal, packId };
}

// ---------- Résultats ----------
/** Résultats publics : réglage de la session, ou classement publié manuellement par l'organisateur. */
export function resultsVisible(contest: { status: string }, s: VotingSession): boolean {
  if (s.results_published_at) return true;
  if (s.results_display === 'realtime') return true;
  if (s.results_display === 'on_close') return s.status === 'closed' || contest.status === 'closed';
  return false;
}

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);

/**
 * Classement global + répartition par catégorie d'une session.
 * `withCounts = false` : classement seul (l'organisateur a masqué le nombre de votes).
 */
export async function sessionResults(s: VotingSession, opts: { activeOnly: boolean; withCounts: boolean }, db: Queryable = pool) {
  const r = await db.query(
    `SELECT candidate_id, number, name, kind, kind_label, image_key, is_active, category_id, category_name, category_sort_order,
            valid_votes, paid_votes, free_votes, rank, category_rank
       FROM voting_session_results
      WHERE voting_session_id = $1 AND ($2::boolean = false OR is_active)
      ORDER BY rank, number`, [s.id, opts.activeOnly]);
  const rows = r.rows;
  const total = rows.reduce((sum, x) => sum + Number(x.valid_votes), 0);
  const shape = (x: any, base: number) => {
    const out: Record<string, unknown> = {
      candidateId: x.candidate_id, number: x.number, name: x.name, kind: x.kind, kindLabel: x.kind_label, imageKey: x.image_key,
      categoryId: x.category_id, categoryName: x.category_name, rank: Number(x.rank), categoryRank: Number(x.category_rank),
    };
    if (!opts.activeOnly) out.isActive = x.is_active;
    if (opts.withCounts) Object.assign(out, { validVotes: Number(x.valid_votes), percent: pct(Number(x.valid_votes), base) });
    if (opts.withCounts && !opts.activeOnly) Object.assign(out, { paidVotes: Number(x.paid_votes), freeVotes: Number(x.free_votes) });
    return out;
  };

  const groups = new Map<string, { categoryId: string | null; categoryName: string | null; sort: number; rows: any[] }>();
  for (const x of rows) {
    const key = x.category_id ?? 'none';
    if (!groups.has(key)) groups.set(key, { categoryId: x.category_id, categoryName: x.category_name, sort: x.category_sort_order ?? Number.MAX_SAFE_INTEGER, rows: [] });
    groups.get(key)!.rows.push(x);
  }
  const byCategory = [...groups.values()]
    .sort((a, b) => a.sort - b.sort || String(a.categoryName).localeCompare(String(b.categoryName)))
    .map((g) => {
      const t = g.rows.reduce((sum, x) => sum + Number(x.valid_votes), 0);
      const sorted = [...g.rows].sort((a, b) => Number(a.category_rank) - Number(b.category_rank) || a.number - b.number);
      return { categoryId: g.categoryId, categoryName: g.categoryName, ...(opts.withCounts ? { totalVotes: t } : {}),
        results: sorted.map((x) => shape(x, t)) };
    });

  return { ...(opts.withCounts ? { totalVotes: total } : {}), results: rows.map((x) => shape(x, total)), byCategory };
}

// ---------- Présentation ----------
/** Ce que le votant peut voir d'une session (aucune donnée interne). */
export function publicSession(contest: { status: string }, s: VotingSession) {
  return toCamel({
    id: s.id, name: s.name, description: s.description, category_id: s.category_id, status: s.status, is_primary: s.is_primary,
    is_open_now: isOpenNow(contest, s), vote_type: s.vote_type, vote_price_xaf: s.vote_price_xaf,
    max_choices_per_vote: s.max_choices_per_vote, max_votes_per_order: s.max_votes_per_order, max_votes_per_voter: s.max_votes_per_voter,
    free_votes_per_period: s.free_votes_per_period, free_vote_period_hours: s.free_vote_period_hours,
    results_display: s.results_display, show_vote_counts: s.show_vote_counts, results_published: !!s.results_published_at,
    results_visible: resultsVisible(contest, s), participation_conditions: s.participation_conditions, specific_rules: s.specific_rules,
    starts_at: s.starts_at, ends_at: s.ends_at,
  });
}
