import type { PublicSection } from './ContestView';
import PublicSite from './site/PublicSite';

export default async function ContestSectionPage({ slug, section }: { slug: string; section: PublicSection }) {
  return <PublicSite slug={slug} section={section} />;
}
