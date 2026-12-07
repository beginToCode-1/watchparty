'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { logout, useAccount } from '@/lib/auth';

const NAV = [
  { href: '/', label: 'Home' },
  { href: '/about', label: 'About' },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const { status, account } = useAccount();
  const inAdmin = pathname.startsWith('/admin');

  return (
    <header className="material sticky top-0 z-40 border-x-0 border-t-0">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-2 px-4 sm:px-6">
        <Link href="/" className="pressable mr-2 flex items-center gap-2 rounded-lg text-[17px] font-semibold tracking-title">
          <span aria-hidden className="grid h-7 w-7 place-items-center rounded-lg bg-screen text-sm text-ink-950">
            ▶
          </span>
          WatchParty
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-1 sm:flex">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={pathname === n.href ? 'page' : undefined}
              className="pressable rounded-lg px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-100 aria-[current=page]:text-zinc-100"
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {inAdmin ? null : status === 'in' && account ? (
            <>
              <Link href="/account" className="pressable max-w-[10rem] truncate rounded-lg px-3 py-1.5 text-sm text-zinc-300 hover:text-zinc-100">
                {account.name}
              </Link>
              <button type="button" onClick={() => void logout()} className="btn-ghost">
                Log out
              </button>
            </>
          ) : status === 'out' ? (
            <>
              <Link href="/login" className="btn-ghost">
                Log in
              </Link>
              <Link href="/login?mode=signup" className="btn-primary hidden sm:inline-flex">
                Sign up
              </Link>
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const pathname = usePathname();
  if (pathname.startsWith('/room/')) return null; // the room fills the viewport
  return (
    <footer className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 pb-10 pt-6 text-xs text-zinc-500 sm:px-6">
      <span>© {new Date().getFullYear()} WatchParty</span>
      <Link href="/about" className="hover:text-zinc-300">
        About
      </Link>
      <Link href="/privacy" className="hover:text-zinc-300">
        Privacy
      </Link>
    </footer>
  );
}
