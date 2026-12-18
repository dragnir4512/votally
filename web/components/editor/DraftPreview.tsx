'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Eye, X } from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import { resolveSite, type ResolvedSite, type Section, type SiteData, type Theme } from '../../lib/site/model';
import SiteRenderer from '../site/SiteRenderer';

type Loaded = { website: { themeCode: string; settings: Parameters<typeof resolveSite>[1]; sections: Section[] }; themes: Theme[]; data: SiteData };

/**
 * Refonte (capture 14) : prévisualisation fidèle. Le brouillon enregistré, rendu par le même composant que le site
 * public, en pleine page et à la vraie largeur de l'écran (ordinateur ou téléphone). Le vote et l'achat y sont désactivés.
 */
export default function DraftPreview({ id }: { id: string }) {
  const [state, setState] = useState<{ site: ResolvedSite; data: SiteData } | { error: string } | null>(null);
  useEffect(() => {
    api<Loaded>(`/contests/${id}/website`).then((r) => {
      const theme = r.themes.find((t) => t.code === r.website.themeCode) ?? r.themes[0];
      if (!theme) { setState({ error: 'Aucune thématique disponible.' }); return; }
      setState({ site: resolveSite(theme, r.website.settings, r.website.sections), data: r.data });
    }).catch((e) => setState({ error: e instanceof ApiError ? e.message : 'Aperçu indisponible.' }));
  }, [id]);
  return (
    <div className="se-draft-preview">
      <div className="se-draft-bar" role="status">
        <Eye size={16} aria-hidden="true" /><span><b>Aperçu du brouillon</b> · ce que verra le public après publication. Le vote et l’achat sont désactivés ici.</span>
        <Link className="se-draft-close" href={`/espace/${id}/site`} aria-label="Fermer l’aperçu et revenir à l’éditeur"><X size={18} aria-hidden="true" /></Link>
      </div>
      {!state && <p className="se-draft-msg">Chargement de l’aperçu…</p>}
      {state && 'error' in state && <p className="se-draft-msg">{state.error}</p>}
      {state && 'site' in state && <SiteRenderer site={state.site} data={state.data} base={`/${state.data.contest.slug}`} preview />}
    </div>
  );
}
