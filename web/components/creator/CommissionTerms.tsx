'use client';
import { FileText, Receipt } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { xaf } from '../../lib/creator';
import type { Catalog } from '../../lib/discovery';

const pct = (bps: number) => `${(bps / 100).toLocaleString('fr-FR')} %`;

/**
 * Conditions financières présentées UNE fois, au moment de la création (capture 2) : taux réels lus dans l'API
 * (jamais écrits en dur), frais de paiement, retraits. Les tableaux de bord n'affichent plus les pourcentages.
 */
export default function CommissionTerms({ scope = 'all' }: { scope?: 'votes' | 'tickets' | 'all' }) {
  const [pricing, setPricing] = useState<Catalog['pricing'] | null>(null);
  useEffect(() => { api<Catalog>('/public/catalog').then((c) => setPricing(c.pricing)).catch(() => setPricing(null)); }, []);
  return (
    <details className="vk-terms">
      <summary><Receipt size={18} aria-hidden="true" /><span><strong>Conditions financières</strong><small>Ce que VOTALLY prélève et quand tu es payé</small></span></summary>
      <dl>
        {scope !== 'tickets' && <div><dt>Votes payants</dt><dd>{pricing ? `Commission de ${pct(pricing.voteCommissionBps)} du prix des votes` : 'Commission sur le prix des votes'}</dd></div>}
        {scope !== 'votes' && <div><dt>Billets vendus</dt><dd>{pricing ? `Commission de ${pct(pricing.ticketCommissionBps)} du prix des billets` : 'Commission sur le prix des billets'}</dd></div>}
        <div><dt>Votes gratuits et création</dt><dd>Gratuits, sans abonnement</dd></div>
        <div><dt>Frais de paiement</dt><dd>Payés par le votant ou l’acheteur, en plus du prix affiché</dd></div>
        <div><dt>Retraits</dt><dd>À tout moment vers Mobile Money{pricing?.minPayoutXaf ? `, dès ${xaf(pricing.minPayoutXaf)}` : ''}, après vérification de ton identité</dd></div>
      </dl>
      <p><FileText size={14} aria-hidden="true" />Montants nets visibles en temps réel dans ton tableau de bord. <Link href="/legal/conditions" target="_blank">Conditions d’utilisation</Link></p>
    </details>
  );
}
