/** Phase 7 — libellés et formats partagés des cartes d'événements (testés). */
export type Phase = 'live' | 'upcoming' | 'paused' | 'ended';

export const PHASE_LABEL: Record<Phase, string> = { live: 'Votes ouverts', upcoming: 'Bientôt', paused: 'En pause', ended: 'Terminé' };

const nf = new Intl.NumberFormat('fr-FR');
export const fcfa = (n: number) => `${nf.format(n)} FCFA`;
export const count = (n: number) => nf.format(n);

export function voteLabel(v: { voteType: 'free' | 'paid' | 'mixed'; votePriceXaf: number } | null): string | null {
  if (!v) return null;
  if (v.voteType === 'free') return 'Vote gratuit';
  if (v.voteType === 'mixed') return `Gratuit ou ${fcfa(v.votePriceXaf)}`;
  return `${fcfa(v.votePriceXaf)} / vote`;
}

/** « Se termine dans 3 jours », « Commence le 12 déc. », « Terminé le … » (fuseau de Douala). */
export function timingLabel(phase: Phase, v: { startsAt: string | null; endsAt: string | null } | null, now = Date.now()): string | null {
  if (!v) return null;
  const date = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Africa/Douala', day: 'numeric', month: 'short' });
  if (phase === 'upcoming' && v.startsAt) return `Ouverture le ${date(v.startsAt)}`;
  if (phase === 'ended') return v.endsAt && new Date(v.endsAt).getTime() <= now ? `Clôturé le ${date(v.endsAt)}` : 'Votes clôturés';
  if (v.endsAt) {
    const days = Math.ceil((new Date(v.endsAt).getTime() - now) / 86_400_000);
    if (days <= 0) return 'Dernières heures';
    if (days === 1) return 'Se termine demain';
    if (days <= 14) return `Encore ${days} jours`;
    return `Jusqu’au ${date(v.endsAt)}`;
  }
  return null;
}

export const plural = (n: number, one: string, many: string) => `${count(n)} ${n > 1 ? many : one}`;
