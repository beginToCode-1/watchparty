import cors from '@fastify/cors';
import Fastify, { type FastifyReply } from 'fastify';
import { RATE_LIMITS, metadataQuerySchema, turnQuerySchema, type ErrorCode } from '@watchparty/shared-types';
import { classifyMediaUrl } from '@watchparty/sync-engine/classify';
import { registerAuthRoutes } from './auth/routes.js';
import type { Accounts } from './auth/accounts.js';
import type { Env } from './env.js';
import { BlockedTargetError, fetchMetadata } from './lib/metadata.js';
import { proxyRequest } from './lib/proxy.js';
import { KeyedLimiter, ipKey, isTrusted } from './lib/rateLimit.js';
import { turnCredentials } from './lib/turn.js';
import type { RoomStore } from './store/types.js';

export interface Lifecycle {
  shuttingDown: boolean;
}

const httpError = (reply: FastifyReply, status: number, code: ErrorCode, message: string) =>
  reply.code(status).send({ error: { code, message } });

export async function buildApp({
  env,
  store,
  accounts,
  lifecycle,
}: {
  env: Env;
  store: RoomStore;
  accounts: Accounts;
  lifecycle: Lifecycle;
}) {
  const app = Fastify({
    bodyLimit: 16 * 1024, // JSON API only; proxied web requests are hijacked before body parsing
    logger: {
      level: env.LOG_LEVEL,
      // Never log query strings (TURN userId, metadata targets) or credentials.
      serializers: {
        req: (req) => ({ method: req.method, url: req.url.split('?')[0], remoteAddress: req.ip }),
      },
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    },
    // Trust X-Forwarded-For only from TRUSTED_PROXIES (our nginx), same rule as the socket layer; DEVOPS_AND_SECURITY.md §6.4.
    trustProxy: (addr) => isTrusted(env.TRUSTED_PROXIES, addr),
  });

  // credentials: the web app on another origin (split-port dev, api. subdomain) sends the login cookie.
  await app.register(cors, { origin: env.allowedOrigins, methods: ['GET', 'POST'], credentials: true, maxAge: 600 });

  // CSRF: a state-changing API call must come from our own pages (or the extension). Browsers always send Origin
  // on cross-origin and on POST requests; SameSite cookies are the second layer.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' || !req.url.startsWith('/api/')) return;
    const origin = req.headers.origin;
    // Same host (scheme ignored: behind a tunnel the hop to us may be plain http) or a configured origin.
    if (origin && (env.allowedOrigins.includes(origin) || URL.parse(origin)?.host === req.host)) return;
    return httpError(reply, 403, 'FORBIDDEN', 'Cross-site request refused');
  });

  // Same-origin gateway: anything no route matched goes to the Next.js app. onRequest runs before body parsing,
  // so bodies stream through untouched; hijacked replies skip CORS headers and the API CSP below.
  const upstream = env.WEB_UPSTREAM;
  if (upstream) {
    app.addHook('onRequest', async (req, reply) => {
      if (!req.is404) return;
      reply.hijack();
      proxyRequest(upstream, req.raw, reply.raw, { for: req.ip, host: req.host, proto: req.protocol }, (err) =>
        req.log.warn({ err: err.message }, 'web upstream failed'),
      );
    });
  }

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    if (req.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    return payload;
  });

  const limiters = {
    turn: new KeyedLimiter(RATE_LIMITS.turn.capacity, RATE_LIMITS.turn.windowMs),
    metadata: new KeyedLimiter(RATE_LIMITS.metadata.capacity, RATE_LIMITS.metadata.windowMs),
  };
  const limited = (name: keyof typeof limiters, ip: string, reply: FastifyReply): boolean => {
    const retryAfter = limiters[name].take(ipKey(ip));
    if (retryAfter === 0) return false;
    reply.header('Retry-After', String(retryAfter));
    void httpError(reply, 429, 'RATE_LIMITED', 'Too many requests');
    return true;
  };

  app.get('/healthz', async (_req, reply) => {
    const ok = !lifecycle.shuttingDown && (await store.ping());
    return reply.code(ok ? 200 : 503).send({ ok, store: store.kind, uptime: Math.round(process.uptime()) });
  });

  app.get('/api/turn', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (limited('turn', req.ip, reply)) return reply;
    const q = turnQuerySchema.safeParse(req.query);
    if (!q.success) return httpError(reply, 400, 'INVALID_PAYLOAD', 'roomCode and userId are required');
    if (!(await store.hasParticipant(q.data.roomCode, q.data.userId))) {
      return httpError(reply, 403, 'FORBIDDEN', 'Not a participant of this room');
    }
    return turnCredentials({
      secret: env.TURN_SECRET,
      userId: q.data.userId,
      turnUrls: env.TURN_URLS,
      stunUrls: env.STUN_URLS,
    });
  });

  registerAuthRoutes(app, { env, accounts });

  app.get('/api/metadata', async (req, reply) => {
    if (limited('metadata', req.ip, reply)) return reply;
    const q = metadataQuerySchema.safeParse(req.query);
    const info = q.success ? classifyMediaUrl(q.data.url) : null;
    if (!info) return httpError(reply, 400, 'INVALID_PAYLOAD', 'url must be a supported media or page URL');
    try {
      const meta = await fetchMetadata(info);
      reply.header('Cache-Control', 'public, max-age=600');
      return meta;
    } catch (err: unknown) {
      if (err instanceof BlockedTargetError) return httpError(reply, 422, 'INVALID_PAYLOAD', 'Target not allowed');
      throw err;
    }
  });

  return app;
}
