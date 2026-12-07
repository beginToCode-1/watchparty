import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_TTL_MS,
  RATE_LIMITS,
  adminBanSchema,
  adminKickSchema,
  adminLoginSchema,
  roomCodeSchema,
  type AdminRoom,
  type AdminStats,
  type ErrorCode,
} from '@watchparty/shared-types';
import type { Env } from '../env.js';
import { KeyedLimiter, ipKey } from '../lib/rateLimit.js';
import type { IoServer } from '../socket/handlers/context.js';
import { roomChannel } from '../socket/handlers/context.js';
import type { RoomStore } from '../store/types.js';
import { toAccount, type Accounts } from './accounts.js';
import { hashPassword, newToken, parseCookies, randomPassword, safeEqual, serializeCookie, tokenHash, verifyPassword, verifyTotp } from './crypto.js';
import { body, cookieOpts, httpError, limited } from './routes.js';

interface Deps {
  env: Env;
  accounts: Accounts;
  io: IoServer;
  store: RoomStore;
}

/** Remove sockets (room members or one account's) with a reason they see before the disconnect. */
async function boot(io: IoServer, match: { room?: string; accountId?: string; userId?: string }, code: ErrorCode, message: string) {
  const sockets = await (match.room ? io.in(roomChannel(match.room)) : io).fetchSockets();
  const hit = sockets.filter(
    (s) => (!match.accountId || s.data.accountId === match.accountId) && (!match.userId || s.data.userId === match.userId),
  );
  for (const s of hit) {
    s.emit('error', { code, message });
    s.disconnect(true);
  }
  return hit;
}

/**
 * The owner's console. Credentials come from the environment (pnpm admin:setup), never the accounts DB, and the
 * login needs username + password + an authenticator code. Mounted only when all three are configured.
 */
export function registerAdminRoutes(app: FastifyInstance, { env, accounts, io, store }: Deps): void {
  const username = env.ADMIN_USERNAME;
  const passwordHash = env.ADMIN_PASSWORD_HASH;
  const totpSecret = env.ADMIN_TOTP_SECRET;
  if (!username || !passwordHash || !totpSecret) {
    app.log.info('admin console disabled (set ADMIN_USERNAME, ADMIN_PASSWORD_HASH, ADMIN_TOTP_SECRET; see pnpm admin:setup)');
    return;
  }

  // shortcut: admin sessions live in memory, so a server restart logs the admin out; fine for one owner.
  const sessions = new Map<string, number>(); // token sha256 -> expiresAt
  let lastStep = -1; // TOTP replay guard: each code works once
  const perIp = new KeyedLimiter(RATE_LIMITS.adminLogin.capacity, RATE_LIMITS.adminLogin.windowMs);
  const global = new KeyedLimiter(RATE_LIMITS.adminLoginGlobal.capacity, RATE_LIMITS.adminLoginGlobal.windowMs);
  const api = new KeyedLimiter(RATE_LIMITS.admin.capacity, RATE_LIMITS.admin.windowMs);
  const cookie = (req: FastifyRequest, token: string, maxAgeS: number) =>
    serializeCookie(ADMIN_COOKIE, token, cookieOpts(req, { path: '/api/admin', sameSite: 'Strict', maxAgeS }));
  const tokenOf = (req: FastifyRequest) => parseCookies(req.headers.cookie)[ADMIN_COOKIE];
  const isAdmin = (req: FastifyRequest): boolean => {
    const token = tokenOf(req);
    const until = token ? sessions.get(tokenHash(token)) : undefined;
    return until !== undefined && until > Date.now();
  };

  app.post('/api/admin/login', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (limited(perIp, ipKey(req.ip), reply) || limited(global, 'all', reply)) return reply;
    const p = body(adminLoginSchema, req, reply);
    if (!p) return reply;
    // Always run every check, so timing doesn't reveal which factor was wrong.
    const userOk = safeEqual(p.username, username);
    const passOk = await verifyPassword(p.password, passwordHash);
    const step = verifyTotp(totpSecret, p.code);
    if (!userOk || !passOk || step === null || step <= lastStep) {
      req.log.warn({ ip: req.ip }, 'admin login failed');
      return httpError(reply, 401, 'UNAUTHORIZED', 'Those details are not right.');
    }
    lastStep = step;
    const now = Date.now();
    for (const [k, until] of sessions) if (until <= now) sessions.delete(k);
    const token = newToken();
    sessions.set(tokenHash(token), now + ADMIN_SESSION_TTL_MS);
    req.log.info({ ip: req.ip }, 'admin logged in');
    reply.header('Set-Cookie', cookie(req, token, ADMIN_SESSION_TTL_MS / 1000));
    return { ok: true };
  });

  app.post('/api/admin/logout', async (req, reply) => {
    const token = tokenOf(req);
    if (token) sessions.delete(tokenHash(token));
    reply.header('Set-Cookie', cookie(req, '', 0));
    return { ok: true };
  });

  // Everything below needs the admin cookie.
  void app.register(async (scope) => {
    scope.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'no-store');
      if (!isAdmin(req)) return httpError(reply, 401, 'UNAUTHORIZED', 'Admin login required');
      if (limited(api, ipKey(req.ip), reply)) return reply;
    });

    scope.get('/api/admin/me', async () => ({ ok: true }));

    scope.get('/api/admin/stats', async (): Promise<AdminStats> => {
      const sockets = await io.fetchSockets();
      const rooms = new Set(sockets.map((s) => s.data.roomCode).filter(Boolean));
      return { ...accounts.counts(), roomsCreated: accounts.counter('rooms_created'), liveRooms: rooms.size, onlineNow: sockets.length };
    });

    scope.get('/api/admin/rooms', async (): Promise<AdminRoom[]> => {
      const byRoom = new Map<string, Awaited<ReturnType<typeof io.fetchSockets>>>();
      for (const s of await io.fetchSockets()) {
        if (!s.data.roomCode) continue;
        byRoom.set(s.data.roomCode, [...(byRoom.get(s.data.roomCode) ?? []), s]);
      }
      const out: AdminRoom[] = [];
      for (const [code, members] of byRoom) {
        const room = await store.getRoom(code);
        if (!room) continue;
        out.push({
          code,
          mediaUrl: room.state.mediaUrl,
          kind: room.state.kind,
          paused: room.state.paused,
          hostOnlyControl: room.meta.hostOnlyControl,
          people: members.map((s) => ({
            userId: s.data.userId ?? '',
            nickname: s.data.nickname ?? '',
            email: accounts.byId(s.data.accountId)?.email ?? null,
            isHost: s.data.userId === room.meta.hostId,
          })),
        });
      }
      return out.sort((a, b) => b.people.length - a.people.length);
    });

    scope.post<{ Params: { code: string } }>('/api/admin/rooms/:code/close', async (req, reply) => {
      const code = roomCodeSchema.safeParse(req.params.code);
      if (!code.success) return httpError(reply, 400, 'INVALID_PAYLOAD', 'Invalid room code');
      accounts.kick(code.data, '*', env.ROOM_TTL_SECONDS * 1000); // nobody can rejoin it
      const hit = await boot(io, { room: code.data }, 'FORBIDDEN', 'This room was closed by the site admin.');
      req.log.info({ room: code.data, removed: hit.length }, 'admin closed room');
      return { ok: true };
    });

    scope.post<{ Params: { code: string } }>('/api/admin/rooms/:code/kick', async (req, reply) => {
      const code = roomCodeSchema.safeParse(req.params.code);
      const p = body(adminKickSchema, req, reply);
      if (!p) return reply;
      if (!code.success) return httpError(reply, 400, 'INVALID_PAYLOAD', 'Invalid room code');
      const sockets = await io.in(roomChannel(code.data)).fetchSockets();
      const target = sockets.find((s) => s.data.userId === p.userId);
      if (!target) return httpError(reply, 404, 'ROOM_NOT_FOUND', 'That person is no longer in the room');
      accounts.kick(code.data, target.data.accountId, env.ROOM_TTL_SECONDS * 1000);
      await boot(io, { room: code.data, accountId: target.data.accountId }, 'FORBIDDEN', 'You were removed from this room by the site admin.');
      req.log.info({ room: code.data, accountId: target.data.accountId }, 'admin kicked user');
      return { ok: true };
    });

    scope.get<{ Querystring: { q?: string } }>('/api/admin/users', async (req) =>
      accounts.listUsers((req.query.q ?? '').slice(0, 100)).map((u) => ({
        ...toAccount(u),
        banned: u.banned === 1,
        createdAt: u.created_at,
        lastLoginAt: u.last_login_at,
      })),
    );

    scope.post<{ Params: { id: string } }>('/api/admin/users/:id/ban', async (req, reply) => {
      const p = body(adminBanSchema, req, reply);
      if (!p) return reply;
      if (!accounts.setBanned(req.params.id, p.banned)) return httpError(reply, 404, 'INVALID_PAYLOAD', 'No such user');
      if (p.banned) await boot(io, { accountId: req.params.id }, 'UNAUTHORIZED', 'Your account has been suspended.');
      req.log.info({ userId: req.params.id, banned: p.banned }, 'admin changed ban');
      return { ok: true };
    });

    scope.post<{ Params: { id: string } }>('/api/admin/users/:id/reset-password', async (req, reply) => {
      const user = accounts.byId(req.params.id);
      if (!user) return httpError(reply, 404, 'INVALID_PAYLOAD', 'No such user');
      const password = randomPassword();
      accounts.setPassword(user.id, await hashPassword(password));
      accounts.deleteUserSessions(user.id);
      req.log.info({ userId: user.id }, 'admin reset password');
      return { password };
    });
  });
}
