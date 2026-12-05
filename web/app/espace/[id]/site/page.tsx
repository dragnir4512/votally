import type { Metadata } from 'next';
import SiteEditor from '../../../../components/editor/SiteEditor';
import '../../../editor.css';

export const metadata: Metadata = { title: 'Éditeur du mini-site — VOTALLY', robots: { index: false, follow: false } };

export default async function EditeurSite({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SiteEditor id={id} />;
}
