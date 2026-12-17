import type { Metadata, Viewport } from 'next';
import './globals.css';
import './site.css';
import './ui.css';
import './home.css';
import './event.css';
import './organizer.css';
import './vote-setup.css';
import './kit.css';

export const metadata: Metadata = {
  title: 'VOTALLY — Votes, résultats et billetterie pour vos événements',
  description: 'Concours, élections, awards, festivals : le public vote, les résultats s’affichent en direct et les billets se vendent par Mobile Money.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#D71920' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="fr"><body>{children}</body></html>;
}
