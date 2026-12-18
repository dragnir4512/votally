import type { Metadata } from 'next';
import DraftPreview from '../../../../../components/editor/DraftPreview';

export const metadata: Metadata = { title: 'Aperçu du mini-site — VOTALLY', robots: { index: false, follow: false } };

export default async function ApercuSite({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DraftPreview id={id} />;
}
