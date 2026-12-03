/**
 * The server's defences, as small middlewares so each one can be tested on its own
 * (apps/server/test/security.test.ts). index.ts installs them in this order:
 *
 *   securityHeaders   every response: no framing (clickjacking), no MIME sniffing, a strict CSP
 *   hostGuard         without a password, answer only to localhost (stops DNS rebinding)
 *   csrfGuard         a state-changing request from another site, or as an HTML form, is refused
 *   passwordAuth      Basic auth, compared in constant time, with a lockout after repeated failures
 *
 * Why CSRF matters here: a browser re-sends a saved Basic-auth login to this server even when
 * another website triggers the request, so without a guard a page you visit could, for example,
 * start a Databento download that charges your account.
 */
import crypto from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';

// ---- headers -----------------------------------------------------------------------------------

/**
 * The app loads only its own scripts and styles. Inline styles are allowed (React sets style
 * attributes); journal screenshots are blob:/data: images; nothing may frame it.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'same-origin');
  c.header('Content-Security-Policy', CSP);
};

// ---- DNS rebinding -------------------------------------------------------------------------------

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** The host name of a Host header, without the port ("localhost:8787" -> "localhost"). */
export function hostName(header: string | undefined): string {
  const h = (header ?? '').trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  return h.split(':')[0];
}

/**
 * With no password the server trusts that only this computer can reach it. A web page can still
 * point its own domain at 127.0.0.1 (DNS rebinding) and then read the app from that page; the
 * browser then sends that domain as the Host header. So without a password, answer only to the
 * names of this computer.
 */
export function hostGuard(enabled: boolean): MiddlewareHandler {
  return async (c, next) => {
    if (enabled && !LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.text('This FundedGym only answers on localhost. Open http://localhost:<port>.', 421);
    }
    await next();
  };
}

// ---- CSRF ----------------------------------------------------------------------------------------

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** The only body types an HTML form can send cross-site without a CORS preflight. */
const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];

/**
 * Refuses a state-changing request that another site started:
 * - Sec-Fetch-Site "cross-site" (sent by every current browser), or
 * - a body typed like an HTML form. The app itself always sends application/json, text/csv or
 *   image/png, which a cross-site page cannot send without a preflight this server never allows.
 */
export const csrfGuard: MiddlewareHandler = async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method)) {
    if (c.req.header('sec-fetch-site') === 'cross-site') return c.json({ error: 'cross-site request refused' }, 403);
    const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (FORM_TYPES.includes(type)) return c.json({ error: `content type ${type} is not accepted` }, 415);
  }
  await next();
};

// ---- password ------------------------------------------------------------------------------------

/** The placeholder in .env.example, and other values too weak to guard a network port. */
export function weakPassword(p: string): string | null {
  if (p === 'change-me') return 'APP_PASSWORD is still the example value "change-me"';
  if (p.length < 8) return 'APP_PASSWORD is shorter than 8 characters';
  return null;
}

/** Equal strings, compared in constant time (hashing first makes the lengths equal). */
export function sameSecret(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export interface LockoutOptions {
  /** Failed attempts allowed per address within `windowMs`. */
  maxFailures: number;
  windowMs: number;
  /** How long an address is refused after that. */
  lockMs: number;
  now?: () => number;
}

const DEFAULT_LOCKOUT: LockoutOptions = { maxFailures: 10, windowMs: 10 * 60_000, lockMs: 5 * 60_000 };

function clientAddress(c: Context): string {
  // @hono/node-server puts the Node request on c.env.incoming; tests have none.
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  return env?.incoming?.socket?.remoteAddress ?? 'local';
}

/** Marks a browser that has logged in before, so a lockout aimed at others does not reach it. */
const KNOWN_COOKIE = 'fg_known';
const MAX_KNOWN = 1000;

/**
 * Basic auth (any user name, the app password). After `maxFailures` wrong passwords from one
 * address within the window, that address gets 429 until the lock expires, so the password
 * cannot be guessed at network speed.
 *
 * Behind Docker's port proxy or a reverse proxy every client can share one address, so a lockout
 * alone would let anyone lock the owner out. A browser that logged in successfully therefore gets
 * an HttpOnly cookie, and while it holds it the lockout does not apply to it (the password is still
 * checked on every request). Getting the cookie needs the password, so it gives a guesser nothing.
 */
export function passwordAuth(password: string, opts: Partial<LockoutOptions> = {}): MiddlewareHandler {
  const o = { ...DEFAULT_LOCKOUT, ...opts };
  const now = o.now ?? Date.now;
  const fails = new Map<string, { count: number; first: number; lockedUntil: number }>();
  const known = new Set<string>();
  return async (c, next) => {
    const ip = clientAddress(c);
    const t = now();
    const rec = fails.get(ip);
    const token = getCookie(c, KNOWN_COOKIE);
    const isKnown = token !== undefined && known.has(token);
    if (!isKnown && rec && rec.lockedUntil > t) {
      c.header('Retry-After', String(Math.ceil((rec.lockedUntil - t) / 1000)));
      return c.json({ error: 'Too many wrong passwords. Try again in a few minutes.' }, 429);
    }
    const header = c.req.header('authorization') ?? '';
    let pass: string | null = null;
    if (/^basic /i.test(header)) {
      const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
      const i = decoded.indexOf(':');
      if (i >= 0) pass = decoded.slice(i + 1);
    }
    if (pass !== null && sameSecret(pass, password)) {
      if (!isKnown) fails.delete(ip);
      await next();
      if (!isKnown) {
        const fresh = crypto.randomBytes(24).toString('base64url');
        known.add(fresh);
        // Oldest first: forget the oldest browsers if a script logs in thousands of times.
        if (known.size > MAX_KNOWN) known.delete(known.values().next().value as string);
        setCookie(c, KNOWN_COOKIE, fresh, {
          httpOnly: true,
          sameSite: 'Strict',
          path: '/',
          maxAge: 30 * 24 * 3600,
          secure: new URL(c.req.url).protocol === 'https:',
        });
      }
      return;
    }
    if (pass !== null && !isKnown) {
      const r = rec && t - rec.first < o.windowMs ? rec : { count: 0, first: t, lockedUntil: 0 };
      r.count += 1;
      if (r.count >= o.maxFailures) r.lockedUntil = t + o.lockMs;
      fails.set(ip, r);
    }
    c.header('WWW-Authenticate', 'Basic realm="FundedGym", charset="UTF-8"');
    return c.text('Unauthorized', 401);
  };
}
