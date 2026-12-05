import type { Metadata, Viewport } from 'next';
import { project } from '@/lib/model';
import { ServiceWorker } from '@/client/service-worker';
import './globals.css';

export const metadata: Metadata = {
  title: project.appName,
  description: 'Our private space',
  applicationName: project.appName,
  appleWebApp: { capable: true, statusBarStyle: 'default', title: project.appName },
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
  manifest: '/manifest.webmanifest',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#f5f5f5' };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}<ServiceWorker /></body></html>;
}
