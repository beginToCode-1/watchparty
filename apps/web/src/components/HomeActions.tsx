'use client';

import Link from 'next/link';
import { useAccount } from '@/lib/auth';
import { CreateRoomForm } from './CreateRoomForm';
import { JoinRoomForm } from './JoinRoomForm';
import { Spinner } from './ModeBadge';

/** Logged in: start or join a room. Otherwise: the way in. */
export function HomeActions() {
  const { status, account } = useAccount();

  if (status === 'loading') {
    return (
      <div className="grid h-48 place-items-center text-zinc-500">
        <Spinner />
      </div>
    );
  }

  if (status === 'in' && account) {
    return (
      <>
        <p className="text-sm text-zinc-400">
          Welcome back, <span className="text-zinc-100">{account.name}</span>.
        </p>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <CreateRoomForm />
          <JoinRoomForm />
        </div>
      </>
    );
  }

  return (
    <div className="material-thick animate-materialize flex flex-col gap-5 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
      <div>
        <h2 className="text-xl font-semibold tracking-title">Start your first watch party</h2>
        <p className="mt-1 max-w-md text-sm text-zinc-400">
          Free account, takes ten seconds. You need one to host a room or join a friend&apos;s.
        </p>
      </div>
      <div className="flex shrink-0 gap-3">
        <Link href="/login?mode=signup" className="btn-primary px-5 py-3 text-[15px]">
          Create account
        </Link>
        <Link href="/login" className="btn-ghost px-5 py-3 text-[15px]">
          Log in
        </Link>
      </div>
    </div>
  );
}
