'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api, ApiError } from './client';
import type { Me } from './creator';

export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;

/** Protège une page : sans session valide, redirige vers /connexion?next=... */
export function RequireAuth({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [problem, setProblem] = useState<string | null>(null);   // serveur injoignable ou trop sollicité : la session reste valable
  const [attempt, setAttempt] = useState(0);
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    let alive = true;
    api<{ user: Me }>('/auth/me').then((r) => { if (alive) { setMe(r.user); setProblem(null); } }).catch((e) => {
      if (!alive) return;
      // Seul un refus d'accès renvoie à la connexion ; une coupure réseau ou une limite de débit ne déconnecte personne.
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) router.replace(`/connexion?next=${encodeURIComponent(pathname)}`);
      else setProblem(e instanceof Error ? e.message : 'Serveur momentanément indisponible.');
    });
    return () => { alive = false; };
  }, [router, pathname, attempt]);
  if (!me && problem) return (
    <div className="vt-page-loading" role="alert"><span className="vt-brand-mark" aria-hidden="true">V</span><p>{problem}</p>
      <button type="button" className="vt-btn vt-btn-primary" onClick={() => { setProblem(null); setAttempt((n) => n + 1); }}>Réessayer</button></div>
  );
  if (!me) return <div className="vt-page-loading" role="status" aria-live="polite"><span className="vt-brand-mark" aria-hidden="true">V</span><span className="vt-spinner"><i aria-hidden="true" /></span><span className="vt-sr">Chargement de votre espace…</span></div>;
  return <MeContext.Provider value={me}>{children}</MeContext.Provider>;
}

/** Redirection sûre après connexion : uniquement un chemin interne. */
export function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') ? raw : '/espace';
}
