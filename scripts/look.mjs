// Claude's eyes: host creates a room, a guest joins, both pages are screenshotted to ./screenshots.
// Usage: pnpm dev (in another terminal), then `pnpm look [mediaUrl]`. WEB_URL overrides http://localhost:3000.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const MEDIA = process.argv[2];
const OUT = 'screenshots';
mkdirSync(OUT, { recursive: true });

// Fake cam/mic so call features work without real devices or permission prompts.
// Prefer installed Chrome (real codecs, what friends use); fall back to Playwright's bundled Chromium.
const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
const browser = await chromium.launch({ channel: 'chrome', args }).catch(() => chromium.launch({ args }));

async function open(name) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'] });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && console.log(`[${name} console] ${m.text()}`));
  page.on('pageerror', (e) => console.log(`[${name} pageerror] ${e.message}`));
  return page;
}

/** Every room needs an account: sign up a throwaway one (the dev DB keeps them; harmless). */
async function signUp(page, name) {
  await page.goto(`${BASE}/login?mode=signup`);
  await page.fill('#name', name);
  await page.fill('#email', `${name.toLowerCase()}-${Date.now()}@look.test`);
  await page.fill('#password', 'look-password-123');
  await page.locator('form:has(#email) button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}

const host = await open('host');
try {
  for (const [path, file] of [['/', 'home-logged-out'], ['/login', 'login'], ['/about', 'about'], ['/admin/login', 'admin-login']]) {
    await host.goto(`${BASE}${path}`);
    await host.waitForTimeout(800);
    await host.screenshot({ path: `${OUT}/${file}.png`, fullPage: true });
  }
  await signUp(host, 'Host');
  await host.goto(BASE);
  await host.waitForSelector('#create-nick');
  await host.fill('#create-nick', 'Host');
  if (MEDIA) await host.fill('#create-url', MEDIA);
  await host.locator('form:has(#create-nick) button[type="submit"]').click();
  await host.waitForURL(/\/room\/[A-Z0-9]{6}/, { timeout: 15000 });
  const roomUrl = host.url();
  console.log(`room: ${roomUrl}`);

  const guest = await open('guest');
  await signUp(guest, 'Guest');
  await guest.goto(roomUrl);
  await guest.fill('#gate-nick', 'Guest');
  await guest.locator('form:has(#gate-nick) button[type="submit"]').click();

  await host.waitForTimeout(MEDIA ? 10000 : 4000); // let sockets join and players load (YouTube iframe needs ~10s)
  if (MEDIA) {
    // Sync check: host plays/pauses/seeks, then compare both players' clocks after each step.
    const yt = MEDIA.includes('youtu');
    const vid = (page) => (yt ? page.frameLocator('iframe[src*="youtube"]').locator('video') : page.locator('video[controls]'));
    const read = (page) => vid(page).evaluate((v) => ({ t: +v.currentTime.toFixed(2), paused: v.paused, muted: v.muted }));
    // YouTube: clicking the centre toggles play/pause. <video>: same as pressing its native play/pause control.
    const click = yt
      ? () => host.locator('iframe[src*="youtube"]').click()
      : () => vid(host).evaluate((v) => (v.paused ? v.play().catch(() => {}) : v.pause())); // app may veto (room paused)
    // Seek via the app: post "@m:ss" in chat, then click the timestamp chip it renders.
    // Scrubbing YouTube's own progress bar is left out: automated clicks on it are flaky (they also toggle pause).
    const chatSeek = (tc) => async () => {
      await host.fill('textarea[placeholder="Message"], input[placeholder="Message"]', `jump @${tc}`);
      await host.locator('form:has([placeholder="Message"]) button[type="submit"]').click();
      await host.locator(`button[title^="Jump everyone to"]`, { hasText: tc }).last().click();
    };
    const steps = [
      ['play', click, 4000],
      ['pause', click, 2500],
      ['resume', click, 2500],
      ['seek @2:00 (playing)', chatSeek('2:00'), 4000],
      ['pause', click, 2500],
      ['seek @1:00 (paused)', chatSeek('1:00'), 3000],
      ['resume', click, 4000],
    ];
    for (const [label, act, wait] of steps) {
      await act();
      await host.waitForTimeout(wait);
      const [h, g] = await Promise.all([read(host), read(guest)]);
      const ok = h.paused === g.paused && Math.abs(h.t - g.t) < 0.5 ? 'OK ' : 'BAD';
      console.log(`${ok} ${label.padEnd(24)} host ${h.paused ? 'paused ' : 'playing'} ${h.t}s  guest ${g.paused ? 'paused ' : 'playing'} ${g.t}s  drift ${Math.abs(h.t - g.t).toFixed(2)}s${g.muted ? ' (guest muted)' : ''}`);
    }
  }
  await host.screenshot({ path: `${OUT}/host.png` });
  await guest.screenshot({ path: `${OUT}/guest.png` });
  console.log(`saved ${OUT}/host.png, ${OUT}/guest.png`);
} catch (err) {
  await host.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
  console.log(`failed at ${host.url()}; saved ${OUT}/error.png`);
  throw err;
} finally {
  await browser.close();
}
