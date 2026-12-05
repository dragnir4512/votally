import type { Metadata } from 'next';
import PublicSite, { siteMetadata } from '../../components/site/PublicSite';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return siteMetadata((await params).slug);
}

export default async function ContestPage({ params }: Props) {
  return <PublicSite slug={(await params).slug} />;
}
