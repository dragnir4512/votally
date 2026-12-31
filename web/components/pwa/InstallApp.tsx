'use client';
import { Download } from 'lucide-react';
import { useId, useRef, useSyncExternalStore } from 'react';
import { installMode, onInstallChange, promptInstall } from '../../lib/pwa';

/** Bouton « Installer l'application ». Invisible si elle est déjà installée ou si le navigateur ne le permet pas. */
export default function InstallApp({ className = '' }: { className?: string }) {
  const mode = useSyncExternalStore(onInstallChange, installMode, () => 'none' as const);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  if (mode === 'none') return null;
  return (
    <>
      <button type="button" className={`pwa-install ${className}`} onClick={() => (mode === 'ios' ? dialog.current?.showModal() : void promptInstall())}>
        <Download size={18} aria-hidden="true" />Installer l’application
      </button>
      {mode === 'ios' && (
        <dialog ref={dialog} className="pwa-dialog" aria-labelledby={titleId}>
          <h2 id={titleId}>Installer VOTALLY sur votre iPhone ou iPad</h2>
          <ol>
            <li>Ouvrez cette page dans <strong>Safari</strong>.</li>
            <li>Touchez <strong>Partager</strong> (le carré avec une flèche vers le haut).</li>
            <li>Choisissez <strong>Sur l’écran d’accueil</strong>, puis <strong>Ajouter</strong>.</li>
          </ol>
          <form method="dialog"><button className="vt-btn vt-btn-primary">J’ai compris</button></form>
        </dialog>
      )}
    </>
  );
}
