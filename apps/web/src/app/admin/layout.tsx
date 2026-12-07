import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Not linked from anywhere and kept out of search engines; the server guards it with password + 2FA.
export const metadata: Metadata = { title: 'Admin — WatchParty', robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
