import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { ThemedToaster } from '@/components/theme-controls';
import { ChristmasIntro } from '@/components/christmas';
import { THEME_BOOT_SCRIPT } from '@/lib/theme';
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
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh font-sans">
        {children}
        <ThemedToaster />
        <ChristmasIntro />
      </body>
    </html>
  );
}
