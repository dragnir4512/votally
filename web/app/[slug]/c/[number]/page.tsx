import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CandidateProfileView from '../../../../components/CandidateProfileView';
import PrivateNotice from '../../../../components/PrivateNotice';
import { mediaUrl } from '../../../../lib/format';
import { absoluteUrl, linkBase, loadContest } from '../../../../lib/server-api';

type Props = { params: Promise<{ slug: string; number: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, number } = await params;
  const r = await loadContest(slug);
  const c = r.kind === 'ok' ? r.data.candidates.find((x) => x.number === Number(number)) : undefined;
  if (r.kind !== 'ok' || !c) return { title: 'VOTALLY' };
  const title = r.data.contest.defaultLocale === 'fr' ? `Vote pour ${c.name} — ${r.data.contest.name}` : `Vote for ${c.name} — ${r.data.contest.name}`;
  const description = c.description?.slice(0, 160) ?? r.data.contest.description?.slice(0, 160) ?? title;
  // Refonte (capture 11) : le lien partagé après un vote ouvre ce profil ; l'aperçu montre la photo du candidat.
  const url = await absoluteUrl(`${await linkBase(slug)}/c/${c.number}`);
  const photo = mediaUrl(c.imageKey) ?? mediaUrl(r.data.contest.bannerKey);
  const image = photo ? await absoluteUrl(photo) : undefined;
  return {
    title, description, alternates: { canonical: url },
    openGraph: { title, description, type: 'profile', url, siteName: r.data.contest.name, ...(image ? { images: [{ url: image, alt: c.name }] } : {}) },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function CandidatePage({ params }: Props) {
  const { slug, number } = await params;
  const r = await loadContest(slug);
  if (r.kind === 'notfound') notFound();
  if (r.kind === 'private') return <PrivateNotice />;
  const n = Number(number);
  if (!Number.isInteger(n) || !r.data.candidates.some((c) => c.number === n)) notFound();
  return <CandidateProfileView {...r.data} base={await linkBase(slug)} candidateNumber={n} />;
}
