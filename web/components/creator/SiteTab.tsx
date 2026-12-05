'use client';
import Link from 'next/link';
import { dateTime, publicUrls, type MyContest, type Role } from '../../lib/creator';

/** Rubrique « Mini-site » : état de publication réel et accès à l'éditeur (phase 3). */
export default function SiteTab({ contest, role }: { contest: MyContest; role: Role }) {
  const urls = publicUrls(contest.slug);
  return (
    <section className="panel">
      <h3>Mini-site de l’événement</h3>
      <dl className="totals">
        <div><dt>État</dt><dd>{contest.sitePublished ? 'Publié' : 'Non publié (la page standard de l’événement est affichée)'}</dd></div>
        {contest.sitePublishedAt && <div><dt>Dernière publication</dt><dd>{dateTime(contest.sitePublishedAt)}</dd></div>}
        <div><dt>Adresse</dt><dd><code>{urls.subdomain}</code></dd></div>
      </dl>
      {contest.moderationHiddenAt && <p className="error small">L’événement est masqué par la modération VOTALLY : le mini-site n’est pas accessible au public.</p>}
      <div className="actions">
        {role !== 'viewer'
          ? <Link className="btn btn-primary" href={`/espace/${contest.id}/site`}>Personnaliser le mini-site</Link>
          : <p className="muted small">La personnalisation est réservée au propriétaire et aux gestionnaires.</p>}
        {contest.status !== 'draft' && <a className="btn btn-ghost" href={urls.path} target="_blank" rel="noopener noreferrer">Voir la page publique</a>}
      </div>
    </section>
  );
}
