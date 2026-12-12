// Phase 12: runs CodeMart's three measured journeys in real Chrome, on a normal network and on
// DevTools' "Slow 4G" preset, and reads the timings the app itself records (window.codemartTimings,
// the same numbers it sends to LogRocket).
//
// Needs Compose (Laravel + MySQL, seeded) and Angular running on http://127.0.0.1:4200, e.g.
//   npm start -- --configuration production --host 127.0.0.1
// then: node scripts/measure-journeys.mjs [runs-per-journey]   (default 5)
// Optional: NETWORKS=normal (or slow-4g) to measure one profile, OUT=file.json to save elsewhere.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const APP = process.env.CODEMART_URL ?? 'http://127.0.0.1:4200';
const CHROME =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const RUNS = Number(process.argv[2] ?? 5);
const PORT = 9333;
const PASSWORD = 'Demo@2026';

// DevTools' throttling presets (bytes per second).
const presets = {
  normal: null,
  'slow-4g': { latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 },
};
const networks = Object.fromEntries(
  Object.entries(presets).filter(
    ([name]) => !process.env.NETWORKS || process.env.NETWORKS.split(',').includes(name),
  ),
);
const OUT = process.env.OUT ?? 'docs/performance/results.json';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect() {
  for (let i = 0; i < 100; i++) {
    try {
      const { webSocketDebuggerUrl } = await (
        await fetch(`http://127.0.0.1:${PORT}/json/version`)
      ).json();
      return webSocketDebuggerUrl;
    } catch {
      await sleep(100);
    }
  }
  throw new Error('Chrome did not start');
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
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

/** A fresh, cookie-less browser profile (incognito-like context) with one tab. */
async function freshTab(cdp, network) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const tab = {
    send: (method, params) => cdp.send(method, params, sessionId),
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
        `location.hash + ' | ' + document.visibilityState + ' | ' + JSON.stringify(document.getAnimations().map((a) => [a.animationName, a.playState, a.currentTime])) + ' | ' + JSON.stringify(window.codemartTimings)`,
      );
      throw new Error('Timed out waiting for: ' + expression + '\nPage: ' + page);
    },
    /** A full page load of an app route (a new query string, so not a same-page hash change). */
    async open(path) {
      await this.send('Page.navigate', { url: `${APP}/?load=${Date.now()}#${path}` });
    },
    close: () => cdp.send('Target.disposeBrowserContext', { browserContextId }),
  };
  await tab.send('Page.enable');
  // A background tab pauses requestAnimationFrame; measure a visible, focused tab like a user's.
  await tab.send('Page.bringToFront');
  await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await tab.send('Network.enable');
  await tab.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (network) await tab.send('Network.emulateNetworkConditions', { offline: false, ...network });
  return tab;
}

/** Signs in through Laravel from the page (same cookies and CSRF the app uses). */
const apiScript = (body) => `(async () => {
  const xsrf = () => decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || [])[1] || '');
  const call = (path, method = 'GET', data) => fetch('/api/' + path, { method, credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf() },
    body: data && JSON.stringify(data) }).then(async (r) => { if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + await r.text()); return r.status === 204 ? null : r.json(); });
  await call('me');
  ${body}
  return true;
})()`;

const timing = (journey) =>
  `(window.codemartTimings || []).find((t) => t.journey === '${journey}') || null`;

async function catalog(cdp, network) {
  const tab = await freshTab(cdp, network);
  try {
    await tab.open('/store'); // a cold open: the journey starts at page load
    await tab.until(timing('catalog'));
    return await tab.eval(timing('catalog'));
  } finally {
    await tab.close();
  }
}

async function checkout(cdp, network, run) {
  const tab = await freshTab(cdp, network);
  try {
    await tab.open('/');
    await tab.until(`document.body.innerText.includes('API connected')`);
    // A new student each run, so Angular in Practice is always purchasable.
    const user = `perf_${Date.now().toString(36)}_${run}`;
    const register = apiScript(`await call('register', 'POST', { username: '${user}',
        name: 'Perf Student', email: '${user}@codemart.example', track: 'Web',
        password: '${PASSWORD}', preferences: { updates: false } });
      await call('bag/angular', 'POST');`);
    // Laravel allows 8 sign-ups a minute per address; wait out the limit instead of failing.
    for (let attempt = 0; ; attempt++) {
      try {
        await tab.eval(register);
        break;
      } catch (error) {
        if (!String(error).includes(' 429 ') || attempt > 2) throw error;
        await sleep(61_000);
      }
    }
    await tab.open('/bag');
    await tab.until(`!!document.querySelector('button.button.ink[aria-busy]') &&
      !document.querySelector('button.button.ink[aria-busy]').disabled`);
    await tab.eval(`document.querySelector('button.button.ink[aria-busy]').click(), true`);
    await tab.until(timing('checkout'));
    return await tab.eval(timing('checkout'));
  } finally {
    await tab.close();
  }
}

async function finance(cdp, network) {
  const tab = await freshTab(cdp, network);
  try {
    await tab.open('/');
    await tab.until(`document.body.innerText.includes('API connected')`);
    await tab.eval(
      apiScript(`await call('login', 'POST', { username: 'finance', password: '${PASSWORD}' });`),
    );
    await tab.open('/office'); // a cold open of the Finance view
    await tab.until(timing('finance'));
    return await tab.eval(timing('finance'));
  } finally {
    await tab.close();
  }
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

const profile = mkdtempSync(join(tmpdir(), 'codemart-perf-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--window-size=1280,900',
]);
try {
  const cdp = new Cdp(await connect());
  await cdp.ready;
  const results = {
    app: APP,
    runsPerJourney: RUNS,
    measuredAt: new Date().toISOString(),
    runs: {},
  };
  for (const [name, network] of Object.entries(networks)) {
    results.runs[name] = { catalog: [], checkout: [], finance: [] };
    for (let run = 0; run < RUNS; run++) {
      results.runs[name].catalog.push(await catalog(cdp, network));
      results.runs[name].checkout.push(await checkout(cdp, network, run));
      results.runs[name].finance.push(await finance(cdp, network));
      process.stdout.write('.');
    }
  }
  console.log('\n\nMedian of', RUNS, 'runs (ms)');
  console.log(
    'network   | catalog | checkout (API / receipt loaded / visible) | finance (API / visible)',
  );
  results.summary = {};
  for (const [name, runs] of Object.entries(results.runs)) {
    const m = (list, key) => median(list.map((t) => (key ? t.phases[key] : t.durationMs)));
    const row = {
      catalogMs: m(runs.catalog),
      checkoutApiMs: m(runs.checkout, 'apiMs'),
      checkoutReceiptLoadedMs: m(runs.checkout, 'receiptLoadedMs'),
      checkoutVisibleMs: m(runs.checkout),
      checkoutAnimationWaitMs: median(
        runs.checkout.map((t) => t.durationMs - (t.phases.animationStartMs ?? t.durationMs)),
      ),
      financeApiMs: m(runs.finance, 'apiMs'),
      financeVisibleMs: m(runs.finance),
    };
    results.summary[name] = row;
    console.log(
      `${name.padEnd(9)} | ${String(row.catalogMs).padStart(7)} | ${row.checkoutApiMs} / ${row.checkoutReceiptLoadedMs} / ${row.checkoutVisibleMs} (animation ${row.checkoutAnimationWaitMs}) | ${row.financeApiMs} / ${row.financeVisibleMs}`,
    );
  }
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(results, null, 2) + '\n');
  console.log('\nSaved ' + OUT);
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
