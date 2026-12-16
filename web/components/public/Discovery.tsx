import Link from 'next/link';
import PublicHeader from './PublicHeader';
import PublicFooter from './PublicFooter';
import { EventGrid } from './EventCard';
import { EmptyState, Notice } from '../ui/States';
import { getCatalog, listEvents, type Catalog, type EventList, type Filters } from '../../lib/discovery';
import { plural } from '../../lib/events-ui';


const STATUS = [{ v: '', l: 'Tous' }, { v: 'live', l: 'En cours' }, { v: 'upcoming', l: 'Bientôt' }, { v: 'ended', l: 'Terminés' }];
const FORMATS = [{ v: '', l: 'Tous les formats' }, { v: 'votes', l: 'Avec vote' }, { v: 'billetterie', l: 'Billetterie' }];
const SORTS = [{ v: 'popular', l: 'Les plus suivis' }, { v: 'recent', l: 'Les plus récents' }, { v: 'ending', l: 'Bientôt clôturés' }];

export function hrefWith(base: string, f: Filters, patch: Partial<Filters>): string {
  const next = { ...f, ...patch };
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(next)) if (v !== undefined && v !== '' && !(k === 'page' && v === 1)) qs.set(k, String(v));
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

/** Liste filtrable, partagée avec les pages de catégories (`lockedCategory`). */
export default async function Discovery({ filters: f, base, lockedCategory, title, intro }: { filters: Filters; base: string; lockedCategory?: string; title?: string; intro?: string }) {
  const filters = lockedCategory ? { ...f, category: lockedCategory } : f;
  // Billetterie : par défaut, les événements les plus proches en date d'abord (ce que cherche un acheteur).
  const tickets = filters.format === 'billetterie';
  const sorts = tickets ? SORTS.map((s) => (s.v === 'ending' ? { ...s, l: 'Date la plus proche' } : s)) : SORTS;
  const sort = filters.sort ?? (tickets ? 'ending' : 'popular');
  let list: EventList | null = null; let catalog: Catalog | null = null;
  try { [list, catalog] = await Promise.all([listEvents({ ...filters, sort, limit: 12 }), getCatalog()]); } catch { /* message ci-dessous */ }
  const filtered = Boolean(filters.q || (!lockedCategory && filters.category) || filters.type || filters.status || filters.format);
  const types = catalog?.eventTypes.filter((t) => t.eventsCount > 0) ?? [];
  const cats = catalog?.categories.filter((c) => c.eventsCount > 0) ?? [];

  return (
    <div className="vt-page">
      <PublicHeader current={lockedCategory ? '/categories' : tickets ? '/evenements?format=billetterie' : '/evenements'} />
      <main id="contenu">
        <section className="vt-page-hero">
          <div className="vt-container">
            {lockedCategory && <p className="vt-crumbs"><Link href="/categories">Catégories</Link> <span aria-hidden="true">/</span> {title}</p>}
            <p className="vt-kicker">{lockedCategory ? 'Catégorie' : 'Découvrir'}</p>
            <h1>{title ?? (tickets ? 'Billets en vente' : 'Tous les événements')}</h1>
            <p className="vt-lead">{intro ?? (tickets ? 'Concerts, soirées, spectacles et conférences : réservez vos places en quelques clics, payez par Mobile Money ou par carte et recevez vos billets avec QR code.'
              : 'Concours, élections, concerts, soirées et festivals publiés sur VOTALLY. Votez pour vos favoris et réservez vos places.')}</p>
          </div>
        </section>

        <section className="vt-container vt-discovery">
          <form className="vt-filters" action={base} method="get" role="search" aria-label="Filtrer les événements">
            <label className="vt-search">
              <span className="vt-sr">Rechercher</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              <input name="q" defaultValue={filters.q ?? ''} placeholder="Nom, organisateur ou ville" maxLength={80} />
            </label>
            {!lockedCategory && <label className="vt-select"><span className="vt-sr">Catégorie</span>
              <select name="category" defaultValue={filters.category ?? ''}><option value="">Toutes les catégories</option>{cats.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select></label>}
            <label className="vt-select"><span className="vt-sr">Type d’événement</span>
              <select name="type" defaultValue={filters.type ?? ''}><option value="">Tous les types</option>{types.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</select></label>
            <label className="vt-select"><span className="vt-sr">Trier</span>
              <select name="sort" defaultValue={sort}>{sorts.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}</select></label>
            {filters.status && <input type="hidden" name="status" value={filters.status} />}
            {filters.format && <input type="hidden" name="format" value={filters.format} />}
            <button className="vt-btn vt-btn-dark" type="submit">Rechercher</button>
          </form>

          <nav className="vt-chips" aria-label="Format de l’événement">
            {FORMATS.map((s) => <Link key={s.v} href={hrefWith(base, { ...filters, category: lockedCategory ? undefined : filters.category }, { format: s.v || undefined, page: undefined })}
              className="vt-chip" aria-current={(filters.format ?? '') === s.v ? 'true' : undefined}>{s.l}</Link>)}
          </nav>
          <nav className="vt-chips" aria-label="État de l’événement">
            {STATUS.map((s) => <Link key={s.v} href={hrefWith(base, { ...filters, category: lockedCategory ? undefined : filters.category }, { status: s.v || undefined, page: undefined })}
              className="vt-chip" aria-current={(filters.status ?? '') === s.v ? 'true' : undefined}>{s.l}</Link>)}
          </nav>

          {!list ? <Notice tone="error" title="Impossible de charger les événements.">Vérifiez votre connexion puis réessayez.</Notice> : <>
            <p className="vt-result-count" role="status">{plural(list.total, 'événement', 'événements')}{filtered ? ' correspondant à votre recherche' : ''}</p>
            {list.events.length ? <EventGrid events={list.events} /> : (
              <EmptyState title={filtered ? 'Aucun événement ne correspond' : 'Aucun événement publié ici pour l’instant'} mark="?"
                action={filtered ? <Link className="vt-btn vt-btn-outline" href={base}>Effacer les filtres</Link> : <Link className="vt-btn vt-btn-primary" href="/inscription">Publier un événement</Link>}>
                {filtered ? 'Essayez un autre mot-clé ou retirez un filtre.' : 'Les événements publics apparaîtront ici dès leur publication.'}
              </EmptyState>)}
            {list.pages > 1 && (
              <nav className="vt-pager" aria-label="Pagination">
                {list.page > 1 ? <Link className="vt-btn vt-btn-outline vt-btn-sm" href={hrefWith(base, { ...filters, category: lockedCategory ? undefined : filters.category }, { page: list.page - 1 })} rel="prev">← Précédent</Link> : <span />}
                <span>Page {list.page} sur {list.pages}</span>
                {list.page < list.pages ? <Link className="vt-btn vt-btn-outline vt-btn-sm" href={hrefWith(base, { ...filters, category: lockedCategory ? undefined : filters.category }, { page: list.page + 1 })} rel="next">Suivant →</Link> : <span />}
              </nav>
            )}
          </>}
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
