import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from '../ui/States';

const POINTS = {
  login: { title: 'Votre espace organisateur', items: ['Votes et classement en direct', 'Billetterie et contrôle des entrées', 'Recettes nettes et retraits Mobile Money'] },
  register: { title: 'Créez votre événement en quelques minutes', items: ['Compte et création d’événement gratuits', 'Votes gratuits, payants ou mixtes', 'Commission uniquement sur ce que vous encaissez'] },
  reset: { title: 'Accès sécurisé', items: ['Code de vérification envoyé par email ou SMS', 'Connexion protégée par une double vérification', 'Vos événements restent intacts'] },
} as const;

/** Phase 7 — mise en page des écrans de connexion, d'inscription et de récupération : panneau de marque noir + formulaire. */
export default function AuthShell({ variant, children }: { variant: keyof typeof POINTS; children: ReactNode }) {
  const p = POINTS[variant];
  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <Link href="/" aria-label="VOTALLY, accueil"><Brand inverse /></Link>
        <div className="auth-aside-copy">
          <h2>{p.title}</h2>
          <ul>{p.items.map((i) => <li key={i}><span aria-hidden="true">✓</span>{i}</li>)}</ul>
        </div>
        <p className="auth-aside-foot">Paiements Mobile Money · MTN et Orange</p>
      </aside>
      <main className="auth-main" id="contenu">
        <div className="auth-main-top"><Link href="/" className="auth-mobile-brand" aria-label="VOTALLY, accueil"><Brand /></Link><Link href="/evenements" className="vt-link-quiet">Découvrir les événements</Link></div>
        <div className="auth-main-body">{children}</div>
      </main>
    </div>
  );
}
