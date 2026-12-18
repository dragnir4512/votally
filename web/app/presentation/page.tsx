import type { Metadata } from 'next';
import Link from 'next/link';
import PublicHeader from '../../components/public/PublicHeader';
import PublicFooter from '../../components/public/PublicFooter';
import { getCatalog, type Catalog } from '../../lib/discovery';

export const metadata: Metadata = { title: 'Présentation — VOTALLY pour les organisateurs', description: 'Créez votre événement, ouvrez les votes, vendez vos billets et suivez vos recettes avec VOTALLY.' };
export const revalidate = 300;

const MODULES = [
  { t: 'Participants', d: 'Candidats, artistes, équipes ou nommés : fiches avec photo, description et page de partage individuelle.' },
  { t: 'Votes gratuits et payants', d: 'Vote gratuit limité par numéro, vote payant à l’unité ou par packs, plusieurs choix par vote si vous le souhaitez.' },
  { t: 'Résultats', d: 'Classement en temps réel, à la clôture ou masqué : vous décidez de ce que le public voit.' },
  { t: 'Billetterie', d: 'Offres, quotas, codes réservés, billets numériques avec QR code et contrôle à l’entrée depuis un téléphone.' },
  { t: 'Mini-site', d: 'Un site dédié à votre événement, avec thèmes, sections, galerie et domaine personnalisé.' },
  { t: 'Tableau de bord', d: 'Votes, ventes, recettes nettes séparées votes / billets, export CSV et équipe avec rôles.' },
];

const FAQ = [
  { q: 'Combien coûte VOTALLY ?', a: 'La création d’un compte et d’un événement est gratuite. VOTALLY prélève une commission uniquement sur les votes payants et les billets vendus.' },
  { q: 'Comment le public paie-t-il ?', a: 'Par Mobile Money (MTN Mobile Money et Orange Money) via notre prestataire de paiement. Le montant est toujours calculé par le serveur, jamais par le navigateur.' },
  { q: 'Quand puis-je retirer mes recettes ?', a: 'Après vérification de votre identité (KYC), depuis la page Finances de votre espace, vers votre compte Mobile Money.' },
  { q: 'Mon événement doit-il apparaître dans « Découvrir » ?', a: 'Vous choisissez. Un événement public peut être retiré de la découverte dans ses paramètres ; un événement privé n’y apparaît jamais.' },
];


export default async function Presentation() {
  let catalog: Catalog | null = null;
  try { catalog = await getCatalog(); } catch { /* les tarifs ne s'affichent pas si l'API est injoignable */ }
  return (
    <div className="vt-page">
      <PublicHeader current="/presentation" />
      <main id="contenu">
        <section className="vt-hero is-compact">
          <div className="vt-hero-inner is-single">
            <div className="vt-hero-copy">
              <p className="vt-eyebrow"><i aria-hidden="true" />Pour les organisateurs</p>
              <h1>Organisez. Faites voter.<br /><em>Encaissez.</em></h1>
              <p className="vt-hero-lead">VOTALLY est la plateforme camerounaise des événements participatifs : votes du public, résultats transparents, billetterie et paiements Mobile Money, dans un seul espace.</p>
              <div className="vt-hero-actions"><Link href="/inscription" className="vt-btn vt-btn-primary vt-btn-lg">Créer mon compte</Link><Link href="/evenements" className="vt-btn vt-btn-inverse vt-btn-lg">Voir des événements</Link></div>
            </div>
          </div>
        </section>

        <section className="vt-section">
          <div className="vt-container">
            <div className="vt-section-head"><div><p className="vt-kicker">Fonctionnalités</p><h2>Tout ce qu’il faut, rien de superflu</h2></div></div>
            <ul className="vt-feature-grid">{MODULES.map((m, i) => <li key={m.t}><span>{String(i + 1).padStart(2, '0')}</span><h3>{m.t}</h3><p>{m.d}</p></li>)}</ul>
          </div>
        </section>

        {catalog && (
          <section className="vt-section vt-section-soft">
            <div className="vt-container">
              <div className="vt-section-head"><div><p className="vt-kicker">Types d’événements</p><h2>Un parcours adapté à chaque événement</h2><p className="vt-lead">Le type choisi à la création règle le vocabulaire et les rubriques proposées.</p></div></div>
              <ul className="vt-type-list">{catalog.eventTypes.map((t) => <li key={t.code}><strong>{t.label}</strong><span>{t.participantLabelPlural}</span></li>)}</ul>
            </div>
          </section>
        )}

        <section className="vt-section">
          <div className="vt-container vt-split">
            <div><p className="vt-kicker">Tarifs</p><h2>Des commissions imbattables pour maximiser vos revenus.</h2>
              <p className="vt-lead">Profitez de commissions parmi les plus compétitives du marché : pas d’abonnement, pas de frais de création, et vos recettes nettes visibles en temps réel. Les conditions exactes vous sont présentées à la création de votre événement.</p>
              <div className="vt-inline-actions"><Link className="vt-btn vt-btn-primary" href="/inscription">Créer mon événement</Link><Link className="vt-link-arrow" href="/legal/conditions">Conditions détaillées →</Link></div></div>
            <div className="vt-pricing vt-pricing-plain">
              <div><strong>0 FCFA</strong><span>pour ouvrir un compte et créer vos événements</span></div>
              <div><strong>Aucun abonnement</strong><span>vous ne payez que lorsque vous encaissez</span></div>
              <div><strong>Retraits libres</strong><span>vers MTN Mobile Money ou Orange Money, à tout moment</span></div>
            </div>
          </div>
        </section>

        <section className="vt-section vt-section-soft">
          <div className="vt-container vt-narrow">
            <p className="vt-kicker">Questions fréquentes</p><h2>Bon à savoir</h2>
            <div className="vt-faq">{FAQ.map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
          </div>
        </section>

        <section className="vt-band">
          <div className="vt-container vt-band-inner">
            <div><p className="vt-kicker">Lancez-vous</p><h2>Votre événement en ligne aujourd’hui.</h2></div>
            <div className="vt-inline-actions"><Link href="/inscription" className="vt-btn vt-btn-primary vt-btn-lg">Créer mon événement</Link></div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
