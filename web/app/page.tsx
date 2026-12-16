import Link from 'next/link';
import PublicHeader from '../components/public/PublicHeader';
import PublicFooter from '../components/public/PublicFooter';
import { EventGrid } from '../components/public/EventCard';
import HomeMotion from '../components/public/HomeMotion';
import { EmptyState, Notice } from '../components/ui/States';
import { ThematiqueThumb } from '../components/site/ThematiqueThumb';
import { getCatalog, listEvents, type Catalog, type EventList } from '../lib/discovery';
import { count, plural } from '../lib/events-ui';
import { UNIVERSES, thematiquesOf, type UniverseId } from '../lib/site/thematiques';

export const revalidate = 30;

// Types d'événements présentés quand le catalogue n'est pas joignable (mêmes libellés que l'API).
const FALLBACK_TYPES = ['Concours de beauté', 'Élection', 'Awards', 'Festival', 'Compétition sportive', 'Concours de talents', 'Vie étudiante', 'Association'];

const STEPS = [
  { n: '01', title: 'Choisissez votre type d’événement', text: 'Concours de beauté, awards, musique, campus, élection, sport… La création s’adapte : catégories proposées, fiches des candidats, règlement pré-rempli.' },
  { n: '02', title: 'Ajoutez vos candidats', text: 'Un nom, une photo, quelques détails. Miss, Mister ou les deux : vous choisissez. Chaque candidat reçoit sa page, son lien et son affiche avec QR code.' },
  { n: '03', title: 'Publiez et suivez en direct', text: 'Votre page publique est prête tout de suite, à vos couleurs. Votes, classement, billets et recettes se suivent en temps réel. Le mini-site complet reste en option.' },
];

const SHOWCASE: UniverseId[] = ['beaute', 'musique', 'sport', 'academique', 'culture', 'evenement'];

export default async function Home() {
  let live: EventList | null = null; let recent: EventList | null = null; let catalog: Catalog | null = null;
  try {
    [live, recent, catalog] = await Promise.all([listEvents({ status: 'live', limit: 6 }), listEvents({ sort: 'recent', limit: 3 }), getCatalog()]);
  } catch { /* API injoignable : les blocs dynamiques affichent un message, le reste de la page reste utilisable */ }
  const showcase = live && live.events.length ? live : recent;
  const cats = catalog?.categories.filter((c) => c.eventsCount > 0) ?? [];
  const types = catalog?.eventTypes.length ? catalog.eventTypes.map((t) => t.label) : FALLBACK_TYPES;
  const glamour = thematiquesOf('beaute')[2]!; const festival = thematiquesOf('musique')[1]!;

  return (
    <div className="vt-page vh">
      <HomeMotion />
      <PublicHeader />
      <main id="contenu">
        {/* ---------- Proposition de valeur ---------- */}
        <section className="vh-hero">
          <div className="vt-container vh-hero-grid">
            <div className="vh-hero-copy">
              <p className="vh-pill"><span aria-hidden="true" />Vote en ligne · Mini-sites · Billetterie</p>
              <h1>Le public a le <em>dernier mot.</em></h1>
              <p className="vh-lead">VOTALLY réunit le vote du public, les résultats en direct, la billetterie et un mini-site à votre image pour vos concours, élections, cérémonies et festivals. Paiement par Mobile Money.</p>
              <div className="vh-actions">
                <Link href="/inscription" className="vt-btn vt-btn-primary vt-btn-lg">Créer mon événement</Link>
                <Link href="/evenements" className="vt-btn vt-btn-outline vt-btn-lg">Découvrir les événements</Link>
              </div>
              <p className="vh-login">Déjà organisateur ? <Link href="/connexion">Se connecter</Link></p>
              {catalog && catalog.totals.events > 0 && (
                <dl className="vh-stats">
                  <div><dt>Événements publiés</dt><dd>{count(catalog.totals.events)}</dd></div>
                  <div><dt>Votes ouverts</dt><dd>{count(catalog.totals.activeEvents)}</dd></div>
                  <div><dt>Participants</dt><dd>{count(catalog.totals.participants)}</dd></div>
                </dl>
              )}
            </div>
            <div className="vh-visual" aria-hidden="true">
              <div className="vh-device vh-device-main">
                <div className="vh-device-bar"><i /><i /><i /><span>votally.com/miss-afrique</span></div>
                <ThematiqueThumb th={glamour} />
              </div>
              <div className="vh-device vh-device-phone"><ThematiqueThumb th={festival} /></div>
              <div className="vh-float vh-float-vote"><b>Vote confirmé</b><span>5 votes · Mobile Money</span></div>
              <div className="vh-float vh-float-rank">
                <b>Classement en direct</b>
                <ol><li><span>1</span>Awa M.<i style={{ width: '82%' }} /></li><li><span>2</span>Brenda T.<i style={{ width: '58%' }} /></li><li><span>3</span>Chantal N.<i style={{ width: '41%' }} /></li></ol>
              </div>
            </div>
          </div>
        </section>

        {/* ---------- Types d'événements ---------- */}
        <section className="vh-types" aria-label="Types d’événements">
          <div className="vt-container"><p>Pensé pour</p><ul>{catalog?.eventTypes.length
            ? catalog.eventTypes.map((t) => <li key={t.code}><Link href={`/evenements?type=${t.code}`}>{t.label}{t.eventsCount > 0 && <small>{t.eventsCount}</small>}</Link></li>)
            : types.map((t) => <li key={t}>{t}</li>)}</ul></div>
        </section>

        {/* ---------- Mini-sites ---------- */}
        <section className="vt-section vh-sites">
          <div className="vt-container">
            <div className="vh-head">
              <p className="vt-kicker">Mini-sites</p>
              <h2>Un site unique pour chaque événement.</h2>
              <p className="vt-lead">Chaque univers propose trois thématiques vraiment différentes : mise en page, typographie, cartes des participants, podium et navigation. Vos couleurs, votre logo et vos images font le reste.</p>
            </div>
            <ul className="vh-universes">
              {SHOWCASE.map((u) => (
                <li key={u} className="vh-reveal">
                  <div className="vh-universe-head"><h3>{UNIVERSES[u].label}</h3><span>{UNIVERSES[u].hint}</span></div>
                  <ul className="vh-thumbs">
                    {thematiquesOf(u).map((th) => <li key={th.id}><ThematiqueThumb th={th} /><span>{th.name}</span></li>)}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---------- Vote, résultats, billetterie ---------- */}
        <section className="vt-section vt-section-soft">
          <div className="vt-container">
            <div className="vh-head"><p className="vt-kicker">Tout au même endroit</p><h2>Du premier vote au dernier billet.</h2></div>
            <div className="vh-features">
              <article className="vh-feature vh-reveal">
                <div className="vh-feature-art vh-art-vote" aria-hidden="true"><span className="is-on">1 vote</span><span>5 votes</span><span>10 votes</span><b>Payer par Mobile Money</b></div>
                <h3>Vote du public</h3>
                <p>Votes gratuits ou payants, packs, limites par période et choix multiples. Le paiement est confirmé avant que le vote ne compte.</p>
              </article>
              <article className="vh-feature vh-reveal">
                <div className="vh-feature-art vh-art-rank" aria-hidden="true"><i style={{ height: '62%' }} /><i style={{ height: '92%' }} /><i style={{ height: '46%' }} /></div>
                <h3>Résultats en direct</h3>
                <p>Podium et classement complet mis à jour en temps réel, ou résultats masqués jusqu’à la clôture : c’est vous qui décidez.</p>
              </article>
              <article className="vh-feature vh-reveal">
                <div className="vh-feature-art vh-art-ticket" aria-hidden="true"><div><b>Soirée de gala</b><span>Billet Standard · N° 0142</span></div><i /></div>
                <h3>Billetterie</h3>
                <p>Avec un vote ou en billetterie seule (concerts, soirées, conférences) : plusieurs catégories de billets, quotas, ventes en ligne et contrôle à l’entrée.</p>
                <Link href="/evenements?format=billetterie" className="vt-link-arrow">Billets en vente <span aria-hidden="true">→</span></Link>
              </article>
            </div>
          </div>
        </section>

        {/* ---------- Événements publics ---------- */}
        <section className="vt-section">
          <div className="vt-container">
            <div className="vt-section-head">
              <div><p className="vt-kicker">{live && live.events.length ? 'Votes en cours' : 'Derniers événements'}</p><h2>{live && live.events.length ? 'Soutenez vos favoris maintenant' : 'Récemment publiés'}</h2></div>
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
              <h2>Du lancement au résultat, sans friction.</h2>
              <p className="vt-lead">Un espace unique pour créer l’événement, composer son mini-site, accueillir les votes payants et gratuits, vendre des billets et suivre vos recettes.</p>
              <div className="vt-inline-actions"><Link href="/presentation" className="vt-btn vt-btn-outline">Découvrir VOTALLY</Link><Link href="/inscription" className="vt-btn vt-btn-primary">Créer un compte</Link></div>
            </div>
            <ol className="vh-steps">
              {STEPS.map((s) => <li key={s.n} className="vh-reveal"><span>{s.n}</span><div><h3>{s.title}</h3><p>{s.text}</p></div></li>)}
            </ol>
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
