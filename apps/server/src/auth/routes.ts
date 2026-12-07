import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  EXT_TOKEN_TTL_MS,
  RATE_LIMITS,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  changePasswordSchema,
  loginSchema,
  safeNextPath,
  signupSchema,
  type ErrorCode,
} from '@watchparty/shared-types';
import type { Env } from '../env.js';
import { KeyedLimiter, ipKey } from '../lib/rateLimit.js';
import { sanitizeNickname } from '../lib/sanitize.js';
import { toAccount, type Accounts, type UserRow } from './accounts.js';
import { burnPasswordCheck, hashPassword, parseCookies, safeEqual, serializeCookie, verifyPassword, type CookieOpts } from './crypto.js';

export const httpError = (reply: FastifyReply, status: number, code: ErrorCode, message: string) =>
  reply.code(status).send({ error: { code, message } });

/** Secure cookies whenever the browser is on https (directly, or via a trusted proxy's X-Forwarded-Proto). */
export const cookieOpts = (req: FastifyRequest, o: Omit<CookieOpts, 'secure'>): CookieOpts => ({
  ...o,
  secure: req.protocol === 'https',
});

/** 429 + Retry-After when `limiter` has no token left for `key`. */
export function limited(limiter: KeyedLimiter, key: string, reply: FastifyReply): boolean {
  const retryAfter = limiter.take(key);
  if (retryAfter === 0) return false;
  reply.header('Retry-After', String(retryAfter));
  void httpError(reply, 429, 'RATE_LIMITED', 'Too many attempts. Try again in a few minutes.');
  return true;
}

/** zod parse of a JSON body; replies 400 and returns null on failure. */
export function body<S extends z.ZodTypeAny>(schema: S, req: FastifyRequest, reply: FastifyReply): z.output<S> | null {
  const r = schema.safeParse(req.body);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  void httpError(reply, 400, 'INVALID_PAYLOAD', issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request');
  return null;
}

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const OAUTH_COOKIE = 'wp_oauth';
const OAUTH_TTL_S = 600;
const googleTokenSchema = z.object({ id_token: z.string() });
const googleClaimsSchema = z.object({
  iss: z.enum(['https://accounts.google.com', 'accounts.google.com']),
  aud: z.string(),
  sub: z.string().min(1).max(255),
  email: z.string().email(),
  email_verified: z.literal(true),
  exp: z.number(),
  name: z.string().optional(),
});

export function registerAuthRoutes(app: FastifyInstance, { env, accounts }: { env: Env; accounts: Accounts }): void {
  const limiter = (name: keyof typeof RATE_LIMITS) => new KeyedLimiter(RATE_LIMITS[name].capacity, RATE_LIMITS[name].windowMs);
  const limits = { login: limiter('login'), loginEmail: limiter('login'), signup: limiter('signup'), token: limiter('token') };
  const sessionCookie = (req: FastifyRequest, token: string, maxAgeS: number) =>
    serializeCookie(SESSION_COOKIE, token, cookieOpts(req, { path: '/', sameSite: 'Lax', maxAgeS }));
  const tokenOf = (req: FastifyRequest) => parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const currentUser = (req: FastifyRequest) => accounts.userForToken(tokenOf(req), ['web']);

  function startSession(req: FastifyRequest, reply: FastifyReply, user: UserRow): void {
    const { token } = accounts.createSession(user.id, 'web', SESSION_TTL_MS);
    accounts.touchLogin(user.id);
    reply.header('Set-Cookie', sessionCookie(req, token, SESSION_TTL_MS / 1000));
  }

  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.PUBLIC_URL
      ? { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET, redirect: `${env.PUBLIC_URL}/api/auth/google/callback` }
      : null;
  const webUrl = env.WEB_URL ?? env.PUBLIC_URL ?? '';

  app.get('/api/auth/config', async () => ({ google: google !== null }));

  app.get('/api/auth/me', async (req, reply) => {
    const user = currentUser(req);
    if (!user) return httpError(reply, 401, 'UNAUTHORIZED', 'Not logged in');
    return toAccount(user);
  });

  app.post('/api/auth/signup', async (req, reply) => {
    if (limited(limits.signup, ipKey(req.ip), reply)) return reply;
    const p = body(signupSchema, req, reply);
    if (!p) return reply;
    const name = sanitizeNickname(p.name);
    if (!name) return httpError(reply, 400, 'INVALID_PAYLOAD', 'name: invalid');
    const user = accounts.createUser({ email: p.email, name, passwordHash: await hashPassword(p.password), googleSub: null });
    if (!user) return httpError(reply, 409, 'INVALID_PAYLOAD', 'An account with this email already exists. Log in instead.');
    req.log.info({ userId: user.id }, 'account created');
    startSession(req, reply, user);
    return toAccount(user);
  });

  app.post('/api/auth/login', async (req, reply) => {
    if (limited(limits.login, ipKey(req.ip), reply)) return reply;
    const p = body(loginSchema, req, reply);
    if (!p) return reply;
    // Per-account too: a botnet spread over many IPs still gets 10 guesses per 15 min at one account.
    if (limited(limits.loginEmail, p.email, reply)) return reply;
    const user = accounts.byEmail(p.email);
    const okPassword = user?.password_hash ? await verifyPassword(p.password, user.password_hash) : await burnPasswordCheck(p.password);
    if (!user || !okPassword) {
      const hint = user && !user.password_hash ? ' This account uses Google sign-in.' : '';
      return httpError(reply, 401, 'UNAUTHORIZED', `Wrong email or password.${hint}`);
    }
    if (user.banned) return httpError(reply, 403, 'FORBIDDEN', 'This account has been suspended.');
    startSession(req, reply, user);
    return toAccount(user);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = tokenOf(req);
    if (token) accounts.deleteSession(token);
    reply.header('Set-Cookie', sessionCookie(req, '', 0));
    return { ok: true };
  });

  app.post('/api/auth/password', async (req, reply) => {
    const token = tokenOf(req);
    const user = accounts.userForToken(token, ['web']);
    if (!user || !token) return httpError(reply, 401, 'UNAUTHORIZED', 'Not logged in');
    if (limited(limits.login, ipKey(req.ip), reply)) return reply;
    const p = body(changePasswordSchema, req, reply);
    if (!p) return reply;
    // Google-only accounts have no current password and may set one.
    if (user.password_hash && !(await verifyPassword(p.current, user.password_hash))) {
      return httpError(reply, 403, 'FORBIDDEN', 'Your current password is wrong.');
    }
    accounts.setPassword(user.id, await hashPassword(p.next));
    accounts.deleteUserSessions(user.id, token); // log out every other device
    return { ok: true };
  });

  // Socket token for the browser extension: its socket runs in a streaming-site tab, where our cookie isn't sent.
  app.post('/api/auth/token', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (limited(limits.token, ipKey(req.ip), reply)) return reply;
    const user = currentUser(req);
    if (!user) return httpError(reply, 401, 'UNAUTHORIZED', 'Log in on the WatchParty website first.');
    return accounts.createSession(user.id, 'ext', EXT_TOKEN_TTL_MS);
  });

  // ---------- Google (OpenID Connect authorization-code flow) ----------

  app.get<{ Querystring: { next?: string } }>('/api/auth/google', async (req, reply) => {
    if (!google) return httpError(reply, 404, 'INVALID_PAYLOAD', 'Google sign-in is not set up');
    const state = randomBytes(24).toString('base64url');
    const next = safeNextPath(req.query.next);
    const opts = cookieOpts(req, { path: '/api/auth/google', sameSite: 'Lax', maxAgeS: OAUTH_TTL_S });
    reply.header('Set-Cookie', serializeCookie(OAUTH_COOKIE, `${state}|${next}`, opts));
    const url = new URL(GOOGLE_AUTH);
    url.search = new URLSearchParams({
      client_id: google.id,
      redirect_uri: google.redirect,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    }).toString();
    return reply.redirect(url.href);
  });

  app.get<{ Querystring: { code?: string; state?: string } }>('/api/auth/google/callback', async (req, reply) => {
    const clear = cookieOpts(req, { path: '/api/auth/google', sameSite: 'Lax', maxAgeS: 0 });
    reply.header('Set-Cookie', serializeCookie(OAUTH_COOKIE, '', clear));
    const fail = (why: string) => reply.redirect(`${webUrl}/login?error=${why}`);
    if (!google) return fail('google');
    const [state = '', next = '/'] = (parseCookies(req.headers.cookie)[OAUTH_COOKIE] ?? '').split('|');
    if (!state || !req.query.state || !safeEqual(state, req.query.state) || !req.query.code) return fail('google');

    let claims: z.infer<typeof googleClaimsSchema>;
    try {
      const res = await fetch(GOOGLE_TOKEN, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: req.query.code,
          client_id: google.id,
          client_secret: google.secret,
          redirect_uri: google.redirect,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`token endpoint ${res.status}`);
      const { id_token } = googleTokenSchema.parse(await res.json());
      // Straight from Google's token endpoint over TLS, so the signature needs no check (OIDC Core §3.1.3.7).
      claims = googleClaimsSchema.parse(JSON.parse(Buffer.from(id_token.split('.')[1] ?? '', 'base64url').toString('utf8')));
      if (claims.aud !== google.id || claims.exp * 1000 < Date.now()) throw new Error('bad id_token audience/expiry');
    } catch (err: unknown) {
      req.log.warn({ err: (err as Error).message }, 'google sign-in failed');
      return fail('google');
    }

    const email = claims.email.toLowerCase();
    let user = accounts.byGoogleSub(claims.sub);
    if (!user) {
      const existing = accounts.byEmail(email);
      if (existing) {
        accounts.linkGoogle(existing.id, claims.sub);
        user = accounts.byId(existing.id);
      } else {
        const name = sanitizeNickname(claims.name ?? email.split('@')[0] ?? '') || 'Friend';
        user = accounts.createUser({ email, name, passwordHash: null, googleSub: claims.sub });
      }
    }
    if (!user) return fail('google');
    if (user.banned) return fail('suspended');
    startSession(req, reply, user);
    return reply.redirect(`${webUrl}${safeNextPath(next)}`);
  });
}
