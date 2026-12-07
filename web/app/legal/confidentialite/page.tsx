import type { Metadata } from 'next';
import Link from 'next/link';
import LegalDoc, { V, type LegalSection } from '../../../components/legal/LegalDoc';
import { LEGAL } from '../../../lib/legal';

export const metadata: Metadata = {
  title: 'Politique de confidentialité — VOTALLY',
  description: 'Données collectées par VOTALLY, finalités, destinataires, durées de conservation et droits des personnes.',
};

const sections: LegalSection[] = [
  { id: 'responsable', title: 'Responsable du traitement', body: <>
    <p>Le responsable du traitement est <V>{LEGAL.company}</V>, <V>{LEGAL.address}</V>. Pour toute question sur vos données : <V>{LEGAL.privacyEmail}</V>.</p>
    <p>Pour les données que l’organisateur saisit lui-même au sujet des participants (noms, photos, biographies), l’organisateur décide de leur usage et en répond auprès des personnes concernées ; VOTALLY les héberge pour son compte.</p>
  </> },
  { id: 'donnees', title: 'Données collectées', body: <table>
    <thead><tr><th>Personnes</th><th>Données</th></tr></thead>
    <tbody>
      <tr><td>Votants</td><td>Numéro de téléphone (conservé sous une forme chiffrée irréversible, plus une version masquée du type +237 6** *** *12), e-mail facultatif, votes choisis, montant payé, date, adresse IP et type de navigateur.</td></tr>
      <tr><td>Acheteurs de billets</td><td>Nom, numéro de téléphone (chiffré de manière irréversible, plus une version masquée), e-mail facultatif, billets achetés, montant, date, statut d’entrée (billet utilisé ou non).</td></tr>
      <tr><td>Organisateurs et leurs équipes</td><td>Nom, e-mail et/ou téléphone, mot de passe (stocké haché, jamais en clair), sessions de connexion (appareil, adresse IP), pièces d’identité et documents d’entreprise pour la vérification d’identité, coordonnées de retrait.</td></tr>
      <tr><td>Participants</td><td>Nom, photo, biographie et informations publiées par l’organisateur.</td></tr>
      <tr><td>Tous</td><td>Journaux techniques et de sécurité (requêtes, erreurs), nécessaires au fonctionnement et à la protection du service.</td></tr>
    </tbody>
  </table> },
  { id: 'paiement', title: 'Données de paiement', body: <p>Les paiements sont réalisés auprès de Mercy Pay. Pour la carte bancaire, le numéro de carte est saisi sur la page sécurisée de Mercy Pay : <strong>VOTALLY n’y a jamais accès</strong>. Nous conservons uniquement la référence du paiement, son montant, son moyen (MTN, Orange, carte) et son statut.</p> },
  { id: 'finalites', title: 'Finalités et fondements', body: <ul>
    <li><strong>Fournir le service</strong> (compter les votes, émettre et contrôler les billets, reverser les sommes aux organisateurs) : exécution du contrat ou des conditions d’utilisation.</li>
    <li><strong>Appliquer les limites de vote et lutter contre la fraude</strong> (un numéro, un plafond ; détection d’abus) : intérêt légitime de VOTALLY et des organisateurs à des résultats sincères.</li>
    <li><strong>Vérifier l’identité des organisateurs avant les retraits</strong> et tenir la comptabilité : obligations légales et prévention du blanchiment.</li>
    <li><strong>Sécuriser la plateforme</strong> (codes de vérification, journaux, limitation des abus) : intérêt légitime.</li>
    <li><strong>Envoyer des messages liés au service</strong> (codes, confirmations) : exécution du service. Nous n’envoyons pas de publicité sans votre accord.</li>
  </ul> },
  { id: 'destinataires', title: 'Destinataires', body: <>
    <p>Vos données ne sont ni vendues ni louées. Elles sont accessibles :</p>
    <ul>
      <li>à l’organisateur de l’événement concerné, pour ses votes et ses ventes. Il voit le nom des acheteurs, leur e-mail s’il est fourni et les numéros <strong>masqués</strong> ; il ne voit jamais les numéros complets des votants ;</li>
      <li>aux équipes VOTALLY habilitées (support, contrôle de la fraude, vérification d’identité), dans la limite de leurs missions ;</li>
      <li>à nos prestataires techniques, qui agissent sur nos instructions :</li>
    </ul>
    <table>
      <thead><tr><th>Prestataire</th><th>Rôle</th></tr></thead>
      <tbody>
        <tr><td>Mercy Pay, MTN, Orange</td><td>Traitement des paiements</td></tr>
        <tr><td>Render</td><td>Hébergement de l’application et de la base de données</td></tr>
        <tr><td><V>[Fournisseur de stockage de fichiers]</V></td><td>Stockage des images et documents</td></tr>
        <tr><td>Resend</td><td>Envoi des e-mails (codes, confirmations)</td></tr>
        <tr><td>SMSPro</td><td>Envoi des SMS (codes de vérification)</td></tr>
        <tr><td>Sentry</td><td>Détection des erreurs techniques</td></tr>
        <tr><td>Google Fonts</td><td>Polices de caractères des mini-sites (votre adresse IP est transmise à Google lors de leur chargement)</td></tr>
      </tbody>
    </table>
    <p>Nous pouvons aussi communiquer des données aux autorités lorsque la loi l’exige.</p>
  </> },
  { id: 'transferts', title: 'Transferts hors du Cameroun', body: <p>Certains prestataires (hébergement, e-mails, suivi des erreurs) traitent des données hors du Cameroun, notamment aux États-Unis ou dans l’Union européenne. Nous choisissons des prestataires offrant des garanties de sécurité reconnues et limitons les données transmises au strict nécessaire.</p> },
  { id: 'conservation', title: 'Durées de conservation', body: <table>
    <thead><tr><th>Données</th><th>Durée</th></tr></thead>
    <tbody>
      <tr><td>Compte organisateur</td><td>Tant que le compte est actif, puis archivage pendant la durée de prescription légale</td></tr>
      <tr><td>Commandes, paiements, votes payants, billets, retraits</td><td>Durée légale de conservation des pièces comptables (10 ans selon le droit comptable OHADA)</td></tr>
      <tr><td>Pièces de vérification d’identité</td><td>Durée de la relation avec l’organisateur, puis durée légale applicable</td></tr>
      <tr><td>Codes de vérification à usage unique</td><td>Supprimés 7 jours après leur expiration</td></tr>
      <tr><td>Compteurs anti-abus (par adresse IP)</td><td>Supprimés 1 jour après leur expiration ; l’adresse IP y est chiffrée</td></tr>
      <tr><td>Journaux techniques</td><td><V>[Durée à définir, par exemple 12 mois]</V></td></tr>
    </tbody>
  </table> },
  { id: 'securite', title: 'Sécurité', body: <ul>
    <li>Échanges chiffrés (HTTPS) ; mots de passe hachés ; numéros de téléphone des votants chiffrés de manière irréversible avec une clé secrète.</li>
    <li>Pièces d’identité stockées en accès privé, jamais publiées.</li>
    <li>Sessions révocables, codes de vérification limités dans le temps, limitation des tentatives de connexion.</li>
    <li>Accès internes restreints et journal des actions sensibles.</li>
  </ul> },
  { id: 'cookies', title: 'Cookies et stockage local', body: <>
    <p>VOTALLY n’utilise <strong>ni cookie publicitaire ni outil de mesure d’audience</strong>. Nous utilisons seulement :</p>
    <ul>
      <li>deux cookies de session, sécurisés et inaccessibles aux scripts, pour garder les organisateurs connectés ;</li>
      <li>un réglage de langue (français ou anglais) enregistré dans votre navigateur.</li>
    </ul>
    <p>Ces éléments sont indispensables au service et ne nécessitent pas de consentement préalable.</p>
  </> },
  { id: 'droits', title: 'Vos droits', body: <>
    <p>Vous pouvez demander l’accès à vos données, leur rectification, leur suppression, la limitation de leur traitement ou vous y opposer, et en obtenir une copie. Écrivez à <V>{LEGAL.privacyEmail}</V> en précisant votre numéro ou votre e-mail, et, si possible, une référence de commande.</p>
    <p>Nous répondons dans un délai d’un mois. Certaines données ne peuvent pas être supprimées tant qu’une obligation légale impose de les conserver (comptabilité, lutte contre la fraude) ; elles sont alors archivées et isolées.</p>
    <p>Vous pouvez aussi saisir l’autorité de protection des données personnelles compétente au Cameroun.</p>
  </> },
  { id: 'mineurs', title: 'Mineurs', body: <p>Les comptes organisateurs sont réservés aux personnes majeures. La publication de l’image ou du nom d’un participant mineur requiert l’autorisation de ses représentants légaux, recueillie par l’organisateur.</p> },
  { id: 'modifications', title: 'Modifications', body: <p>Cette politique peut évoluer. La date de dernière mise à jour figure en haut de la page. Voir aussi les <Link href="/legal/conditions">conditions générales d’utilisation</Link>.</p> },
];

export default function ConfidentialitePage() {
  return (
    <LegalDoc current="/legal/confidentialite" title="Politique de confidentialité" sections={sections}
      intro={<p>Nous collectons le minimum nécessaire pour faire fonctionner les votes et la billetterie. Nous ne vendons aucune donnée, nous ne voyons jamais vos numéros de carte, et les numéros des votants sont conservés chiffrés.</p>} />
  );
}
