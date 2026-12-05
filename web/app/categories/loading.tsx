import PublicHeader from '../../components/public/PublicHeader';
import { SkeletonCards } from '../../components/ui/States';

export default function Loading() {
  return <div className="vt-page"><PublicHeader current="/categories" /><section className="vt-page-hero"><div className="vt-container"><p className="vt-kicker">Catégories</p><h1>Chargement…</h1></div></section><div className="vt-container vt-discovery"><SkeletonCards count={6} /></div></div>;
}
