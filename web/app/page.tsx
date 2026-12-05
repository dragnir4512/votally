import Link from 'next/link';
import PublicHeader from '../components/public/PublicHeader';
import PublicFooter from '../components/public/PublicFooter';
import { EventGrid } from '../components/public/EventCard';
import { EmptyState, Notice } from '../components/ui/States';
import { getCatalog, listEvents, type Catalog, type EventList } from '../lib/discovery';
import { count, plural } from '../lib/events-ui';

export const revalidate = 30;

const STEPS = [
  { n: '01', title: 'Choisissez votre type d’événement', text: 'Concours, élection, awards, festival, compétition sportive… VOTALLY adapte les rubriques et le vocabulaire.' },
  { n: '02', title: 'Configurez et publiez', text: 'Participants, règles de vote, billetterie et mini-site : tout se prépare en brouillon avant la mise en ligne.' },
  { n: '03', title: 'Suivez en direct', text: 'Votes, classement, ventes de billets et recettes nettes sont visibles en temps réel dans votre tableau de bord.' },
];

export default async function Home() {
  let live: EventList | null = null; let recent: EventList | null = null; let catalog: Catalog | null = null;
  try {
    [live, recent, catalog] = await Promise.all([listEvents({ status: 'live', limit: 6 }), listEvents({ sort: 'recent', limit: 3 }), getCatalog()]);
  } catch { /* API injoignable : les blocs dynamiques affichent un message, le reste de la page reste utilisable */ }
  const featured = live?.events[0] ?? recent?.events[0] ?? null;
  const showcase = live && live.events.length ? live : recent;
  const cats = catalog?.categories.filter((c) => c.eventsCount > 0) ?? [];

  return (
    <div className="vt-page">
      <PublicHeader />
      <main id="contenu">
        <section className="vt-hero">
          <div className="vt-hero-inner">
            <div className="vt-hero-copy">
              <p className="vt-eyebrow"><i aria-hidden="true" />Vote en ligne · Résultats · Billetterie</p>
              <h1>Le public a<br />le <em>dernier mot.</em></h1>
              <p className="vt-hero-lead">VOTALLY réunit le vote du public, les résultats en direct et la billetterie de vos concours, élections, cérémonies et festivals. Paiement par Mobile Money.</p>
              <div className="vt-hero-actions">
                <Link href="/evenements" className="vt-btn vt-btn-primary vt-btn-lg">Découvrir les événements</Link>
                <Link href="/inscription" className="vt-btn vt-btn-inverse vt-btn-lg">Créer mon événement</Link>
              </div>
              {catalog && catalog.totals.events > 0 && (
                <dl className="vt-hero-stats">
                  <div><dt>Événements publiés</dt><dd>{count(catalog.totals.events)}</dd></div>
                  <div><dt>Votes ouverts</dt><dd>{count(catalog.totals.activeEvents)}</dd></div>
                  <div><dt>Participants</dt><dd>{count(catalog.totals.participants)}</dd></div>
                </dl>
              )}
            </div>
            {featured ? (
              <Link href={`/${featured.slug}`} className="vt-hero-feature" aria-label={`Voir ${featured.name}`}>
                <span className="vt-hero-feature-label">{featured.phase === 'live' ? 'En ce moment' : 'À la une'}</span>
                <strong>{featured.name}</strong>
                <span className="vt-hero-feature-meta">{featured.eventType.label}{featured.location ? ` · ${featured.location}` : ''}</span>
                <span className="vt-hero-feature-facts">
                  <span><b>{count(featured.participantsCount)}</b> {featured.eventType.participantLabelPlural.toLowerCase()}</span>
                  {featured.totalVotes !== null && <span><b>{count(featured.totalVotes)}</b> votes</span>}
                </span>
                <span className="vt-hero-feature-cta">{featured.phase === 'live' ? 'Voter maintenant' : 'Voir l’événement'} <span aria-hidden="true">→</span></span>
              </Link>
            ) : (
              <div className="vt-hero-feature is-static" aria-hidden="true">
                <span className="vt-hero-feature-label">Votre événement ici</span>
                <strong>Une page publique, un lien, une communauté.</strong>
                <span className="vt-hero-feature-meta">Publiez votre premier événement pour qu’il apparaisse sur VOTALLY.</span>
              </div>
            )}
          </div>
        </section>

        <section className="vt-section">
          <div className="vt-container">
            <div className="vt-section-head">
              <div><p className="vt-kicker">{live && live.events.length ? 'Votes en cours' : 'Derniers événements'}</p><h2>{live && live.events.length ? 'Soutenez vos favoris maintenant' : 'Récemment publiés'}</h2></div>
              <Link href="/evenements" className="vt-link-arrow">Tous les événements <span aria-hidden="true">→</span></Link>
            </div>
            {!showcase ? <Notice tone="error" title="Les événements ne peuvent pas être chargés pour le moment.">Réessayez dans quelques instants.</Notice>
              : showcase.events.length ? <EventGrid events={showcase.events} />
                : <EmptyState title="Aucun événement publié pour l’instant" mark="V" action={<Link href="/inscription" className="vt-btn vt-btn-primary">Publier le premier événement</Link>}>Les événements publics apparaîtront ici dès leur publication.</EmptyState>}
          </div>
        </section>

        {cats.length > 0 && (
          <section className="vt-section vt-section-soft">
            <div className="vt-container">
              <div className="vt-section-head">
                <div><p className="vt-kicker">Catégories</p><h2>Explorez par univers</h2></div>
                <Link href="/categories" className="vt-link-arrow">Toutes les catégories <span aria-hidden="true">→</span></Link>
              </div>
              <ul className="vt-cat-grid">
                {cats.map((c) => <li key={c.code}><Link href={`/categories/${c.code}`} className="vt-cat-tile"><strong>{c.label}</strong><span>{plural(c.eventsCount, 'événement', 'événements')}</span><i aria-hidden="true">→</i></Link></li>)}
              </ul>
            </div>
          </section>
        )}

        <section className="vt-section">
          <div className="vt-container vt-split">
            <div>
              <p className="vt-kicker">Pour les organisateurs</p>
              <h2>Du lancement au résultat, sans friction.</h2>
              <p className="vt-lead">Un espace unique pour créer l’événement, accueillir les votes payants et gratuits, vendre des billets et suivre vos recettes.</p>
              <div className="vt-inline-actions"><Link href="/presentation" className="vt-btn vt-btn-outline">Découvrir VOTALLY</Link><Link href="/inscription" className="vt-btn vt-btn-primary">Créer un compte</Link></div>
            </div>
            <ol className="vt-steps">
              {STEPS.map((s) => <li key={s.n}><span>{s.n}</span><div><h3>{s.title}</h3><p>{s.text}</p></div></li>)}
            </ol>
          </div>
        </section>

        <section className="vt-band">
          <div className="vt-container vt-band-inner">
            <div><p className="vt-kicker">Prêt à vous lancer ?</p><h2>Votre prochain événement commence ici.</h2></div>
            <div className="vt-inline-actions"><Link href="/inscription" className="vt-btn vt-btn-primary vt-btn-lg">Créer mon événement</Link><Link href="/connexion" className="vt-btn vt-btn-inverse vt-btn-lg">J’ai déjà un compte</Link></div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
