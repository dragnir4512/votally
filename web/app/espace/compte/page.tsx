'use client';
import { ArrowLeft, BadgeCheck, Clock, FileWarning, IdCard, Smartphone, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import KycForm from '../../../components/creator/KycForm';
import PayoutPanel from '../../../components/creator/PayoutPanel';
import PayoutDestinations, { type Destination } from '../../../components/creator/PayoutDestinations';
import ContactChannels from '../../../components/creator/ContactChannels';
import { Panel, StatusPill, type Tone } from '../../../components/ui/Kit';
import { api } from '../../../lib/client';
import { dateTime, type Kyc } from '../../../lib/creator';

const KYC_STATUS: Record<string, { label: string; tone: Tone }> = {
  approved: { label: 'Identité vérifiée', tone: 'success' }, pending: { label: 'Vérification en cours', tone: 'warning' },
  rejected: { label: 'Action requise', tone: 'danger' }, none: { label: 'À configurer', tone: 'neutral' },
};

export default function MonCompte() {
  const [kyc, setKyc] = useState<Kyc | null | undefined>(undefined);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const load = useCallback(() => api<{ kyc: Kyc | null }>('/me/kyc').then((r) => setKyc(r.kyc)).catch(() => setKyc(null)), []);
  useEffect(() => { load(); }, [load]);
  const status = KYC_STATUS[kyc?.status ?? 'none'] ?? KYC_STATUS.none!;

  return (
    <div className="vk-page">
      <Link className="vk-back" href="/espace"><ArrowLeft size={16} aria-hidden="true" />Tableau de bord</Link>
      <header className="vk-page-head">
        <div>
          <span className="vk-kicker">Espace organisateur · Paramètres</span>
          <h1>Mon compte</h1>
          <p>Coordonnées de sécurité, vérification d’identité, numéros de retrait et solde.</p>
        </div>
        {kyc !== undefined && <StatusPill tone={status.tone}>{status.label}</StatusPill>}
      </header>

      <ContactChannels />

      {kyc === undefined && <div className="account-loading"><span className="organizer-spinner" />Chargement des informations du compte…</div>}

      {kyc?.status === 'pending' && (
        <Panel icon={Clock} tone="warning" kicker="Dossier transmis" title="Vérification en cours"
          description={<>Ton dossier envoyé le {dateTime(kyc.submittedAt)} est en cours d’examen (48 heures ouvrées). Les retraits seront possibles après validation. Tu peux déjà vérifier tes numéros de retrait ci-dessous.</>} />
      )}
      {kyc?.status === 'rejected' && (
        <Panel icon={FileWarning} tone="danger" kicker="Action nécessaire" title="Dossier à corriger"
          description={<>Motif du refus : <strong>{kyc.rejectionReason}</strong>. Corrige les informations ou les documents concernés, puis soumets un nouveau dossier.</>} />
      )}
      {(kyc === null || kyc?.status === 'rejected') && (
        <Panel icon={IdCard} tone="brand" kicker="Conformité" title="Vérification de l’identité" description="Obligatoire avant le premier retrait. Les documents restent privés.">
          <KycForm onSubmitted={load} />
        </Panel>
      )}
      {kyc?.status === 'approved' && (
        <Panel icon={BadgeCheck} tone="success" kicker="Conformité" title="Identité vérifiée" description="Informations de conformité enregistrées pour ton compte.">
          <div className="vk-identity">
            <div><span>Nom légal vérifié</span><strong>{kyc.legalName}</strong></div>
            <div><span>Type de compte</span><strong>{kyc.type === 'organization' ? 'Organisation' : 'Particulier'}</strong></div>
          </div>
        </Panel>
      )}

      {kyc && kyc.status !== 'rejected' && (
        <Panel icon={Smartphone} tone="info" kicker="Retraits" title="Numéros de retrait"
          description="Un numéro principal et, si tu le souhaites, un numéro secondaire. Chaque numéro est vérifié par un code reçu par SMS ; une modification demande une nouvelle vérification.">
          <PayoutDestinations onChange={setDestinations} />
        </Panel>
      )}

      {kyc?.status === 'approved' && (
        <Panel icon={Wallet} tone="success" kicker="Finances" title="Solde et retraits" description="Ton solde disponible, tes demandes de retrait et leur traitement.">
          <PayoutPanel destinations={destinations} />
        </Panel>
      )}

      <p className="account-security-note">Les documents d’identité sont conservés dans un espace privé et consultés uniquement pour les contrôles nécessaires.</p>
    </div>
  );
}
