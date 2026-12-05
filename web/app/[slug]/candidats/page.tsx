import type { Metadata } from 'next';
import ContestSectionPage from '../../../components/ContestSectionPage';
import { siteMetadata } from '../../../components/site/PublicSite';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return siteMetadata((await params).slug, 'candidates');
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  return <ContestSectionPage slug={slug} section="candidates" />;
}
