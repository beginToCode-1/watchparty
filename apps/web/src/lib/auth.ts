import { useEffect } from 'react';
import { z } from 'zod';
import { create } from 'zustand';
import { accountSchema, extTokenSchema, type Account } from '@watchparty/shared-types';
import { readNickname, serverUrl, writePref } from './util';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function errorMessage(json: unknown): string | null {
  if (typeof json !== 'object' || json === null || !('error' in json)) return null;
  const e: unknown = json.error;
  return typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string' ? e.message : null;
}

/** JSON call to the server with the login cookie; throws ApiError with the server's message. */
export async function api<S extends z.ZodTypeAny>(path: string, schema: S, body?: unknown, method?: 'POST'): Promise<z.output<S>> {
  let res: Response;
  try {
    res = await fetch(`${serverUrl()}${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      credentials: 'include',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection.');
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, errorMessage(json) ?? `Request failed (${res.status})`);
  return schema.parse(json);
}

interface AuthState {
  status: 'loading' | 'in' | 'out';
  account: Account | null;
}

export const useAuth = create<AuthState>(() => ({ status: 'loading', account: null }));

let loading: Promise<void> | null = null;

/** Who is logged in (cached; `force` re-asks the server). Also seeds the room nickname from the account name. */
export function loadAccount(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = api('/api/auth/me', accountSchema).then(
    (account) => {
      useAuth.setState({ status: 'in', account });
      if (!readNickname()) writePref('wp:nickname', account.name);
    },
    () => useAuth.setState({ status: 'out', account: null }),
  );
  return loading;
}

export function signedIn(account: Account): void {
  loading = Promise.resolve();
  useAuth.setState({ status: 'in', account });
  writePref('wp:nickname', account.name);
}

export function signedOut(): void {
  loading = Promise.resolve();
  useAuth.setState({ status: 'out', account: null });
}

export function useAccount(): AuthState {
  useEffect(() => {
    void loadAccount();
  }, []);
  return useAuth();
}

export async function logout(): Promise<void> {
  await api('/api/auth/logout', z.unknown(), undefined, 'POST').catch(() => null);
  // Full reload: drops the room socket and every cached piece of state.
  window.location.assign('/');
}

/** Socket token for the browser extension (Mode B handoff). */
export const extensionToken = () => api('/api/auth/token', extTokenSchema, undefined, 'POST');
