'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { isPlatformHost } from '../../lib/pwa';

const subscribe = (cb: () => void) => {
  window.addEventListener('online', cb); window.addEventListener('offline', cb);
  return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); };
};

/** Présent sur toutes les pages : active le service worker et prévient quand la page ouverte n'est plus à jour. */
export default function PwaRuntime() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  useEffect(() => {
    // Absent en http hors localhost ; sans lui, le site fonctionne exactement comme avant.
    if (!('serviceWorker' in navigator) || !isPlatformHost(window.location.host)) return;
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => undefined);
  }, []);
  if (online) return null;
  const en = document.documentElement.lang === 'en';
  return (
    <div className="pwa-offline" role="status">
      <strong>{en ? 'You are offline.' : 'Vous êtes hors connexion.'}</strong>{' '}
      {en ? 'Results and tickets shown may be out of date.' : 'Les résultats et billets affichés peuvent ne plus être à jour.'}
    </div>
  );
}
