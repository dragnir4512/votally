/**
 * Confirmation de vote affichée au votant (écran « Vote enregistré »).
 *
 * Elle n'est produite que lorsque les DEUX conditions sont réunies :
 *  1. la commande est `confirmed` : pour un vote payant, cela n'arrive qu'après le paiement réussi chez le
 *     prestataire (webhook signé ou vérification serveur à serveur, `confirm_payment_and_votes`) ;
 *  2. les votes de la commande existent en base, sont valides, et leur total égale `votes_count` : ils sont
 *     donc comptés dans le classement.
 *
 * « Avant » et « Maintenant » sont un instantané au moment où ces votes ont été comptés (somme des votes
 * valides de l'élément dans la session jusqu'à ce vote inclus). Les chiffres restent cohérents (+N) même si
 * d'autres votes arrivent ensuite, et ne changent pas quand le votant recharge la page.
 * Ils ne sont donnés que si l'organisateur rend publics les résultats ET le nombre de votes de la session.
 */
import { q } from '../db.js';
import { resultsVisible, type VotingSession } from './engine.js';

export interface VoteConfirmationItem {
  candidateId: string;
  number: number | null;
  name: string;
  /** Type d'élément (personne, équipe…) : le site remercie par le prénom seulement pour une personne. */
  kind: string;
  imageKey: string | null;
  votesAdded: number;
  before?: number;
  after?: number;
}

export interface VoteConfirmation {
  counted: boolean;
  votesAdded: number;
  showCounts: boolean;
  resultsVisible: boolean;
  items: VoteConfirmationItem[];
}

export async function voteConfirmation(reference: string): Promise<VoteConfirmation | null> {
  const o = (await q(
    `SELECT o.id, o.status, o.votes_count, o.voting_session_id, c.status AS contest_status
       FROM vote_orders o JOIN contests c ON c.id = o.contest_id
      WHERE o.reference = $1`, [reference])).rows[0];
  if (!o || o.status !== 'confirmed') return null;

  const rows = (await q(
    `SELECT v.candidate_id, v.quantity, v.is_valid, ca.number, ca.name, ca.kind, ca.image_key,
            (SELECT COALESCE(sum(v2.quantity), 0) FROM votes v2
              WHERE v2.candidate_id = v.candidate_id AND v2.is_valid
                AND v2.voting_session_id IS NOT DISTINCT FROM v.voting_session_id
                AND v2.id <= v.id)::bigint AS after
       FROM votes v JOIN candidates ca ON ca.id = v.candidate_id
      WHERE v.order_id = $1
      ORDER BY v.quantity DESC, ca.number`, [o.id])).rows;

  const counted = rows.length > 0 && rows.every((r) => r.is_valid)
    && rows.reduce((s, r) => s + Number(r.quantity), 0) === Number(o.votes_count);

  const session: VotingSession | undefined = o.voting_session_id
    ? (await q('SELECT * FROM voting_sessions WHERE id = $1', [o.voting_session_id])).rows[0]
    : undefined;
  const visible = !!session && resultsVisible({ status: o.contest_status }, session);
  const showCounts = counted && visible && session!.show_vote_counts;

  return {
    counted,
    votesAdded: Number(o.votes_count),
    showCounts,
    resultsVisible: visible,
    items: rows.map((r) => {
      const added = Number(r.quantity);
      const after = Number(r.after);
      return {
        candidateId: r.candidate_id, number: r.number, name: r.name, kind: r.kind, imageKey: r.image_key, votesAdded: added,
        ...(showCounts ? { before: after - added, after } : {}),
      };
    }),
  };
}
