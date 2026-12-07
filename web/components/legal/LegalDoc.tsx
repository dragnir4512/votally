import Link from 'next/link';
import type { ReactNode } from 'react';
import PublicHeader from '../public/PublicHeader';
import PublicFooter from '../public/PublicFooter';
import { isPlaceholder, LEGAL, LEGAL_PAGES } from '../../lib/legal';
import './legal.css';

export type LegalSection = { id: string; title: string; body: ReactNode };

/** Valeur légale : surlignée tant qu'elle reste à compléter. */
export function V({ children }: { children: string }) {
  return isPlaceholder(children) ? <mark className="lg-todo" title="À compléter avant la mise en production">{children}</mark> : <>{children}</>;
}

/** Mise en page commune des pages légales : en-tête, sommaire, sections numérotées. */
export default function LegalDoc({ current, title, intro, sections }: {
  current: string; title: string; intro: ReactNode; sections: LegalSection[];
}) {
  return (
    <div className="vt-page lg">
      <PublicHeader />
      <main id="contenu" className="vt-container lg-wrap">
        <nav className="lg-tabs" aria-label="Documents légaux">
          {LEGAL_PAGES.map((p) => <Link key={p.href} href={p.href} aria-current={p.href === current ? 'page' : undefined}>{p.label}</Link>)}
        </nav>
        <header className="lg-head">
          <p className="vt-kicker">Informations légales</p>
          <h1>{title}</h1>
          <p className="lg-date">Dernière mise à jour : {LEGAL.updatedAt}</p>
          <div className="lg-intro">{intro}</div>
        </header>
        <div className="lg-grid">
          <aside className="lg-toc" aria-label="Sommaire">
            <strong>Sommaire</strong>
            <ol>{sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>)}</ol>
          </aside>
          <article className="lg-body">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id}>
                <h2><span>{String(i + 1).padStart(2, '0')}</span>{s.title}</h2>
                {s.body}
              </section>
            ))}
          </article>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
