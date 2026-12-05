import type { Metadata } from 'next';
import Link from 'next/link';
import PublicHeader from '../../components/public/PublicHeader';
import PublicFooter from '../../components/public/PublicFooter';
import { Notice } from '../../components/ui/States';
import { getCatalog, type Catalog } from '../../lib/discovery';
import { plural } from '../../lib/events-ui';

export const metadata: Metadata = { title: 'Catégories — VOTALLY', description: 'Beauté, musique, sport, talents, éducation… Explorez les événements VOTALLY par catégorie.' };
export const revalidate = 60;

export default async function Categories() {
  let catalog: Catalog | null = null;
  try { catalog = await getCatalog(); } catch { /* message ci-dessous */ }
  return (
    <div className="vt-page">
      <PublicHeader current="/categories" />
      <main id="contenu">
        <section className="vt-page-hero"><div className="vt-container">
          <p className="vt-kicker">Catégories</p><h1>Explorez par univers</h1>
          <p className="vt-lead">Chaque événement publié sur VOTALLY est classé par son organisateur dans l’une de ces catégories.</p>
        </div></section>
        <section className="vt-container vt-discovery">
          {!catalog ? <Notice tone="error" title="Impossible de charger les catégories.">Réessayez dans quelques instants.</Notice> : (
            <ul className="vt-cat-grid is-large">
              {catalog.categories.map((c) => (
                <li key={c.code}>
                  <Link href={`/categories/${c.code}`} className={`vt-cat-tile${c.eventsCount ? '' : ' is-empty'}`}>
                    <strong>{c.label}</strong>
                    <span>{c.eventsCount ? plural(c.eventsCount, 'événement publié', 'événements publiés') : 'Aucun événement pour l’instant'}</span>
                    <i aria-hidden="true">→</i>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {catalog && (
            <div className="vt-types">
              <h2>Types d’événements pris en charge</h2>
              <ul>{catalog.eventTypes.map((t) => <li key={t.code}><Link href={`/evenements?type=${t.code}`}><strong>{t.label}</strong><span>{t.eventsCount ? plural(t.eventsCount, 'événement', 'événements') : '—'}</span></Link></li>)}</ul>
            </div>
          )}
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
