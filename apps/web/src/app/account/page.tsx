'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { PASSWORD_MAX, PASSWORD_MIN } from '@watchparty/shared-types';
import { Spinner } from '@/components/ModeBadge';
import { RequireAccount } from '@/components/RequireAccount';
import { ApiError, api, loadAccount, logout, useAuth } from '@/lib/auth';

export default function AccountPage() {
  return (
    <RequireAccount>
      <Account />
    </RequireAccount>
  );
}

function Account() {
  const account = useAuth((s) => s.account);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  if (!account) return null;

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setMessage(null);
    try {
      await api('/api/auth/password', z.unknown(), { current, next });
      setCurrent('');
      setNext('');
      setMessage({ ok: true, text: 'Password changed. Other devices have been logged out.' });
      void loadAccount(true); // hasPassword may have flipped
    } catch (err: unknown) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : 'Could not change the password.' });
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-display">Your account</h1>
      <dl className="material mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 rounded-2xl p-5 text-sm">
        <dt className="text-zinc-500">Name</dt>
        <dd>{account.name}</dd>
        <dt className="text-zinc-500">Email</dt>
        <dd className="break-all">{account.email}</dd>
        <dt className="text-zinc-500">Sign-in</dt>
        <dd>{[account.hasPassword && 'Password', account.google && 'Google'].filter(Boolean).join(' + ')}</dd>
      </dl>

      <form onSubmit={changePassword} className="material mt-6 space-y-4 rounded-2xl p-5">
        <h2 className="text-lg font-semibold tracking-title">{account.hasPassword ? 'Change password' : 'Set a password'}</h2>
        {account.hasPassword && (
          <div>
            <label htmlFor="current" className="label">
              Current password
            </label>
            <input
              id="current"
              type="password"
              className="field"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              maxLength={PASSWORD_MAX}
              required
            />
          </div>
        )}
        <div>
          <label htmlFor="new" className="label">
            New password
          </label>
          <input
            id="new"
            type="password"
            className="field"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            required
          />
        </div>
        {message && (
          <p role="status" className={`text-sm ${message.ok ? 'text-signal-live' : 'text-signal-err'}`}>
            {message.text}
          </p>
        )}
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending && <Spinner />} Save password
        </button>
      </form>

      <button type="button" onClick={() => void logout()} className="btn-ghost mt-6">
        Log out
      </button>
    </main>
  );
}
