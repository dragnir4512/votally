import Link from 'next/link';
import InstallApp from '../pwa/InstallApp';
import { Brand } from '../ui/States';

/** En-tête des pages publiques de VOTALLY. Le menu mobile fonctionne sans JavaScript (<details>). */
const LINKS = [
  { href: '/evenements', label: 'Découvrir' },
  { href: '/evenements?format=billetterie', label: 'Billetterie' },
  { href: '/categories', label: 'Catégories' },
  { href: '/presentation', label: 'Organisateurs' },
];

export default function PublicHeader({ current }: { current?: string }) {
  return (
    <header className="vt-header">
      <div className="vt-header-inner">
        <Link href="/" className="vt-header-brand" aria-label="VOTALLY, accueil"><Brand /></Link>
        <nav className="vt-header-nav" aria-label="Navigation principale">
          {LINKS.map((l) => <Link key={l.href} href={l.href} aria-current={current === l.href ? 'page' : undefined}>{l.label}</Link>)}
        </nav>
        <div className="vt-header-actions">
          <Link href="/connexion" className="vt-link-quiet">Connexion</Link>
          <Link href="/inscription" className="vt-btn vt-btn-primary vt-btn-sm">Créer un événement</Link>
        </div>
        <details className="vt-header-mobile">
          <summary aria-label="Ouvrir le menu"><span aria-hidden="true" /></summary>
          <nav aria-label="Navigation mobile">
            {LINKS.map((l) => <Link key={l.href} href={l.href} aria-current={current === l.href ? 'page' : undefined}>{l.label}</Link>)}
            <Link href="/connexion">Connexion</Link>
            <Link href="/inscription" className="vt-btn vt-btn-primary">Créer un événement</Link>
            <InstallApp />
          </nav>
        </details>
      </div>
    </header>
  );
}
