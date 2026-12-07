import type { Metadata } from 'next';
import Link from 'next/link';
import LegalDoc, { V, type LegalSection } from '../../../components/legal/LegalDoc';
import { LEGAL } from '../../../lib/legal';

export const metadata: Metadata = {
  title: 'Conditions générales d’utilisation — VOTALLY',
  description: 'Règles d’utilisation de VOTALLY : votes, billetterie, paiements, commissions et reversements aux organisateurs.',
};

const R = LEGAL.rates;

const sections: LegalSection[] = [
  { id: 'objet', title: 'Objet et acceptation', body: <>
    <p>Les présentes conditions générales d’utilisation (les « Conditions ») encadrent l’accès et l’utilisation de la plateforme VOTALLY, éditée par <V>{LEGAL.company}</V> (« VOTALLY », « nous »).</p>
    <p>VOTALLY permet à des organisateurs de créer des événements (concours, élections, cérémonies de récompenses, festivals, compétitions…), de publier un mini-site, de recevoir des votes gratuits ou payants et de vendre des billets.</p>
    <p>L’inscription d’un organisateur, le vote, l’achat d’un billet ou la simple navigation valent acceptation des Conditions en vigueur à cette date. Si vous ne les acceptez pas, n’utilisez pas la plateforme.</p>
  </> },
  { id: 'definitions', title: 'Définitions', body: <ul>
    <li><strong>Organisateur</strong> : personne ou structure qui crée et gère un événement sur VOTALLY.</li>
    <li><strong>Votant</strong> : toute personne qui vote pour un participant, gratuitement ou contre paiement.</li>
    <li><strong>Acheteur</strong> : toute personne qui achète un ou plusieurs billets pour un événement.</li>
    <li><strong>Participant</strong> : candidat, artiste, équipe ou nommé présenté par l’organisateur et pouvant recevoir des votes.</li>
    <li><strong>Mini-site</strong> : page publique d’un événement, personnalisée par l’organisateur.</li>
    <li><strong>Prestataire de paiement</strong> : Mercy Pay, qui traite les paiements Mobile Money et par carte pour le compte de VOTALLY.</li>
  </ul> },
  { id: 'role', title: 'Rôle de VOTALLY et responsabilité de l’organisateur', body: <>
    <p>VOTALLY fournit un outil technique : comptage des votes, encaissement, émission des billets et reversement des sommes dues. VOTALLY n’est pas l’organisateur des événements.</p>
    <p>L’organisateur est seul responsable de son événement, notamment :</p>
    <ul>
      <li>de son règlement, de la sélection des participants et de l’attribution d’éventuels prix ou lots ;</li>
      <li>de la tenue de l’événement physique, de l’accueil du public et du contrôle des billets ;</li>
      <li>de l’exactitude des informations publiées (dates, lieu, prix, conditions d’accès) ;</li>
      <li>du respect des lois applicables à son activité, en particulier en matière de jeux, de fiscalité et de droit à l’image.</li>
    </ul>
    <p>Les résultats affichés reflètent les votes valides enregistrés par la plateforme. L’organisateur reste libre de pondérer ces résultats (jury, notes) s’il l’annonce dans son règlement.</p>
  </> },
  { id: 'comptes', title: 'Comptes organisateurs', body: <>
    <p>La création d’un compte organisateur demande un nom, une adresse e-mail ou un numéro de téléphone vérifié par code, et un mot de passe. Vous vous engagez à fournir des informations exactes et à garder vos identifiants confidentiels. Toute action effectuée depuis votre compte est réputée faite par vous.</p>
    <p>Pour recevoir les sommes collectées, l’organisateur doit faire vérifier son identité (pièce d’identité et, le cas échéant, documents de l’entreprise). VOTALLY peut refuser ou suspendre un retrait tant que cette vérification n’est pas validée.</p>
    <p>L’organisateur peut inviter des membres d’équipe ; il reste responsable de leurs actions sur ses événements.</p>
  </> },
  { id: 'votes', title: 'Votes', body: <>
    <h3>Votes gratuits</h3>
    <p>Lorsque l’organisateur les autorise, les votes gratuits peuvent être limités par numéro de téléphone et par période, et confirmés par un code envoyé par SMS.</p>
    <h3>Votes payants</h3>
    <ul>
      <li>Le prix d’un vote est fixé par l’organisateur, avec un minimum de <V>{R.minVotePrice}</V>. Des packs de plusieurs votes peuvent être proposés.</li>
      <li>Des frais de paiement de <V>{R.paymentFee}</V> s’ajoutent au prix et sont à la charge du votant. Le total exact est affiché <strong>avant</strong> le paiement.</li>
      <li>Un vote payant n’est compté qu’après confirmation du paiement par le prestataire. Une commande non payée expire au bout de <V>{R.orderExpiry}</V> (30 minutes pour la carte).</li>
      <li>Un vote compté est définitif : il ne peut être ni déplacé vers un autre participant, ni remboursé, sauf dans les cas prévus à l’article « Remboursements et litiges ».</li>
      <li>L’organisateur peut fixer un nombre maximum de votes par numéro. Ces limites s’appliquent aussi aux votes payants.</li>
    </ul>
  </> },
  { id: 'billets', title: 'Billetterie', body: <>
    <ul>
      <li>Les catégories de billets, leurs prix, quotas et conditions d’accès sont fixés par l’organisateur et affichés avant l’achat.</li>
      <li>Un billet n’est émis qu’après confirmation du paiement. Aucun billet n’est valable tant que le paiement est en attente.</li>
      <li>Chaque billet porte un QR code unique, accepté <strong>une seule fois</strong> à l’entrée. Ne le partagez pas : la première personne qui le présente est admise.</li>
      <li>Le billet est disponible sur la page « Mes billets » et en PDF. Conservez la référence de commande (TK-…) : elle permet de retrouver vos billets.</li>
      <li>En cas d’annulation ou de report de l’événement, l’organisateur informe les acheteurs et organise les éventuels remboursements, dans les conditions de l’article « Remboursements et litiges ».</li>
    </ul>
  </> },
  { id: 'paiements', title: 'Paiements', body: <>
    <p>Les paiements sont traités par Mercy Pay, par MTN Mobile Money, Orange Money ou carte bancaire (Visa, Mastercard, à partir de <V>{R.cardMinimum}</V>). La carte se saisit sur la page sécurisée du prestataire : <strong>VOTALLY ne reçoit ni ne conserve aucune donnée de carte</strong>.</p>
    <p>Un paiement n’est considéré comme réussi qu’après vérification directe auprès du prestataire. Si votre compte a été débité sans que vos votes ou billets n’apparaissent, contactez-nous avec la référence de commande (VT-… ou TK-…) : la plateforme revérifie automatiquement les paiements en attente, et nous traitons toute anomalie.</p>
    <p>Tous les montants sont exprimés en francs CFA (FCFA).</p>
  </> },
  { id: 'commissions', title: 'Commissions et reversements aux organisateurs', body: <>
    <table>
      <thead><tr><th>Élément</th><th>Taux ou règle en vigueur</th></tr></thead>
      <tbody>
        <tr><td>Commission VOTALLY sur les votes payants</td><td><V>{R.voteCommission}</V> du prix des votes (hors frais de paiement)</td></tr>
        <tr><td>Commission VOTALLY sur les billets</td><td><V>{R.ticketCommission}</V> du prix des billets (hors frais de paiement)</td></tr>
        <tr><td>Frais de paiement</td><td>À la charge du votant ou de l’acheteur, affichés avant paiement</td></tr>
        <tr><td>Montant minimum d’un retrait</td><td><V>{R.payoutMinimum}</V></td></tr>
        <tr><td>Disponibilité des fonds</td><td>Retirables à tout moment, y compris pendant l’événement, dès le minimum atteint</td></tr>
      </tbody>
    </table>
    <p>Le montant net revenant à l’organisateur est visible en temps réel dans son espace. Les frais éventuels de transfert sont indiqués avant la validation de chaque retrait, qui est confirmé par un code.</p>
    <p>VOTALLY peut suspendre un retrait en cas de litige, de soupçon de fraude, de demande d’une autorité ou de vérification d’identité incomplète. Les taux applicables à une commande sont ceux en vigueur au moment du paiement ; toute modification est annoncée aux organisateurs avant de s’appliquer.</p>
  </> },
  { id: 'remboursements', title: 'Remboursements et litiges', body: <>
    <ul>
      <li><strong>Paiement arrivé trop tard</strong> : si un paiement est confirmé après la clôture du vote ou après la libération des places, aucun vote ni billet n’est émis et le montant est inscrit au remboursement.</li>
      <li><strong>Erreur technique</strong> : un débit sans vote ni billet correspondant est remboursé ou régularisé après vérification.</li>
      <li><strong>Annulation d’un événement</strong> : le remboursement des billets incombe à l’organisateur, sur les sommes qui lui reviennent. VOTALLY peut retenir ces sommes pour permettre les remboursements.</li>
      <li><strong>Fraude</strong> : les votes ou achats frauduleux (paiements contestés, robots, contournement des limites) peuvent être annulés et les sommes correspondantes retenues.</li>
    </ul>
    <p>Toute réclamation est à adresser à <V>{LEGAL.contactEmail}</V> avec la référence de commande. Nous recherchons d’abord une solution amiable.</p>
  </> },
  { id: 'contenus', title: 'Contenus publiés', body: <>
    <p>L’organisateur garantit qu’il dispose des droits sur les textes, photos, logos et vidéos qu’il publie, et du consentement des participants à la diffusion de leur nom et de leur image. Pour un participant mineur, l’autorisation de ses représentants légaux est requise.</p>
    <p>L’organisateur accorde à VOTALLY le droit d’héberger et d’afficher ces contenus pour les besoins du service. VOTALLY peut masquer ou retirer tout contenu illicite, trompeur ou contraire aux Conditions, et suspendre l’événement concerné.</p>
  </> },
  { id: 'interdits', title: 'Usages interdits', body: <ul>
    <li>Fausser les votes : robots, scripts, achats avec des moyens de paiement volés, multiplication artificielle des numéros, contournement des limites.</li>
    <li>Publier des contenus illicites, haineux, diffamatoires, à caractère sexuel impliquant des mineurs, ou portant atteinte aux droits d’autrui.</li>
    <li>Tenter d’accéder à des données ou à des comptes qui ne vous appartiennent pas, ou perturber le fonctionnement de la plateforme.</li>
    <li>Revendre des billets au-delà de leur prix sans l’accord de l’organisateur, ou falsifier un billet.</li>
  </ul> },
  { id: 'responsabilite', title: 'Disponibilité et responsabilité', body: <>
    <p>Nous faisons nos meilleurs efforts pour que la plateforme soit disponible et sécurisée, sans pouvoir garantir une disponibilité permanente. Des interruptions peuvent survenir pour maintenance, en cas de panne d’un opérateur Mobile Money, du prestataire de paiement, du réseau ou de l’hébergeur.</p>
    <p>VOTALLY n’est pas responsable du déroulement de l’événement, des décisions de l’organisateur, ni des dommages indirects. Sa responsabilité, si elle était engagée, serait limitée au montant des commissions perçues sur la transaction en cause.</p>
  </> },
  { id: 'suspension', title: 'Suspension et résiliation', body: <>
    <p>VOTALLY peut suspendre ou fermer un compte ou un événement en cas de manquement aux Conditions, de fraude ou de demande d’une autorité. Les sommes légitimement dues à l’organisateur lui restent acquises, sous réserve des remboursements et litiges en cours.</p>
    <p>L’organisateur peut demander la fermeture de son compte à tout moment en nous écrivant. Les données financières sont alors conservées pendant la durée légale.</p>
  </> },
  { id: 'donnees', title: 'Données personnelles', body: <p>Le traitement de vos données est décrit dans la <Link href="/legal/confidentialite">politique de confidentialité</Link>.</p> },
  { id: 'modifications', title: 'Modification des Conditions', body: <p>Nous pouvons faire évoluer les Conditions. La version applicable est celle publiée sur cette page à la date de votre utilisation. Les organisateurs sont prévenus de toute modification importante avant son entrée en vigueur.</p> },
  { id: 'droit', title: 'Droit applicable et litiges', body: <p>Les Conditions sont soumises au droit camerounais. En cas de litige, les parties recherchent d’abord une solution amiable ; à défaut, les tribunaux compétents du ressort du siège de l’éditeur sont saisis, sous réserve des règles impératives protégeant les consommateurs.</p> },
];

export default function ConditionsPage() {
  return (
    <LegalDoc current="/legal/conditions" title="Conditions générales d’utilisation" sections={sections}
      intro={<p>Ces conditions s’appliquent aux organisateurs, aux votants et aux acheteurs de billets. Les points essentiels : un vote ou un billet n’existe qu’après un paiement confirmé, le total est toujours affiché avant de payer, et l’organisateur reste responsable de son événement.</p>} />
  );
}
