import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Nexora — Güncel Bilgiler',
    short_name: 'Nexora',
    description: 'Teknoloji, bilim ve dünya gündemini keşfet.',
    start_url: '/',
    display: 'standalone',
    background_color: '#191a3e',
    theme_color: '#191a3e',
    lang: 'tr',
    icons: [{ src: '/icon', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  };
}
