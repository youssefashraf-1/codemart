// Drives real Chrome over the DevTools protocol with no extra packages (Node's built-in WebSocket).
// Shared by scripts/measure-journeys.mjs (Phase 12) and scripts/browser-journeys.mjs (Phase 13).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const APP = process.env.CODEMART_URL ?? 'http://127.0.0.1:4200';
export const PASSWORD = 'Demo@2026';
const PORT = Number(process.env.CDP_PORT ?? 9333);

const chromePaths = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Set();
    this.ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.method) for (const listener of this.listeners) listener(msg);
      const waiter = this.pending.get(msg.id);
      if (!waiter) return;
      this.pending.delete(msg.id);
      msg.error ? waiter.reject(new Error(msg.error.message)) : waiter.resolve(msg.result);
    };
    this.ready = new Promise((resolve) => (this.ws.onopen = resolve));
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

/** Starts headless Chrome with a throwaway profile. Call `close()` when done. */
export async function launchChrome() {
  const binary = chromePaths.find((path) => existsSync(path));
  if (!binary) throw new Error('Chrome not found: set CHROME_PATH');
  const profile = mkdtempSync(join(tmpdir(), 'codemart-chrome-'));
  const chrome = spawn(binary, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-sandbox',
    '--window-size=1280,900',
  ]);
  let url;
  for (let i = 0; i < 100 && !url; i++) {
    try {
      url = (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json())
        .webSocketDebuggerUrl;
    } catch {
      await sleep(100);
    }
  }
  if (!url) throw new Error('Chrome did not start');
  const cdp = new Cdp(url);
  await cdp.ready;
  return {
    cdp,
    async close() {
      chrome.kill();
      await sleep(300);
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

/**
 * A fresh, cookie-less browser profile (incognito-like context) with one visible, focused tab.
 * `network`: DevTools throttling conditions. `mobile`: emulate a 375×812 touch phone.
 */
export async function freshTab(
  cdp,
  { network = null, mobile = false, width = 0, height = 0, scale = 2 } = {},
) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const tab = {
    contextId: browserContextId,
    send: (method, params) => cdp.send(method, params, sessionId),
    /** Calls `handler(params)` for every `method` event from this tab. Returns an unsubscribe function. */
    on(method, handler) {
      const listener = (msg) =>
        msg.sessionId === sessionId && msg.method === method && handler(msg.params);
      cdp.listeners.add(listener);
      return () => cdp.listeners.delete(listener);
    },
    async eval(expression) {
      const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? expression);
      return result.value;
    },
    async until(expression, timeout = 60_000) {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        if (await this.eval(expression).catch(() => false)) return;
        await sleep(50);
      }
      const page = await this.eval(
        `location.hash + ' | ' + (document.querySelector('main')?.innerText ?? '').slice(0, 400)`,
      );
      throw new Error('Timed out waiting for: ' + expression + '\nPage: ' + page);
    },
    /** A full page load of an app route (a new query string, so not a same-page hash change). */
    async open(path) {
      await this.send('Page.navigate', { url: `${APP}/?load=${Date.now()}#${path}` });
    },
    /** Presses a key the way a keyboard does (keydown + keyup), e.g. 'Tab', 'Enter', ' '. */
    async press(key, { shift = false } = {}) {
      const codes = { Tab: 9, Enter: 13, ' ': 32, Escape: 27 };
      const base = {
        key,
        code: key === ' ' ? 'Space' : key,
        windowsVirtualKeyCode: codes[key],
        modifiers: shift ? 8 : 0,
      };
      await this.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        ...base,
        ...(key === 'Enter' ? { text: '\r' } : key === ' ' ? { text: ' ' } : {}),
      });
      await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    },
    /**
     * Taps an element's centre with a touch event, like a finger. It waits until the element has
     * stopped moving (scroll snapping, slide-ins), because a touch on a moving row is a swipe.
     */
    async tap(selector) {
      // `hit` is whether a finger at the centre would reach the element itself, not a card that is
      // still turning over it; on a slow machine a flip animation can outlast the position check.
      const where = `(() => { const el = document.querySelector(${JSON.stringify(selector)});
        const r = el.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2;
        const top = document.elementFromPoint(x, y);
        return { x, y, hit: !!top && el.contains(top) }; })()`;
      await this.eval(
        `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center', inline: 'center' })`,
      );
      let box = await this.eval(where);
      for (let still = 0, i = 0; still < 3 && i < 200; i++) {
        await sleep(50);
        const next = await this.eval(where);
        const steady = Math.abs(next.x - box.x) < 0.5 && Math.abs(next.y - box.y) < 0.5;
        still = steady && next.hit ? still + 1 : 0;
        box = next;
      }
      if (!box.hit) throw new Error(`Nothing tappable at ${selector}: another element covers it`);
      const point = [{ x: box.x, y: box.y }];
      await this.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
      await this.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    /** Saves the visible viewport as a JPEG. */
    async shot(file) {
      const { data } = await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
      writeFileSync(file, Buffer.from(data, 'base64'));
    },
    close: () => cdp.send('Target.disposeBrowserContext', { browserContextId }),
  };
  await tab.send('Page.enable');
  // A background tab pauses requestAnimationFrame; use a visible, focused tab like a user's.
  await tab.send('Page.bringToFront');
  await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await tab.send('Network.enable');
  await tab.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (network) await tab.send('Network.emulateNetworkConditions', { offline: false, ...network });
  if (width && !mobile)
    await tab.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: scale,
      mobile: false,
    });
  if (mobile) {
    await tab.send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await tab.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
  return tab;
}

/** Runs `body` in the page with a `call(path, method, data)` helper for Laravel (same cookies and CSRF as the app). */
export const apiScript = (body) => `(async () => {
  const xsrf = () => decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || [])[1] || '');
  const call = (path, method = 'GET', data) => fetch('/api/' + path, { method, credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf() },
    body: data && JSON.stringify(data) }).then(async (r) => { if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + await r.text()); return r.status === 204 ? null : r.json(); });
  await call('me');
  ${body}
  return true;
})()`;

/** Registers a brand-new student from the page, retrying past Laravel's sign-up rate limit. */
export async function registerStudent(tab, username, extra = '') {
  const script = apiScript(`await call('register', 'POST', { username: '${username}',
      name: 'Test Student', email: '${username}@codemart.example', track: 'Web',
      password: '${PASSWORD}', preferences: { updates: false } });
    ${extra}`);
  for (let attempt = 0; ; attempt++) {
    try {
      return await tab.eval(script);
    } catch (error) {
      if (!String(error).includes(' 429 ') || attempt > 2) throw error;
      await sleep(61_000);
    }
  }
}
