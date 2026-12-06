import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { Toaster } from 'sonner';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'NthLift Workspace', template: '%s · NthLift' },
  description: 'Creative task assignment and project management for the NthLift team.',
  robots: { index: false, follow: false },
  applicationName: 'NthLift',
  appleWebApp: { capable: true, title: 'NthLift', statusBarStyle: 'black-translucent' },
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#0B1F4B', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh font-sans">
        {children}
        <Toaster position="top-right" richColors closeButton toastOptions={{ className: 'font-sans' }} />
      </body>
    </html>
  );
}
