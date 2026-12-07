import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { SiteFooter, SiteHeader } from '@/components/SiteHeader';
import './globals.css';

export const metadata: Metadata = {
  title: 'WatchParty — watch together, in sync',
  description: 'Create a room, share the code, and watch videos, streams and YouTube together with chat and calls.',
};

export const viewport: Viewport = { themeColor: '#07070a', colorScheme: 'dark' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading the request headers makes every page render per request, which the CSP nonce requires.
  await headers();
  return (
    <html lang="en">
      <body>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
