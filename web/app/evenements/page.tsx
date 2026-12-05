import type { Metadata } from 'next';
import Discovery from '../../components/public/Discovery';
import { parseFilters } from '../../lib/discovery';

export const metadata: Metadata = { title: 'Découvrir les événements — VOTALLY', description: 'Concours, élections, awards et festivals : votez et réservez vos billets sur VOTALLY.' };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Evenements({ searchParams }: Props) {
  return <Discovery filters={parseFilters(await searchParams)} base="/evenements" />;
}
