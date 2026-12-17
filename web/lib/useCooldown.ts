'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './client';

/** « 45 s », « 1 min 05 », « 1 h 05 » : délai lisible pour un compte à rebours. */
export function formatWait(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`;
  const m = Math.ceil(s / 60);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/**
 * Compte à rebours avant de pouvoir redemander un code (ou réessayer après une limite de débit).
 * Le délai vient toujours du serveur (retryAfter) : l'interface ne fait que l'afficher et réactive le bouton à la fin.
 */
export function useCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (until <= Date.now()) return;
    timer.current = setInterval(() => {
      const t = Date.now(); setNow(t);
      if (t >= until && timer.current) { clearInterval(timer.current); timer.current = null; }
    }, 1000);
    return () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  }, [until]);
  const start = useCallback((seconds?: number) => {
    if (!seconds || seconds <= 0) return;
    const t = Date.now(); setNow(t); setUntil(t + seconds * 1000);
  }, []);
  /** À appeler dans un catch : démarre le compte à rebours si l'erreur porte un délai. Renvoie true dans ce cas. */
  const fromError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.retryAfter) { start(e.retryAfter); return true; }
    return false;
  }, [start]);
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  return { remaining, active: remaining > 0, start, fromError, label: formatWait(remaining) };
}
