'use client';
import Link from 'next/link';
import { dateTime, publicUrls, type MyContest, type Role } from '../../lib/creator';

/**
 * Rubrique « Apparence » : état de publication réel et accès à l'éditeur (phase 3).
 * Le mini-site est facultatif : sans lui, l'événement a sa page standard (affiche, date, lieu, billets ou votes).
 */
export default function SiteTab({ contest, role }: { contest: MyContest; role: Role }) {
  const urls = publicUrls(contest.slug);
  return (
    <section className="panel">
      <h3>Apparence de la page publique <span className="muted small">(facultatif)</span></h3>
      <p className="muted">{contest.sitePublished
        ? 'Ta page personnalisée remplace la page standard de l’événement.'
        : 'Tu n’as rien à faire ici : ton événement a déjà sa page standard, claire et prête à l’emploi (affiche, date, lieu, billets ou votes). Tu peux aussi lui donner l’un des quatre thèmes (Signature, Spotlight, Horizon, Glamour), avec ta palette, tes images et tes rubriques.'}</p>
      <dl className="totals">
        <div><dt>État</dt><dd>{contest.sitePublished ? 'Page personnalisée publiée' : 'Page standard utilisée'}</dd></div>
        {contest.sitePublishedAt && <div><dt>Dernière publication</dt><dd>{dateTime(contest.sitePublishedAt)}</dd></div>}
        <div><dt>Adresse</dt><dd><code>{urls.best}</code></dd></div>
      </dl>
      {contest.moderationHiddenAt && <p className="error small">L’événement est masqué par la modération VOTALLY : la page n’est pas accessible au public.</p>}
      <div className="actions">
        {role !== 'viewer'
          ? <Link className={`btn ${contest.sitePublished ? 'btn-primary' : 'btn-outline'}`} href={`/espace/${contest.id}/site`}>{contest.sitePublished ? 'Modifier l’apparence' : 'Personnaliser l’apparence'}</Link>
          : <p className="muted small">La personnalisation est réservée au propriétaire et aux gestionnaires.</p>}
        {contest.status !== 'draft' && <a className="btn btn-ghost" href={urls.path} target="_blank" rel="noopener noreferrer">Voir la page publique</a>}
      </div>
    </section>
  );
}
