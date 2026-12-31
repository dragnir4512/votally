import Link from 'next/link';
import InstallApp from '../pwa/InstallApp';
import { Brand } from '../ui/States';

export default function PublicFooter() {
  return (
    <footer className="vt-footer">
      <div className="vt-footer-inner">
        <div className="vt-footer-brand">
          <Brand inverse />
          <p>La plateforme des événements où le public a le dernier mot : votes, résultats et billetterie.</p>
          <InstallApp />
        </div>
        <nav aria-label="Public">
          <strong>Public</strong>
          <Link href="/evenements">Découvrir les événements</Link>
          <Link href="/evenements?status=live">Votes en cours</Link>
          <Link href="/categories">Catégories</Link>
        </nav>
        <nav aria-label="Organisateurs">
          <strong>Organisateurs</strong>
          <Link href="/presentation">Présentation de VOTALLY</Link>
          <Link href="/inscription">Créer un compte</Link>
          <Link href="/connexion">Se connecter</Link>
        </nav>
        <nav aria-label="Informations légales">
          <strong>Informations</strong>
          <Link href="/legal/conditions">Conditions générales</Link>
          <Link href="/legal/confidentialite">Confidentialité</Link>
          <Link href="/legal/mentions-legales">Mentions légales</Link>
        </nav>
      </div>
      <div className="vt-footer-bottom"><span>© {new Date().getFullYear()} VOTALLY</span><span>Paiements Mobile Money sécurisés</span></div>
    </footer>
  );
}
