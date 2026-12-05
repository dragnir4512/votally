import type { Metadata } from 'next';
import DigitalTickets from '../../../../components/DigitalTickets';

export const metadata: Metadata = { title: 'Mes billets — VOTALLY', robots: { index: false, follow: false } };

export default async function TicketsPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  return <DigitalTickets reference={decodeURIComponent(reference)} />;
}
