import PublicHeader from '../../components/public/PublicHeader';
import { SkeletonCards } from '../../components/ui/States';

export default function Loading() {
  return <div className="vt-page"><PublicHeader current="/evenements" /><section className="vt-page-hero"><div className="vt-container"><p className="vt-kicker">Découvrir</p><h1>Tous les événements</h1></div></section><div className="vt-container vt-discovery"><SkeletonCards count={6} /></div></div>;
}
