import type { MetadataRoute } from 'next';

/** Fiche de l'application installable (PWA) : /manifest.webmanifest, sur le site VOTALLY uniquement (voir middleware.ts). */
export default function manifest(): MetadataRoute.Manifest {
  const icon = { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' };
  return {
    id: '/', start_url: '/', scope: '/', display: 'standalone', lang: 'fr', dir: 'ltr',
    name: 'VOTALLY — Votes et billetterie', short_name: 'VOTALLY',
    description: 'Votez pour vos favoris, suivez les résultats en direct et achetez vos billets par Mobile Money.',
    theme_color: '#D71920', background_color: '#FFFFFF', categories: ['entertainment', 'events'],
    icons: [
      { ...icon, purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Votes en cours', url: '/evenements?status=live', icons: [icon] },
      { name: 'Billets en vente', url: '/evenements?format=billetterie', icons: [icon] },
      { name: 'Mon espace organisateur', short_name: 'Mon espace', url: '/espace', icons: [icon] },
    ],
  };
}
