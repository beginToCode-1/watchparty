'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { PASSWORD_MAX } from '@watchparty/shared-types';
import { Spinner } from '@/components/ModeBadge';
import { ApiError, api } from '@/lib/auth';

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api('/api/admin/login', z.unknown(), { username, password, code });
      router.replace('/admin');
    } catch (err: unknown) {
      setError(
        err instanceof ApiError && err.status === 404
          ? 'Admin login is not set up on this server. Run pnpm admin:setup and restart it.'
          : err instanceof ApiError
            ? err.message
            : 'Something went wrong.',
      );
      setCode('');
      setPending(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-[calc(100dvh-8rem)] max-w-sm place-items-center px-4 py-12">
      <form onSubmit={submit} className="material-thick w-full space-y-4 rounded-3xl p-6 sm:p-8">
        <div>
          <p className="badge bg-signal-err/15 text-signal-err">Restricted</p>
          <h1 className="mt-3 text-2xl font-semibold tracking-title">Admin sign-in</h1>
        </div>
        <div>
          <label htmlFor="admin-user" className="label">
            Username
          </label>
          <input
            id="admin-user"
            className="field"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            maxLength={64}
            required
          />
        </div>
        <div>
          <label htmlFor="admin-pass" className="label">
            Password
          </label>
          <input
            id="admin-pass"
            type="password"
            className="field"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            maxLength={PASSWORD_MAX}
            required
          />
        </div>
        <div>
          <label htmlFor="admin-code" className="label">
            Authenticator code
          </label>
          <input
            id="admin-code"
            className="field text-center font-mono text-xl tracking-[0.4em]"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            placeholder="123456"
            required
          />
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-signal-err/10 px-3 py-2 text-sm text-signal-err">
            {error}
          </p>
        )}
        <button type="submit" className="btn-primary w-full py-3 text-[15px]" disabled={pending || code.length !== 6}>
          {pending && <Spinner />} Sign in
        </button>
      </form>
    </main>
  );
}
