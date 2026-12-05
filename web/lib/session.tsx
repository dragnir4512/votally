'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api } from './client';
import type { Me } from './creator';

export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;

/** Protège une page : sans session valide, redirige vers /connexion?next=... */
export function RequireAuth({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    api<{ user: Me }>('/auth/me').then((r) => setMe(r.user)).catch(() => router.replace(`/connexion?next=${encodeURIComponent(pathname)}`)).finally(() => setChecked(true));
  }, [router, pathname]);
  if (!checked || !me) return <div className="vt-page-loading" role="status" aria-live="polite"><span className="vt-brand-mark" aria-hidden="true">V</span><span className="vt-spinner"><i aria-hidden="true" /></span><span className="vt-sr">Chargement de votre espace…</span></div>;
  return <MeContext.Provider value={me}>{children}</MeContext.Provider>;
}

/** Redirection sûre après connexion : uniquement un chemin interne. */
export function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') ? raw : '/espace';
}
