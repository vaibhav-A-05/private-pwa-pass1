import type { MetadataRoute } from 'next';
import { project } from '@/lib/model';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/', name: project.appName, short_name: project.appName, description: 'Our private space',
    start_url: '/', scope: '/', display: 'standalone', background_color: '#f5f5f5', theme_color: '#f5f5f5',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
