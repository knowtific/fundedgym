import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { CSP, csrfGuard, hostGuard, hostName, passwordAuth, sameSecret, securityHeaders, weakPassword } from '../src/security';

const basic = (pass: string, user = 'me') => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

function appWith(...mw: Parameters<Hono['use']>[1][]) {
  const app = new Hono();
  for (const m of mw) app.use('*', m);
  app.all('*', (c) => c.text('ok'));
  return app;
}

describe('securityHeaders', () => {
  it('adds the headers to every response', async () => {
    const res = await appWith(securityHeaders).request('/anything');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('same-origin');
    expect(res.headers.get('content-security-policy')).toBe(CSP);
    expect(CSP).toContain("frame-ancestors 'none'");
    expect(CSP).toContain("script-src 'self'");
  });
});

describe('hostGuard (no password: localhost only)', () => {
  it('reads the host name without the port', () => {
    expect(hostName('localhost:8787')).toBe('localhost');
    expect(hostName('[::1]:8787')).toBe('[::1]');
    expect(hostName('Evil.Example')).toBe('evil.example');
    expect(hostName(undefined)).toBe('');
  });

  it('answers localhost names and refuses any other (DNS rebinding)', async () => {
    const app = appWith(hostGuard(true));
    for (const host of ['localhost:8787', '127.0.0.1:8787', '[::1]:8787', 'localhost']) {
      expect((await app.request('/', { headers: { host } })).status, host).toBe(200);
    }
    for (const host of ['evil.example', 'evil.example:8787', '192.168.0.10:8787', 'localhost.evil.example']) {
      expect((await app.request('/', { headers: { host } })).status, host).toBe(421);
    }
  });

  it('does nothing when a password guards the server', async () => {
    expect((await appWith(hostGuard(false)).request('/', { headers: { host: 'fundedgym.lan' } })).status).toBe(200);
  });
});

describe('csrfGuard', () => {
  const app = appWith(csrfGuard);
  const send = (method: string, headers: Record<string, string> = {}, body?: string) =>
    app.request('/api/sessions', { method, headers, body });

  it('lets the app’s own requests through', async () => {
    expect((await send('POST', { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, '{}')).status).toBe(200);
    expect((await send('PUT', { 'content-type': 'text/csv' }, 'a,b')).status).toBe(200);
    expect((await send('POST', { 'content-type': 'image/png' }, 'x')).status).toBe(200);
    expect((await send('DELETE')).status).toBe(200);
    expect((await send('GET', { 'sec-fetch-site': 'cross-site' })).status).toBe(200); // reads are not guarded
  });

  it('refuses a request another site started', async () => {
    expect((await send('POST', { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, '{}')).status).toBe(403);
    expect((await send('DELETE', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  });

  it('refuses bodies typed like an HTML form (works even without Sec-Fetch-Site)', async () => {
    for (const type of ['text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      expect((await send('POST', { 'content-type': type }, '{}')).status, type).toBe(415);
    }
  });
});

describe('password', () => {
  it('flags the example and short passwords', () => {
    expect(weakPassword('change-me')).toMatch(/change-me/);
    expect(weakPassword('short')).toMatch(/8 characters/);
    expect(weakPassword('a-real-password')).toBeNull();
  });

  it('compares secrets exactly', () => {
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
    expect(sameSecret('abc', 'abcd')).toBe(false);
    expect(sameSecret('', 'x')).toBe(false);
  });

  it('asks for a password, accepts the right one with any user name', async () => {
    const app = appWith(passwordAuth('correct-horse'));
    const none = await app.request('/');
    expect(none.status).toBe(401);
    expect(none.headers.get('www-authenticate')).toMatch(/^Basic realm="FundedGym"/);
    expect((await app.request('/', { headers: { authorization: basic('correct-horse') } })).status).toBe(200);
    expect((await app.request('/', { headers: { authorization: basic('correct-horse', 'anyone') } })).status).toBe(200);
    expect((await app.request('/', { headers: { authorization: basic('wrong') } })).status).toBe(401);
    // A password containing ":" splits at the first colon only.
    const colon = appWith(passwordAuth('a:b:c-long'));
    expect((await colon.request('/', { headers: { authorization: basic('a:b:c-long') } })).status).toBe(200);
  });

  it('locks an address out after too many wrong passwords, then lets it try again', async () => {
    let t = 0;
    const app = appWith(passwordAuth('correct-horse', { maxFailures: 3, windowMs: 60_000, lockMs: 30_000, now: () => t }));
    const wrong = () => app.request('/', { headers: { authorization: basic('nope') } });
    const right = () => app.request('/', { headers: { authorization: basic('correct-horse') } });
    expect((await wrong()).status).toBe(401);
    expect((await wrong()).status).toBe(401);
    expect((await wrong()).status).toBe(401); // third failure starts the lock
    const locked = await right(); // even the right password is refused while locked
    expect(locked.status).toBe(429);
    expect(locked.headers.get('retry-after')).toBe('30');
    t += 30_001;
    expect((await right()).status).toBe(200);
  });

  it('keeps a browser that already logged in working while others are locked out', async () => {
    let t = 0;
    const app = appWith(passwordAuth('correct-horse', { maxFailures: 3, windowMs: 60_000, lockMs: 30_000, now: () => t }));
    const login = await app.request('/', { headers: { authorization: basic('correct-horse') } });
    expect(login.status).toBe(200);
    const setCookie = login.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/^fg_known=[\w-]+;/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    const cookie = setCookie.split(';')[0];
    // Someone sharing the same address (Docker proxy, reverse proxy) guesses until the lock starts.
    for (let i = 0; i < 3; i++) await app.request('/', { headers: { authorization: basic('nope') } });
    expect((await app.request('/', { headers: { authorization: basic('correct-horse') } })).status).toBe(429);
    // The owner's browser carries the cookie and is not affected.
    expect((await app.request('/', { headers: { authorization: basic('correct-horse'), cookie } })).status).toBe(200);
    // The cookie never replaces the password, and a made-up cookie lifts nothing.
    expect((await app.request('/', { headers: { authorization: basic('nope'), cookie } })).status).toBe(401);
    expect((await app.request('/', { headers: { authorization: basic('correct-horse'), cookie: 'fg_known=forged' } })).status).toBe(429);
  });

  it('forgets old failures once the window has passed', async () => {
    let t = 0;
    const app = appWith(passwordAuth('correct-horse', { maxFailures: 3, windowMs: 60_000, lockMs: 30_000, now: () => t }));
    const wrong = () => app.request('/', { headers: { authorization: basic('nope') } });
    await wrong();
    await wrong();
    t += 61_000;
    expect((await wrong()).status).toBe(401); // a new window: 1 failure, not 3
    expect((await app.request('/', { headers: { authorization: basic('correct-horse') } })).status).toBe(200);
  });

  it('does not count requests that carry no password (the browser’s first try)', async () => {
    const app = appWith(passwordAuth('correct-horse', { maxFailures: 2 }));
    for (let i = 0; i < 5; i++) expect((await app.request('/')).status).toBe(401);
    expect((await app.request('/', { headers: { authorization: basic('correct-horse') } })).status).toBe(200);
  });
});
