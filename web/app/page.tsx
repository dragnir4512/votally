import Link from 'next/link';
import PublicHeader from '../components/public/PublicHeader';
import PublicFooter from '../components/public/PublicFooter';
import EventCard, { EventGrid } from '../components/public/EventCard';
import { EmptyState, Notice } from '../components/ui/States';
import { ThematiqueThumb } from '../components/site/ThematiqueThumb';
import { getCatalog, listEvents, type Catalog, type EventList } from '../lib/discovery';
import { count, plural } from '../lib/events-ui';
import { MAIN_THEMES } from '../lib/site/thematiques';
import { groupsFromApi, isByCategory } from '../lib/ranking';
import { apiBaseUrl } from '../lib/api-url';
import Tally from '../components/ui/Tally';

export const revalidate = 30;

// Types d'événements présentés quand le catalogue n'est pas joignable (mêmes libellés que l'API).
const FALLBACK_TYPES = ['Concours de beauté', 'Élection', 'Awards', 'Festival', 'Compétition sportive', 'Concours de talents', 'Vie étudiante', 'Association'];

const STEPS = [
  { n: '1', title: 'Choisissez votre type d’événement', text: 'Concours de beauté, awards, musique, campus, élection, sport, spectacle… La création s’adapte : catégories proposées, fiches des candidats, règlement pré-rempli.' },
  { n: '2', title: 'Ajoutez vos candidats ou vos billets', text: 'Un nom et une photo par candidat (Miss, Mister ou les deux : vous choisissez), chacun avec son affiche à QR code. Ou une date, un lieu, une affiche et vos offres de billets (Standard, VIP…).' },
  { n: '3', title: 'Publiez et suivez en direct', text: 'Votre page est prête automatiquement et apparaît sur VOTALLY. Votes, ventes de billets, contrôle à l’entrée et recettes se suivent en temps réel. Le mini-site complet reste en option.' },
];

/** Mini-sites : les quatre thèmes proposés à tous les types d'événements. */
const THEME_USE: Record<string, string> = {
  signature: 'Élégant et aéré, pour tous les événements.',
  cinematic: 'Grande photo et fond noir, pour les galas et les concerts.',
  horizon: 'Clair et chiffré, pour les élections, le sport et les conférences.',
  glamour: 'Cadres en forme de porte et tons dorés, pour les soirées de prestige.',
};

type Leader = { name: string; percent: number; tied: boolean; category: string | null } | null;
/** En tête du bulletin mis en avant : seulement si l'organisateur rend les résultats visibles (l'API refuse sinon). */
async function leaderOf(slug: string): Promise<Leader> {
  try {
    const res = await fetch(`${apiBaseUrl()}/public/contests/${encodeURIComponent(slug)}/results`, { next: { revalidate: 30 } });
    if (!res.ok) return null;
    const r = await res.json() as { results: { name: string; rank: number; percent: number; validVotes: number }[]; byCategory?: Parameters<typeof groupsFromApi>[0] };
    const groups = groupsFromApi(r.byCategory as never) as { categoryId: string | null; name: string; results: typeof r.results }[];
    const group = isByCategory(groups) ? groups[0]! : null;      // plusieurs catégories : jamais de classement unique
    const top = (group?.results ?? r.results).filter((x) => x.rank === 1 && x.validVotes > 0);
    return top[0] ? { name: top.length > 1 ? `${top.length} candidats` : top[0].name, percent: top[0].percent, tied: top.length > 1, category: group?.name ?? null } : null;
  } catch { return null; }
}

export default async function Home() {
  let tickets: EventList | null = null; let live: EventList | null = null; let recent: EventList | null = null; let catalog: Catalog | null = null;
  try {
    // Billets en vente d'abord (les plus proches en date), puis les votes en cours.
    [tickets, live, recent, catalog] = await Promise.all([
      listEvents({ format: 'billetterie', status: 'live', sort: 'ending', limit: 6 }),
      listEvents({ format: 'votes', status: 'live', limit: 6 }), listEvents({ sort: 'recent', limit: 3 }), getCatalog()]);
  } catch { /* API injoignable : les blocs dynamiques affichent un message, le reste de la page reste utilisable */ }
  const showcase = live && live.events.length ? live : recent;
  const cats = catalog?.categories.filter((c) => c.eventsCount > 0) ?? [];
  const types = catalog?.eventTypes.length ? catalog.eventTypes.map((t) => t.label) : FALLBACK_TYPES;
  const featuredVote = live?.events[0] ?? null;
  const featuredTicket = tickets?.events.find((e) => e.slug !== featuredVote?.slug) ?? null;
  // totalVotes est nul quand le classement n'est pas (ou plus) public : ne jamais afficher un ancien résultat gardé en cache.
  const leader = featuredVote && featuredVote.totalVotes !== null ? await leaderOf(featuredVote.slug) : null;

  return (
    <div className="vt-page vh">
      <PublicHeader />
      <main id="contenu">
        {/* ---------- Proposition de valeur ---------- */}
        <section className="vh-hero">
          <div className="vt-container vh-hero-grid">
            <div className="vh-hero-copy">
              <h1>Le public a le <em>dernier mot.</em></h1>
              <p className="vh-lead">Votez pour vos favoris, suivez le décompte et réservez vos billets par Mobile Money. Aucun compte à créer.</p>
              <form className="vh-search" action="/evenements" method="get" role="search" aria-label="Rechercher un événement">
                <label className="vt-search"><span className="vt-sr">Rechercher un événement</span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                  <input name="q" placeholder="Un concert, un artiste, une ville…" maxLength={80} />
                </label>
                <button className="vt-btn vt-btn-primary" type="submit">Rechercher</button>
              </form>
              <div className="vh-actions">
                <Link href={tickets && tickets.events.length ? '#billets' : '/evenements?format=billetterie'} className="vt-btn vt-btn-outline">Voir les billets en vente</Link>
                <Link href="/evenements?format=votes&status=live" className="vt-btn vt-btn-outline">Voir les votes en cours</Link>
              </div>
              <p className="vh-login">Vous organisez un événement ? <Link href="/inscription">Créez-le en 5 minutes</Link> · <Link href="/connexion">Se connecter</Link></p>
              {catalog && catalog.totals.events > 0 && (
                <dl className="vh-stats">
                  <div><dt>Événements publiés</dt><dd>{count(catalog.totals.events)}</dd></div>
                  <div><dt>Votes ouverts</dt><dd>{count(catalog.totals.activeEvents)}</dd></div>
                  <div><dt>Participants</dt><dd>{count(catalog.totals.participants)}</dd></div>
                </dl>
              )}
            </div>
            <div className={`vh-visual${featuredVote && featuredTicket ? '' : ' is-single'}`}>
              {featuredTicket && <EventCard e={featuredTicket} />}
              {featuredVote && <EventCard e={featuredVote} leader={leader} />}
              {!featuredVote && !featuredTicket && (
                <div className="bul paper-rose vh-blank"><div><Tally percent={35} groups={2} height={64} /><h2>Chaque voix compte.</h2><p>Quatre traits, un cinquième qui barre : c’est ainsi que l’on dépouille un vote. Le vôtre commence ici.</p><Link href="/inscription" className="vt-btn vt-btn-primary">Créer un événement</Link></div></div>
              )}
            </div>
          </div>
        </section>

        {/* ---------- Types d'événements ---------- */}
        <section className="vh-types" aria-label="Types d’événements">
          <div className="vt-container"><p>Pensé pour</p><ul>{catalog?.eventTypes.length
            ? catalog.eventTypes.map((t) => <li key={t.code}><Link href={`/evenements?type=${t.code}`}>{t.label}{t.eventsCount > 0 && <small>{t.eventsCount}</small>}</Link></li>)
            : types.map((t) => <li key={t}>{t}</li>)}</ul></div>
        </section>

        {/* ---------- Billets en vente : ce que le visiteur vient chercher ---------- */}
        {tickets && tickets.events.length > 0 && (
          <section className="vt-section vh-tickets" id="billets">
            <div className="vt-container">
              <div className="vt-section-head">
                <div><h2>Billets en vente</h2><p className="vt-lead">Choisissez votre événement, payez par Mobile Money ou par carte et recevez vos billets tout de suite.</p></div>
                <Link href="/evenements?format=billetterie&sort=ending" className="vt-link-arrow">Toute la billetterie <span aria-hidden="true">→</span></Link>
              </div>
              <EventGrid events={tickets.events} />
            </div>
          </section>
        )}

        {/* ---------- Vote, résultats, billetterie ---------- */}
        <section className="vt-section vt-section-soft">
          <div className="vt-container">
            <div className="vh-head"><h2>Du premier vote au dernier billet.</h2></div>
            <div className="vh-features">
              <article className="vh-feature">
                <h3>Vote du public</h3>
                <p>Votes gratuits ou payants, packs, limites par période et choix multiples. Le paiement est confirmé avant que le vote ne compte.</p>
              </article>
              <article className="vh-feature">
                <h3>Résultats en direct</h3>
                <p>Classement par catégorie mis à jour en temps réel, ou résultats masqués jusqu’à la clôture : c’est vous qui décidez.</p>
              </article>
              <article className="vh-feature">
                <h3>Billetterie</h3>
                <p>Avec un vote ou en billetterie seule : plusieurs catégories de billets, quotas, ventes en ligne et contrôle à l’entrée.</p>
              </article>
            </div>
          </div>
        </section>

        {/* ---------- Événements publics ---------- */}
        <section className="vt-section">
          <div className="vt-container">
            <div className="vt-section-head">
              <div><h2>{live && live.events.length ? 'Soutenez vos favoris maintenant' : 'Récemment publiés'}</h2></div>
              <Link href="/evenements" className="vt-link-arrow">Tous les événements <span aria-hidden="true">→</span></Link>
            </div>
            {!showcase ? <Notice tone="error" title="Les événements ne peuvent pas être chargés pour le moment.">Réessayez dans quelques instants.</Notice>
              : showcase.events.length ? <EventGrid events={showcase.events} />
                : <EmptyState title="Aucun événement publié pour l’instant" mark="V" action={<Link href="/inscription" className="vt-btn vt-btn-primary">Publier le premier événement</Link>}>Les événements publics apparaîtront ici dès leur publication.</EmptyState>}
            {cats.length > 0 && (
              <ul className="vh-cats" aria-label="Catégories">
                {cats.map((c) => <li key={c.code}><Link href={`/categories/${c.code}`}>{c.label}<span>{plural(c.eventsCount, 'événement', 'événements')}</span></Link></li>)}
              </ul>
            )}
          </div>
        </section>

        {/* ---------- Organisateurs ---------- */}
        <section className="vt-section vt-section-soft">
          <div className="vt-container vh-split">
            <div>
              <p className="vt-kicker">Pour les organisateurs</p>
              <h2>Votre billetterie en ligne en 5 minutes.</h2>
              <p className="vt-lead">Créez l’événement, ajoutez vos billets et publiez : votre page est prête, visible par tous les visiteurs de VOTALLY et facile à partager sur WhatsApp. Votes du public, contrôle des billets à l’entrée et suivi des recettes sont inclus.</p>
              <div className="vt-inline-actions"><Link href="/presentation" className="vt-btn vt-btn-outline">Découvrir VOTALLY</Link><Link href="/inscription" className="vt-btn vt-btn-primary">Créer un compte</Link></div>
            </div>
            <ol className="vh-steps">
              {STEPS.map((s) => <li key={s.n}><span>{s.n}</span><div><h3>{s.title}</h3><p>{s.text}</p></div></li>)}
            </ol>
          </div>
        </section>

        {/* ---------- Mini-sites ---------- */}
        <section className="vt-section vh-sites">
          <div className="vt-container">
            <div className="vh-head">
              <h2>Quatre thèmes pour un site à votre image.</h2>
              <p className="vt-lead">Chaque événement a déjà sa page prête à l’emploi. Pour aller plus loin, choisissez un thème, votre palette, votre logo et vos photos. Vous pouvez en changer à tout moment sans rien perdre.</p>
            </div>
            <ul className="vh-themes">
              {MAIN_THEMES.map((th) => <li key={th.id}><ThematiqueThumb th={th} /><h3>{th.name}</h3><p>{THEME_USE[th.code]}</p></li>)}
            </ul>
          </div>
        </section>

        <section className="vh-cta">
          <div className="vt-container vh-cta-inner">
            <div><h2>Votre prochain événement commence ici.</h2><p>Préparez tout en brouillon, publiez quand vous êtes prêt.</p></div>
            <div className="vh-actions"><Link href="/inscription" className="vt-btn vt-btn-primary vt-btn-lg">Créer mon événement</Link><Link href="/connexion" className="vt-btn vt-btn-outline vt-btn-lg">J’ai déjà un compte</Link></div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
