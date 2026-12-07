import type { Metadata } from 'next';
import Link from 'next/link';
import LegalDoc, { V, type LegalSection } from '../../../components/legal/LegalDoc';
import { LEGAL } from '../../../lib/legal';

export const metadata: Metadata = {
  title: 'Mentions légales — VOTALLY',
  description: 'Éditeur, hébergeur et contacts de la plateforme VOTALLY.',
};

const sections: LegalSection[] = [
  { id: 'editeur', title: 'Éditeur', body: <ul>
    <li>Société : <V>{LEGAL.company}</V></li>
    <li>Forme et capital : <V>{LEGAL.legalForm}</V></li>
    <li>RCCM : <V>{LEGAL.rccm}</V></li>
    <li>NIU : <V>{LEGAL.niu}</V></li>
    <li>Siège : <V>{LEGAL.address}</V></li>
    <li>Contact : <V>{LEGAL.contactEmail}</V> · <V>{LEGAL.phone}</V></li>
  </ul> },
  { id: 'publication', title: 'Directeur de la publication', body: <p><V>{LEGAL.publisher}</V></p> },
  { id: 'hebergeur', title: 'Hébergement', body: <p>{LEGAL.host}.</p> },
  { id: 'paiement', title: 'Prestataire de paiement', body: <p>Les paiements Mobile Money et par carte sont traités par Mercy Pay (mercy-pay.com). VOTALLY ne conserve aucune donnée de carte bancaire.</p> },
  { id: 'propriete', title: 'Propriété intellectuelle', body: <p>La marque VOTALLY, le logiciel, la charte graphique et les modèles de mini-sites sont protégés. Les contenus publiés par les organisateurs (textes, photos, logos) restent leur propriété ou celle de leurs auteurs ; ils sont affichés sous leur responsabilité.</p> },
  { id: 'signalement', title: 'Signaler un contenu', body: <p>Pour signaler un contenu illicite ou une fraude, écrivez à <V>{LEGAL.contactEmail}</V> en indiquant l’adresse de la page concernée. Voir aussi les <Link href="/legal/conditions">conditions générales</Link> et la <Link href="/legal/confidentialite">politique de confidentialité</Link>.</p> },
];

export default function MentionsLegalesPage() {
  return <LegalDoc current="/legal/mentions-legales" title="Mentions légales" sections={sections} intro={<p>Informations sur l’éditeur et l’hébergeur de la plateforme VOTALLY.</p>} />;
}
