import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { proxyList } from './lib/rateLimit.js';

// The working directory's .env, then apps/server/.env (pnpm party runs from the repo root). Neither overrides
// variables already set in the environment.
const OWN_ENV = fileURLToPath(new URL('../.env', import.meta.url));
for (const file of new Set(['.env', OWN_ENV])) if (existsSync(file)) process.loadEnvFile(file);

const list = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((s) =>
      s
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean),
    );

const optional = z
  .string()
  .trim()
  .optional()
  .transform((s) => (s ? s : undefined));

/** An http(s) origin (scheme + host + port), for redirect targets. */
const origin = optional.transform((s, ctx) => {
  if (!s) return undefined;
  const u = URL.parse(s);
  if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) {
    ctx.addIssue({ code: 'custom', message: 'must be an http(s) origin, e.g. https://watch.example.com' });
    return z.NEVER;
  }
  return u.origin;
});

const envSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(4000),
  HOST: z.string().min(1).default('0.0.0.0'),
  CORS_ORIGINS: list('http://localhost:3000'),
  EXTENSION_IDS: list('kgeaggokfampiakpipghoaeockijhbai'), // pinned by the extension manifest `key`
  REDIS_URL: optional,
  // Accounts database (SQLite file). Default: apps/server/data/watchparty.db.
  DB_PATH: optional.transform((s) => s ?? fileURLToPath(new URL('../data/watchparty.db', import.meta.url))),
  // Where browsers reach this server (Google redirect URI = PUBLIC_URL/api/auth/google/callback), and the web app
  // (after Google login). WEB_URL defaults to PUBLIC_URL (same origin).
  PUBLIC_URL: origin,
  WEB_URL: origin,
  // Google sign-in: both set, plus PUBLIC_URL, or the button is hidden.
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  // Admin login (pnpm admin:setup writes these). Any unset => /api/admin answers 404.
  ADMIN_USERNAME: optional,
  ADMIN_PASSWORD_HASH: optional,
  ADMIN_TOTP_SECRET: optional,
  // Same-origin gateway: unmatched requests are proxied to the Next.js app (one tunnel, one origin). Origin only.
  WEB_UPSTREAM: z
    .string()
    .trim()
    .optional()
    .transform((s, ctx) => {
      if (!s) return undefined;
      const u = URL.parse(s);
      if (u?.protocol !== 'http:' || u.pathname !== '/' || u.search || u.username) {
        ctx.addIssue({ code: 'custom', message: 'must be a plain http:// origin, e.g. http://127.0.0.1:3000' });
        return z.NEVER;
      }
      return u;
    }),
  TURN_SECRET: z.string().default(''),
  TURN_URLS: list('turn:localhost:3478?transport=udp,turn:localhost:3478?transport=tcp'),
  STUN_URLS: list('stun:stun.l.google.com:19302'),
  ROOM_TTL_SECONDS: z.coerce.number().int().positive().default(86_400),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Peers whose X-Forwarded-For is believed (our nginx). Loopback only by default.
  TRUSTED_PROXIES: list('127.0.0.1/8,::1/128').transform((l, ctx) => {
    try {
      return proxyList(l);
    } catch (err: unknown) {
      ctx.addIssue({ code: 'custom', message: (err as Error).message });
      return z.NEVER;
    }
  }),
});

export type Env = z.infer<typeof envSchema> & { allowedOrigins: string[] };

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) console.error(`${issue.path.join('.')}: ${issue.message}`);
    process.exit(1);
  }
  const e = parsed.data;
  return { ...e, allowedOrigins: [...e.CORS_ORIGINS, ...e.EXTENSION_IDS.map((id) => `chrome-extension://${id}`)] };
}

export const env = parseEnv(process.env);
