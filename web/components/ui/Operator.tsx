import { CreditCard } from 'lucide-react';

export type PayMethodCode = 'mtn_momo' | 'orange_money' | 'card';
export const OPERATOR_LABEL: Record<PayMethodCode, string> = { mtn_momo: 'MTN Mobile Money', orange_money: 'Orange Money', card: 'Carte bancaire' };

/**
 * Repère visuel de l'opérateur (couleurs de marque de MTN et d'Orange, nom de l'opérateur) :
 * utilisé partout où un moyen de paiement ou un numéro de retrait est affiché, pour les distinguer d'un coup d'œil.
 */
export function OperatorMark({ method, size = 'md' }: { method: PayMethodCode; size?: 'sm' | 'md' | 'lg' }) {
  if (method === 'card') return <span className={`vk-op vk-op-${size} vk-op-card`} aria-hidden="true"><CreditCard size={size === 'lg' ? 22 : 18} /></span>;
  return (
    <span className={`vk-op vk-op-${size} ${method === 'mtn_momo' ? 'vk-op-mtn' : 'vk-op-orange'}`} aria-hidden="true">
      {method === 'mtn_momo' ? <svg viewBox="0 0 48 32" role="presentation"><ellipse cx="24" cy="16" rx="21" ry="12.5" fill="none" stroke="#111" strokeWidth="2.4" /><text x="24" y="20.5" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="900" fontSize="12.5" fill="#111">MTN</text></svg>
        : <svg viewBox="0 0 40 40" role="presentation"><rect x="0" y="0" width="40" height="40" fill="#FF7900" /><rect x="6" y="27" width="28" height="5" fill="#fff" /><text x="6" y="22" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fontSize="9.5" fill="#fff">orange</text></svg>}
    </span>
  );
}
