import type { Metadata, Viewport } from 'next';
import './globals.css';
import './site.css';
import '../styles/site/base.css';
import '../styles/site/signature.css';
import '../styles/site/spotlight.css';
import '../styles/site/horizon.css';
import '../styles/site/glamour.css';
import './ui.css';
import './home.css';
import './event.css';
import './organizer.css';
import './vote-setup.css';
import './kit.css';
import './pwa.css';
import '../styles/platform/decompte.css';
import '../styles/site/sheets.css';
import PwaRuntime from '../components/pwa/PwaRuntime';
import { INSTALL_SCRIPT } from '../lib/pwa';

export const metadata: Metadata = {
  title: 'VOTALLY — Votes, résultats et billetterie pour vos événements',
  description: 'Concours, élections, awards, festivals : le public vote, les résultats s’affichent en direct et les billets se vendent par Mobile Money.',
  applicationName: 'VOTALLY',
  appleWebApp: { capable: true, title: 'VOTALLY', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }, { url: '/icons/favicon-48.png', sizes: '48x48', type: 'image/png' }], apple: '/icons/apple-touch-icon.png' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#D71920' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <head><script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} /></head>
      <body><PwaRuntime />{children}</body>
    </html>
  );
}
