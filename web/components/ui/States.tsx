import type { ReactNode } from 'react';

/**
 * Phase 7 — états d'interface communs (chargement, vide, succès, erreur), mêmes formes partout.
 * Composants sans état : utilisables côté serveur comme côté client.
 */

export function Spinner({ label = 'Chargement…', size = 'md' }: { label?: string; size?: 'sm' | 'md' }) {
  return <span className={`vt-spinner vt-spinner-${size}`} role="status" aria-live="polite"><i aria-hidden="true" /><span className="vt-sr">{label}</span></span>;
}

/** Bloc de chargement fidèle à la mise en page (évite les sauts de contenu). */
export function Skeleton({ lines = 3, className = '' }: { lines?: number; className?: string }) {
  return (
    <div className={`vt-skeleton ${className}`} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => <span key={i} style={{ width: `${100 - ((i * 17) % 45)}%` }} />)}
    </div>
  );
}

export function SkeletonCards({ count = 6 }: { count?: number }) {
  return (
    <div className="vt-event-grid" aria-busy="true" aria-label="Chargement">
      {Array.from({ length: count }, (_, i) => <div key={i} className="vt-event-card is-skeleton" aria-hidden="true"><div className="vt-event-media" /><div className="vt-event-body"><Skeleton lines={3} /></div></div>)}
    </div>
  );
}

type Tone = 'info' | 'success' | 'error' | 'warning';
const ICON: Record<Tone, string> = { info: 'i', success: '✓', error: '!', warning: '!' };

/** Message d'état. Les erreurs sont annoncées immédiatement (role=alert), le reste poliment (role=status). */
export function Notice({ tone = 'info', title, children, action }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`vt-notice vt-notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="vt-notice-icon" aria-hidden="true">{ICON[tone]}</span>
      <div className="vt-notice-body">{title && <strong>{title}</strong>}{children && <div>{children}</div>}</div>
      {action && <div className="vt-notice-action">{action}</div>}
    </div>
  );
}

export function EmptyState({ title, children, action, mark = '—' }: { title: string; children?: ReactNode; action?: ReactNode; mark?: string }) {
  return (
    <div className="vt-empty">
      <span className="vt-empty-mark" aria-hidden="true">{mark}</span>
      <h3>{title}</h3>
      {children && <div className="vt-empty-text">{children}</div>}
      {action && <div className="vt-empty-action">{action}</div>}
    </div>
  );
}

/** Logo VOTALLY : carré rouge, « V » blanc, nom en noir (ou blanc sur fond sombre). */
export function Brand({ inverse = false, compact = false }: { inverse?: boolean; compact?: boolean }) {
  return (
    <span className={`vt-brand${inverse ? ' is-inverse' : ''}`}>
      <span className="vt-brand-mark" aria-hidden="true">V</span>
      {!compact && <span className="vt-brand-name">VOTALLY</span>}
    </span>
  );
}
