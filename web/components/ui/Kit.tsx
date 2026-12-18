'use client';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Refonte — composants communs de l'espace organisateur (identité VOTALLY).
 * Chaque couleur a une fonction : brand = action principale / élément actif, success = vérifié / encaissé,
 * warning = à faire / en attente, danger = erreur / suppression, info = information neutre.
 * Les styles sont dans app/kit.css (préfixe .vk-).
 */
export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

export function IconTile({ icon: Icon, tone = 'neutral', size = 'md' }: { icon: LucideIcon; tone?: Tone; size?: 'sm' | 'md' | 'lg' }) {
  return <span className={`vk-icon vk-icon-${size} vk-tone-${tone}`} aria-hidden="true"><Icon size={size === 'lg' ? 22 : size === 'sm' ? 15 : 18} strokeWidth={2} /></span>;
}

/** Section d'une page : en-tête (icône, surtitre, titre, description, actions) puis contenu. */
export function Panel({ icon, tone = 'neutral', kicker, title, description, actions, children, className = '', id }: {
  icon?: LucideIcon; tone?: Tone; kicker?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; id?: string;
}) {
  return (
    <section className={`vk-panel ${className}`} id={id}>
      <header className="vk-panel-head">
        {icon && <IconTile icon={icon} tone={tone} />}
        <div className="vk-panel-titles">
          {kicker && <span className="vk-kicker">{kicker}</span>}
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="vk-panel-actions">{actions}</div>}
      </header>
      {children !== undefined && <div className="vk-panel-body">{children}</div>}
    </section>
  );
}

/** Carte de synthèse chiffrée. */
export function StatTile({ icon, tone = 'neutral', label, value, hint, emphasis = false }: {
  icon?: LucideIcon; tone?: Tone; label: string; value: ReactNode; hint?: ReactNode; emphasis?: boolean;
}) {
  return (
    <div className={`vk-stat vk-stat-${tone}${emphasis ? ' is-emphasis' : ''}`}>
      <div className="vk-stat-top">{icon && <IconTile icon={icon} tone={tone} size="sm" />}<span className="vk-stat-label">{label}</span></div>
      <strong className="vk-stat-value">{value}</strong>
      {hint && <span className="vk-stat-hint">{hint}</span>}
    </div>
  );
}

export function StatusPill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`vk-pill vk-tone-${tone}`}><i aria-hidden="true" />{children}</span>;
}

type ConfirmOptions = { title: string; message: ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean };

/**
 * Confirmation des actions sensibles (suppression, changement de numéro de retrait, paramètres financiers…).
 * Remplace window.confirm : texte complet, bouton d'annulation par défaut, fermeture par Échap.
 */
export function useConfirm() {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ ...opts, resolve })), []);
  const close = useCallback((ok: boolean) => { setState((s) => { s?.resolve(ok); return null; }); }, []);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!state) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, close]);
  const dialog = state ? (
    <div className="vk-dialog-backdrop" onClick={() => close(false)}>
      <div className="vk-dialog" role="alertdialog" aria-modal="true" aria-labelledby="vk-dialog-title" onClick={(e) => e.stopPropagation()}>
        <button className="vk-dialog-x" type="button" onClick={() => close(false)} aria-label="Fermer"><X size={18} /></button>
        <IconTile icon={AlertTriangle} tone={state.danger ? 'danger' : 'warning'} size="lg" />
        <h2 id="vk-dialog-title">{state.title}</h2>
        <div className="vk-dialog-text">{state.message}</div>
        <div className="vk-dialog-actions">
          <button ref={cancelRef} className="vt-btn vt-btn-outline" type="button" onClick={() => close(false)}>{state.cancelLabel ?? 'Annuler'}</button>
          <button className={`vt-btn ${state.danger ? 'vk-btn-danger' : 'vt-btn-dark'}`} type="button" onClick={() => close(true)}>{state.confirmLabel ?? 'Confirmer'}</button>
        </div>
      </div>
    </div>
  ) : null;
  return { confirm, dialog };
}

/** État vide accompagné : icône, phrase claire et action pour commencer (jamais une simple ligne « Aucun… »). */
export function EmptyState({ icon: Icon, title, children, action, compact = false }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={`vk-empty${compact ? ' is-compact' : ''}`}>
      <span className="vk-empty-icon" aria-hidden="true"><Icon size={compact ? 20 : 24} strokeWidth={1.8} /></span>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action && <div className="vk-empty-action">{action}</div>}
    </div>
  );
}

/** Barre de composition (ex. composition d'un solde) : segments proportionnels + légende chiffrée. */
export function SplitBar({ parts, label }: { parts: { label: string; value: number; tone: Tone; hint?: string; display?: string }[]; label: string }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  return (
    <div className="vk-split">
      <div className="vk-split-bar" role="img" aria-label={label}>
        {total === 0 ? <span className="vk-split-empty" /> : parts.filter((p) => p.value > 0).map((p) => <span key={p.label} className={`vk-split-seg vk-seg-${p.tone}`} style={{ flexGrow: p.value }} />)}
      </div>
      <ul className="vk-split-legend">
        {parts.map((p) => (
          <li key={p.label}><i className={`vk-seg-${p.tone}`} aria-hidden="true" /><span><b>{p.label}</b>{p.hint && <small>{p.hint}</small>}</span><strong>{p.display ?? p.value}</strong></li>
        ))}
      </ul>
    </div>
  );
}

/** Statut de paiement / commande / retrait → ton de la pastille. */
export const STATUS_TONE: Record<string, Tone> = {
  succeeded: 'success', paid: 'success', confirmed: 'success', active: 'success', approved: 'success',
  pending: 'warning', requested: 'warning', processing: 'info', submitted: 'info', paused: 'warning', draft: 'neutral',
  failed: 'danger', expired: 'neutral', cancelled: 'neutral', refunded: 'info', rejected: 'danger', closed: 'neutral', archived: 'neutral',
};
