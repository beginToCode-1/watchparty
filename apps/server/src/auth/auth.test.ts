import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { buildApp } from '../app.js';
import { parseEnv } from '../env.js';
import { MemoryStore } from '../store/memory.js';
import { attachSocket } from '../socket/index.js';
import { Accounts } from './accounts.js';
import { registerAdminRoutes } from './admin.js';
import { base32Encode, hashPassword, newTotpSecret, parseCookies, totpAt, verifyPassword, verifyTotp } from './crypto.js';

test('password hashes verify and differ per salt', async () => {
  const a = await hashPassword('correct horse');
  assert.notEqual(a, await hashPassword('correct horse'));
  assert.equal(await verifyPassword('correct horse', a), true);
  assert.equal(await verifyPassword('wrong horse', a), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
});

test('TOTP matches the RFC 6238 SHA-1 vectors', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(totpAt(secret, Math.floor(59 / 30), 8), '94287082');
  assert.equal(totpAt(secret, Math.floor(1111111109 / 30), 8), '07081804');
  const s = newTotpSecret();
  const now = Date.now();
  assert.notEqual(verifyTotp(s, totpAt(s, Math.floor(now / 30_000)), now), null);
  assert.equal(verifyTotp(s, totpAt(s, Math.floor(now / 30_000) + 5), now), null);
});

test('cookie parsing keeps the first value and survives bad escapes', () => {
  assert.deepEqual(parseCookies('a=1; b=%E0%A4%A; a=2; c=x%20y'), { a: '1', c: 'x y' });
});

const totpSecret = newTotpSecret();
const env = parseEnv({
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: 'http://web.test',
  ADMIN_USERNAME: 'boss',
  ADMIN_PASSWORD_HASH: await hashPassword('admin-pass-123'),
  ADMIN_TOTP_SECRET: totpSecret,
});
const store = new MemoryStore(60);
const accounts = new Accounts(':memory:');
const app = await buildApp({ env, store, accounts, lifecycle: { shuttingDown: false } });
const layer = attachSocket(app.server, { store, env, accounts, log: app.log });
registerAdminRoutes(app, { env, accounts, io: layer.io, store });
after(async () => {
  await layer.close();
  await app.close();
  await store.close();
});

const origin = { origin: 'http://web.test' };
const cookieOf = (res: { headers: Record<string, unknown> }) => {
  const raw = res.headers['set-cookie'];
  const first = (Array.isArray(raw) ? raw : [raw]).find((c) => typeof c === 'string' && /=[^;]+;/.test(c));
  return typeof first === 'string' ? (first.split(';')[0] ?? '') : '';
};

test('signup, me, login, logout, and CSRF refusal', async () => {
  const user = { email: 'Ann@Example.com', password: 'hunter2hunter2', name: 'Ann' };
  const csrf = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: user, headers: { origin: 'https://evil.io' } });
  assert.equal(csrf.statusCode, 403);
  const noOrigin = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: user });
  assert.equal(noOrigin.statusCode, 403);

  const signup = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: user, headers: origin });
  assert.equal(signup.statusCode, 200);
  assert.match(String(signup.headers['set-cookie']), /HttpOnly; SameSite=Lax/);
  const cookie = cookieOf(signup);
  const me = await app.inject({ url: '/api/auth/me', headers: { cookie } });
  assert.equal(me.json<{ email: string }>().email, 'ann@example.com');

  const dupe = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: user, headers: origin });
  assert.equal(dupe.statusCode, 409);
  const wrong = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { ...user, password: 'nope-nope' }, headers: origin });
  assert.equal(wrong.statusCode, 401);
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: user, headers: origin });
  assert.equal(login.statusCode, 200);

  const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { ...origin, cookie } });
  assert.match(String(out.headers['set-cookie']), /Max-Age=0/);
  assert.equal((await app.inject({ url: '/api/auth/me', headers: { cookie } })).statusCode, 401);
});

test('admin needs password and a fresh authenticator code', async () => {
  assert.equal((await app.inject({ url: '/api/admin/stats' })).statusCode, 401);
  const code = totpAt(totpSecret, Math.floor(Date.now() / 30_000));
  const bad = await app.inject({
    method: 'POST',
    url: '/api/admin/login',
    payload: { username: 'boss', password: 'wrong-pass', code },
    headers: origin,
  });
  assert.equal(bad.statusCode, 401);
  const good = { username: 'boss', password: 'admin-pass-123', code };
  const ok = await app.inject({ method: 'POST', url: '/api/admin/login', payload: good, headers: origin });
  assert.equal(ok.statusCode, 200);
  assert.match(String(ok.headers['set-cookie']), /Path=\/api\/admin; .*SameSite=Strict/);
  const replay = await app.inject({ method: 'POST', url: '/api/admin/login', payload: good, headers: origin });
  assert.equal(replay.statusCode, 401, 'a code works once');

  const cookie = cookieOf(ok);
  const stats = await app.inject({ url: '/api/admin/stats', headers: { cookie } });
  assert.equal(stats.statusCode, 200);
  const users = await app.inject({ url: '/api/admin/users', headers: { cookie } });
  const [ann] = users.json<{ id: string; email: string }[]>();
  assert.ok(ann);
  const reset = await app.inject({ method: 'POST', url: `/api/admin/users/${ann.id}/reset-password`, headers: { ...origin, cookie } });
  const { password } = reset.json<{ password: string }>();
  const relog = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: ann.email, password }, headers: origin });
  assert.equal(relog.statusCode, 200);
  await app.inject({ method: 'POST', url: `/api/admin/users/${ann.id}/ban`, payload: { banned: true }, headers: { ...origin, cookie } });
  const banned = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: ann.email, password }, headers: origin });
  assert.equal(banned.statusCode, 403);
});
