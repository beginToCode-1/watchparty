import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Account } from '@watchparty/shared-types';
import { newToken, tokenHash } from './crypto.js';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  google_sub: string | null;
  banned: number;
  created_at: number;
  last_login_at: number | null;
}

/** 'web' = the site cookie; 'ext' = a socket-only token handed to the extension. */
export type SessionKind = 'web' | 'ext';

export const toAccount = (u: UserRow): Account => ({
  id: u.id,
  email: u.email,
  name: u.name,
  google: u.google_sub !== null,
  hasPassword: u.password_hash !== null,
});

const USER_LIST_MAX = 200;

/**
 * Accounts + login sessions in SQLite (node:sqlite, no extra service). Synchronous calls, all indexed lookups.
 * shortcut: one file per server process; running several server instances (redis + --scale) needs a shared DB
 * such as Postgres behind this same class.
 */
export class Accounts {
  private readonly db: DatabaseSync;
  /** `${roomCode}:${accountId}` (or `${roomCode}:*` for a closed room) -> blocked until (epoch ms). */
  private readonly kicks = new Map<string, number>();

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT,
        google_sub TEXT UNIQUE,
        banned INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_login_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
      CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    `);
    this.pruneSessions();
  }

  private user(sql: string, ...args: (string | number)[]): UserRow | null {
    return (this.db.prepare(sql).get(...args) as UserRow | undefined) ?? null;
  }

  byId(id: string): UserRow | null {
    return this.user('SELECT * FROM users WHERE id = ?', id);
  }
  byEmail(email: string): UserRow | null {
    return this.user('SELECT * FROM users WHERE email = ?', email);
  }
  byGoogleSub(sub: string): UserRow | null {
    return this.user('SELECT * FROM users WHERE google_sub = ?', sub);
  }

  /** null when the email is taken. */
  createUser(u: { email: string; name: string; passwordHash: string | null; googleSub: string | null }): UserRow | null {
    const id = randomUUID();
    const r = this.db
      .prepare(
        'INSERT INTO users (id, email, name, password_hash, google_sub, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
      )
      .run(id, u.email, u.name, u.passwordHash, u.googleSub, Date.now());
    return r.changes === 1 ? this.byId(id) : null;
  }

  /**
   * Google proved it owns this email. Any password on the account is dropped: signup doesn't verify email, so it
   * may have been set by someone who registered the address first (account pre-hijacking). Sessions are revoked.
   */
  linkGoogle(id: string, sub: string): void {
    this.db.prepare('UPDATE users SET google_sub = ?, password_hash = NULL WHERE id = ?').run(sub, id);
    this.deleteUserSessions(id);
  }

  setPassword(id: string, hash: string): void {
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id);
  }

  setBanned(id: string, banned: boolean): boolean {
    const r = this.db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(banned ? 1 : 0, id);
    if (banned) this.deleteUserSessions(id);
    return r.changes === 1;
  }

  touchLogin(id: string): void {
    this.db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(Date.now(), id);
  }

  listUsers(query: string): UserRow[] {
    const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.db
      .prepare(
        "SELECT * FROM users WHERE email LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT ?",
      )
      .all(like, like, USER_LIST_MAX) as unknown as UserRow[];
  }

  counts(): { users: number; banned: number } {
    const r = this.db.prepare('SELECT COUNT(*) AS users, COALESCE(SUM(banned), 0) AS banned FROM users').get() as
      | { users: number; banned: number }
      | undefined;
    return { users: r?.users ?? 0, banned: r?.banned ?? 0 };
  }

  // ---------- sessions (only the token's sha256 is stored) ----------

  createSession(userId: string, kind: SessionKind, ttlMs: number): { token: string; expiresAt: number } {
    const token = newToken();
    const expiresAt = Date.now() + ttlMs;
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash(token), userId, kind, expiresAt);
    return { token, expiresAt };
  }

  /** The live, non-banned user behind `token`, if its session is one of `kinds`. */
  userForToken(token: string | undefined, kinds: readonly SessionKind[]): UserRow | null {
    if (!token) return null;
    const row = this.db
      .prepare(
        'SELECT users.*, sessions.kind AS session_kind FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?',
      )
      .get(tokenHash(token), Date.now()) as (UserRow & { session_kind: SessionKind }) | undefined;
    if (!row || row.banned || !kinds.includes(row.session_kind)) return null;
    const { session_kind: _kind, ...user } = row;
    return user;
  }

  deleteSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
  }

  /** Log the user out everywhere, except the session `keepToken` (password change on this device). */
  deleteUserSessions(userId: string, keepToken?: string): void {
    this.db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
      .run(userId, keepToken ? tokenHash(keepToken) : '');
  }

  pruneSessions(): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  }

  // ---------- counters + room kicks ----------

  bump(key: string): void {
    this.db.prepare('INSERT INTO counters (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1').run(key);
  }

  counter(key: string): number {
    const r = this.db.prepare('SELECT value FROM counters WHERE key = ?').get(key) as { value: number } | undefined;
    return r?.value ?? 0;
  }

  /** shortcut: kicks live in this process's memory (a restart forgets them); fine while rooms live in one process too. */
  kick(roomCode: string, accountId: string | '*', ttlMs: number): void {
    const now = Date.now();
    for (const [k, until] of this.kicks) if (until <= now) this.kicks.delete(k);
    this.kicks.set(`${roomCode}:${accountId}`, now + ttlMs);
  }

  isKicked(roomCode: string, accountId: string): boolean {
    const now = Date.now();
    return [`${roomCode}:${accountId}`, `${roomCode}:*`].some((k) => (this.kicks.get(k) ?? 0) > now);
  }

  close(): void {
    this.db.close();
  }
}
