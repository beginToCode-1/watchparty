'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAccount } from '@/lib/auth';
import { Spinner } from './ModeBadge';

/** Renders `children` only for a logged-in user; everyone else goes to /login and comes back here after. */
export function RequireAccount({ children }: { children: ReactNode }) {
  const { status } = useAccount();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === 'out') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, pathname, router]);

  if (status !== 'in') {
    return (
      <main className="grid min-h-[70dvh] place-items-center text-sm text-zinc-400">
        <span className="inline-flex items-center gap-2">
          <Spinner /> {status === 'out' ? 'Taking you to log in…' : 'Checking your account…'}
        </span>
      </main>
    );
  }
  return children;
}
