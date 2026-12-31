import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Discovery from '../../../components/public/Discovery';
import { parseFilters } from '../../../lib/discovery';
import { apiBaseUrl } from '../../../lib/api-url';
import { freshGet } from '../../../lib/fresh-cache';

const API = apiBaseUrl();
type Props = { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function loadCategory(code: string): Promise<{ code: string; label: string } | null> {
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(code)) return null;
  const res = await freshGet(`${API}/public/categories/${code}`, 60_000);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json<{ category: { code: string; label: string } }>().category;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await loadCategory((await params).code).catch(() => null);
  return c ? { title: `${c.label} — Événements VOTALLY`, description: `Les événements « ${c.label} » publiés sur VOTALLY : votez et réservez vos billets.` } : { title: 'VOTALLY' };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { code } = await params;
  const category = await loadCategory(code);
  if (!category) notFound();
  return <Discovery filters={parseFilters(await searchParams)} base={`/categories/${category.code}`} lockedCategory={category.code}
    title={category.label} intro={`Tous les événements publiés dans la catégorie « ${category.label} ».`} />;
}
