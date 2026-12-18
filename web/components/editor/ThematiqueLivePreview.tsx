'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveSite, type SiteData, type Theme } from '../../lib/site/model';
import type { Doc } from '../../lib/site/editor-state';
import { applyThematique, type Thematique } from '../../lib/site/thematiques';
import SiteRenderer from '../site/SiteRenderer';

/**
 * Vrai aperçu d'une thématique (capture 12) : le site de l'événement, avec ses vrais contenus, rendu dans cette
 * thématique puis réduit. Rendu seulement quand la carte devient visible, pour garder l'éditeur fluide.
 */
export default function ThematiqueLivePreview({ doc, target, current, themes, data }: { doc: Doc; target: Thematique; current: Thematique; themes: Theme[]; data: SiteData }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  // Le site (1280 px de large) est réduit pour remplir exactement la carte, quelle que soit sa largeur.
  const [scale, setScale] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => { const w = e?.contentRect.width; if (w) setScale(w / 1280); });
    ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setVisible(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  const site = useMemo(() => {
    if (!visible) return null;
    const d = target.id === current.id ? doc : applyThematique(doc, target, current);
    const t = themes.find((x) => x.code === d.themeCode) ?? themes[0];
    return t ? resolveSite(t, d.settings, d.sections) : null;
  }, [visible, doc, target, current, themes]);
  return (
    <div className="se-th-live" ref={ref} aria-hidden="true" inert>
      {site ? <div className="se-th-live-canvas" style={scale ? { transform: `scale(${scale})` } : undefined}><SiteRenderer site={site} data={data} base={`/${data.contest.slug}`} preview /></div> : <span className="se-th-live-wait" />}
    </div>
  );
}
