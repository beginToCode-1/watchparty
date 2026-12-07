'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import {
  adminRoomSchema,
  adminStatsSchema,
  adminUserSchema,
  tempPasswordSchema,
  type AdminRoom,
  type AdminStats,
  type AdminUser,
} from '@watchparty/shared-types';
import { Spinner } from '@/components/ModeBadge';
import { ApiError, api } from '@/lib/auth';

const REFRESH_MS = 10_000;
const day = (ms: number | null) => (ms === null ? '—' : new Date(ms).toLocaleDateString());

export default function AdminPage() {
  const router = useRouter();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [temp, setTemp] = useState<{ email: string; password: string } | null>(null);

  const failed = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) router.replace('/admin/login');
      else setNotice(err instanceof ApiError ? err.message : 'Request failed.');
    },
    [router],
  );

  const refresh = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([api('/api/admin/stats', adminStatsSchema), api('/api/admin/rooms', z.array(adminRoomSchema))]);
      setStats(s);
      setRooms(r);
    } catch (err: unknown) {
      failed(err);
    }
  }, [failed]);

  const loadUsers = useCallback(
    async (q: string) => {
      try {
        setUsers(await api(`/api/admin/users?q=${encodeURIComponent(q)}`, z.array(adminUserSchema)));
      } catch (err: unknown) {
        failed(err);
      }
    },
    [failed],
  );

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    const t = setTimeout(() => void loadUsers(query), 250);
    return () => clearTimeout(t);
  }, [query, loadUsers]);

  async function post<S extends z.ZodTypeAny>(path: string, schema: S, body: unknown, confirm: string): Promise<z.output<S> | null> {
    if (!window.confirm(confirm)) return null;
    setNotice(null);
    try {
      return await api(path, schema, body);
    } catch (err: unknown) {
      failed(err);
      return null;
    }
  }

  async function closeRoom(code: string) {
    if (await post(`/api/admin/rooms/${code}/close`, z.unknown(), {}, `Close room ${code}? Everyone in it is removed.`)) await refresh();
  }
  async function kick(code: string, userId: string, name: string) {
    if (await post(`/api/admin/rooms/${code}/kick`, z.unknown(), { userId }, `Remove ${name} from room ${code}?`)) await refresh();
  }
  async function setBan(u: AdminUser, banned: boolean) {
    const text = banned ? `Suspend ${u.email}? They are logged out everywhere.` : `Lift the suspension of ${u.email}?`;
    if (await post(`/api/admin/users/${u.id}/ban`, z.unknown(), { banned }, text)) await Promise.all([loadUsers(query), refresh()]);
  }
  async function resetPassword(u: AdminUser) {
    const r = await post(`/api/admin/users/${u.id}/reset-password`, tempPasswordSchema, {}, `Reset the password of ${u.email}?`);
    if (r) setTemp({ email: u.email, password: r.password });
  }
  async function logout() {
    await api('/api/admin/logout', z.unknown(), {}).catch(() => null);
    router.replace('/admin/login');
  }

  if (!stats) {
    return (
      <main className="grid min-h-[70dvh] place-items-center text-zinc-500">
        <Spinner />
      </main>
    );
  }

  const cards = [
    { label: 'Online now', value: stats.onlineNow },
    { label: 'Live rooms', value: stats.liveRooms },
    { label: 'Rooms created', value: stats.roomsCreated },
    { label: 'Accounts', value: stats.users },
    { label: 'Suspended', value: stats.banned },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-display">Admin</h1>
        <button type="button" className="btn-ghost" onClick={() => void logout()}>
          Log out of admin
        </button>
      </div>
      {notice && (
        <p role="alert" className="mt-4 rounded-xl bg-signal-err/10 px-3 py-2 text-sm text-signal-err">
          {notice}
        </p>
      )}
      {temp && (
        <div role="status" className="material mt-4 rounded-2xl p-4 text-sm">
          New password for <strong>{temp.email}</strong>: <code className="select-all rounded bg-black/40 px-2 py-1 font-mono">{temp.password}</code>
          <p className="mt-1 text-zinc-400">Shown once. Send it to them privately; they can change it on their account page.</p>
          <button type="button" className="btn-ghost mt-3" onClick={() => setTemp(null)}>
            Done
          </button>
        </div>
      )}

      <section aria-label="Stats" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="material rounded-2xl p-4">
            <p className="text-xs uppercase tracking-[0.08em] text-zinc-500">{c.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{c.value}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="rooms" className="mt-10">
        <h2 id="rooms" className="text-xl font-semibold tracking-title">
          Live rooms <span className="text-sm font-normal text-zinc-500">· refreshes every {REFRESH_MS / 1000}s</span>
        </h2>
        {rooms.length === 0 && <p className="mt-3 text-sm text-zinc-500">No one is watching right now.</p>}
        <div className="mt-3 grid gap-3">
          {rooms.map((r) => (
            <article key={r.code} className="material rounded-2xl p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-lg font-semibold tracking-[0.2em]">{r.code}</span>
                <span className="badge bg-white/[0.06] text-zinc-300">{r.kind ?? 'nothing loaded'}</span>
                <span className="badge bg-white/[0.06] text-zinc-300">{r.paused ? 'paused' : 'playing'}</span>
                {r.hostOnlyControl && <span className="badge bg-white/[0.06] text-zinc-300">host-only control</span>}
                <button type="button" className="btn-danger ml-auto" onClick={() => void closeRoom(r.code)}>
                  Close room
                </button>
              </div>
              {r.mediaUrl && <p className="mt-2 truncate text-xs text-zinc-500">{r.mediaUrl}</p>}
              <ul className="mt-3 divide-y divide-white/[0.06]">
                {r.people.map((p) => (
                  <li key={p.userId} className="flex items-center gap-3 py-2 text-sm">
                    <span className="font-medium">{p.nickname}</span>
                    {p.isHost && <span className="badge bg-screen/15 text-screen">host</span>}
                    <span className="truncate text-zinc-500">{p.email ?? 'unknown account'}</span>
                    <button type="button" className="btn-ghost ml-auto" onClick={() => void kick(r.code, p.userId, p.nickname)}>
                      Kick
                    </button>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="users" className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="users" className="text-xl font-semibold tracking-title">
            Accounts
          </h2>
          <label className="w-full sm:w-72">
            <span className="sr-only">Search accounts</span>
            <input className="field" placeholder="Search email or name" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        <div className="material mt-3 overflow-x-auto rounded-2xl">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-[0.08em] text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Sign-in</th>
                <th className="px-4 py-3 font-medium">Joined</th>
                <th className="px-4 py-3 font-medium">Last login</th>
                <th className="px-4 py-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {users.map((u) => (
                <tr key={u.id} className={u.banned ? 'opacity-60' : undefined}>
                  <td className="px-4 py-3">
                    {u.name} {u.banned && <span className="badge bg-signal-err/15 text-signal-err">suspended</span>}
                  </td>
                  <td className="break-all px-4 py-3 text-zinc-300">{u.email}</td>
                  <td className="px-4 py-3 text-zinc-400">{[u.hasPassword && 'password', u.google && 'Google'].filter(Boolean).join(', ')}</td>
                  <td className="px-4 py-3 tabular-nums text-zinc-400">{day(u.createdAt)}</td>
                  <td className="px-4 py-3 tabular-nums text-zinc-400">{day(u.lastLoginAt)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <button type="button" className="btn-ghost" onClick={() => void resetPassword(u)}>
                      Reset password
                    </button>{' '}
                    <button type="button" className={u.banned ? 'btn-ghost' : 'btn-danger'} onClick={() => void setBan(u, !u.banned)}>
                      {u.banned ? 'Unsuspend' : 'Suspend'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {users.length === 0 && <p className="px-4 py-6 text-sm text-zinc-500">No accounts match.</p>}
        </div>
      </section>
    </main>
  );
}
