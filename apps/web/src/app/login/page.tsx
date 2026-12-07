'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { EMAIL_MAX, NICKNAME_MAX, PASSWORD_MAX, PASSWORD_MIN, accountSchema, authConfigSchema, safeNextPath } from '@watchparty/shared-types';
import { Spinner } from '@/components/ModeBadge';
import { ApiError, api, signedIn, useAccount } from '@/lib/auth';
import { serverUrl } from '@/lib/util';

const URL_ERRORS: Record<string, string> = {
  google: 'Google sign-in did not go through. Please try again.',
  suspended: 'This account has been suspended.',
};

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const { status } = useAccount();
  const [mode, setMode] = useState<'login' | 'signup'>(params.get('mode') === 'signup' ? 'signup' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(URL_ERRORS[params.get('error') ?? ''] ?? null);
  const [google, setGoogle] = useState(false);

  useEffect(() => {
    if (status === 'in') router.replace(next);
  }, [status, next, router]);

  useEffect(() => {
    api('/api/auth/config', authConfigSchema).then(
      (c) => setGoogle(c.google),
      () => setGoogle(false),
    );
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const account =
        mode === 'signup'
          ? await api('/api/auth/signup', accountSchema, { email, password, name })
          : await api('/api/auth/login', accountSchema, { email, password });
      signedIn(account);
      router.replace(next);
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setPending(false);
    }
  }

  const signup = mode === 'signup';
  return (
    <main className="mx-auto grid min-h-[calc(100dvh-8rem)] max-w-md place-items-center px-4 py-12">
      <div className="material-thick animate-materialize w-full rounded-3xl p-6 sm:p-8">
        <h1 className="text-2xl font-semibold tracking-title">{signup ? 'Create your account' : 'Welcome back'}</h1>
        <p className="mt-1 text-sm text-zinc-400">
          {signup ? 'You need an account to host or join a watch party.' : 'Log in to start or join a watch party.'}
        </p>

        {google && (
          <>
            <a href={`${serverUrl()}/api/auth/google?next=${encodeURIComponent(next)}`} className="btn-ghost mt-6 w-full py-3 text-[15px]">
              <span aria-hidden className="font-bold">
                G
              </span>
              Continue with Google
            </a>
            <div className="my-5 flex items-center gap-3 text-xs text-zinc-500" aria-hidden>
              <span className="h-px flex-1 bg-white/10" /> or <span className="h-px flex-1 bg-white/10" />
            </div>
          </>
        )}

        <form onSubmit={submit} className={`space-y-4 ${google ? '' : 'mt-6'}`}>
          {signup && (
            <div>
              <label htmlFor="name" className="label">
                Display name
              </label>
              <input
                id="name"
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={NICKNAME_MAX}
                autoComplete="nickname"
                required
              />
            </div>
          )}
          <div>
            <label htmlFor="email" className="label">
              Email
            </label>
            <input
              id="email"
              type="email"
              className="field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={EMAIL_MAX}
              autoComplete="email"
              required
            />
          </div>
          <div>
            <label htmlFor="password" className="label">
              Password
            </label>
            <input
              id="password"
              type="password"
              className="field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={signup ? PASSWORD_MIN : 1}
              maxLength={PASSWORD_MAX}
              autoComplete={signup ? 'new-password' : 'current-password'}
              aria-describedby={signup ? 'password-hint' : undefined}
              required
            />
            {signup && (
              <p id="password-hint" className="mt-1 text-xs text-zinc-500">
                At least {PASSWORD_MIN} characters.
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-signal-err/10 px-3 py-2 text-sm text-signal-err">
              {error}
            </p>
          )}
          <button type="submit" className="btn-primary w-full py-3 text-[15px]" disabled={pending}>
            {pending && <Spinner />} {signup ? 'Create account' : 'Log in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-400">
          {signup ? 'Already have an account?' : 'New here?'}{' '}
          <button
            type="button"
            className="font-medium text-screen hover:underline"
            onClick={() => {
              setMode(signup ? 'login' : 'signup');
              setError(null);
            }}
          >
            {signup ? 'Log in' : 'Create an account'}
          </button>
        </p>
        {!signup && <p className="mt-2 text-center text-xs text-zinc-500">Forgot your password? Ask the site owner to reset it.</p>}
      </div>
    </main>
  );
}
