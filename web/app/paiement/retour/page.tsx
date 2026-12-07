import { Suspense } from 'react';
import type { Metadata } from 'next';
import RetourPaiementClient from './RetourPaiementClient';

export const metadata: Metadata = { title: 'Paiement — VOTALLY', robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={<p style={{ padding: 24 }}>Chargement…</p>}>
      <RetourPaiementClient />
    </Suspense>
  );
}
